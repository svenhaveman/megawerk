<?php

namespace App\Http\Controllers\Mail;

use App\Http\Controllers\Controller;
use App\Models\Contact;
use App\Models\Mailbox;
use App\Models\MailContact;
use App\Models\MailLabel;
use App\Models\MailMessage;
use App\Models\MailSetting;
use App\Models\MailSignature;
use App\Models\MailTemplate;
use App\Support\Contacts\Contacts;
use App\Support\Edition;
use App\Support\Mail\Categories;
use App\Support\Mail\Eml;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\MessageView;
use App\Support\Mail\Nudges;
use App\Support\Mail\SafeFetch;
use App\Support\Mail\Snooze;
use App\Support\Mail\SpamFilter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** The mailbox: folders and labels, the thread list, one thread, and changes to threads. */
class MailController extends Controller
{
    public const FOLDERS = ['inbox', 'starred', 'snoozed', 'important', 'sent', 'scheduled', 'drafts', 'all', 'spam', 'trash'];

    public function index(Request $request): Response
    {
        $mailbox = $this->mailbox($request);
        $folder = (string) $request->query('folder', 'inbox');
        $query = trim((string) $request->query('q', ''));
        $labels = $mailbox->labels()->orderBy('name')->get(MailLabel::SHOWN);
        if (! in_array($folder, self::FOLDERS, true) && ! $labels->contains('id', $folder)) {
            $folder = 'inbox';
        }

        $page = max(1, $request->integer('page', 1));
        $settings = MailSetting::find($mailbox->id);
        $perPage = $settings?->page_size ?? 50;
        $matching = $this->search($this->inFolder($mailbox->messages(), $folder), $query);
        // Inbox categories as tabs (with the default inbox type): Primary is whatever no shown tab took.
        $tabs = $folder === 'inbox' && $query === '' && ($settings?->inbox_type ?? 'default') === 'default' ? array_values($settings?->categories ?? []) : [];
        $category = $tabs ? (in_array($request->query('category'), $tabs, true) ? (string) $request->query('category') : 'primary') : null;
        if ($category) {
            $this->inCategory($matching, $category, $tabs);
        }
        // Inbox types: important, unread or starred conversations first, then everything else.
        $first = $folder === 'inbox' && $query === '' ? $this->firstInInbox($mailbox, $settings?->inbox_type) : null;
        // Conversation view groups a thread on one row; without it each message has its own.
        $conversations = $settings?->conversation_view ?? true;
        $key = $conversations ? 'thread_id' : 'id';
        $threads = (clone $matching)->when($conversations,
            fn ($grouped) => $grouped->select('thread_id as key', DB::raw('max(coalesce(woke_at, sent_at)) as last_at'))->groupBy('thread_id'),
            fn ($single) => $single->select('id as key', DB::raw('coalesce(woke_at, sent_at) as last_at')))
            ->when($first, fn ($ordered) => $ordered->orderByRaw('case when thread_id in ('.$first->toSql().') then 0 else 1 end', $first->getBindings()))
            // Woken conversations come back on top.
            ->orderByDesc('last_at')->offset(($page - 1) * $perPage)->limit($perPage + 1)->get();
        $more = $threads->count() > $perPage;
        $ids = $threads->take($perPage)->pluck('key');
        $firstIds = $first ? array_flip((clone $first)->whereIn($key, $ids)->pluck($key)->all()) : [];

        $messages = $mailbox->messages()->whereIn($key, $ids)->withCount('attachments')
            ->when(! in_array($folder, ['trash', 'spam'], true), fn ($visible) => $visible->whereJsonDoesntContain('labels', MailMessage::TRASH))
            ->orderBy('sent_at')->get()->groupBy($key);

        return Inertia::render('mail/index', [
            'folder' => $folder,
            'query' => $query,
            'page' => $page,
            'more' => $more,
            'threads' => $ids->map(fn (string $id) => $this->summary($messages[$id] ?? new Collection, $mailbox, $first ? (isset($firstIds[$id]) ? 'first' : 'rest') : null, $conversations ? null : $id))->filter()->values(),
            'labels' => $labels,
            // At the top of the inbox's first page: mail to answer, and sent mail nobody answered.
            'nudges' => $folder === 'inbox' && $query === '' && $page === 1 && ($settings?->nudges ?? true) ? Nudges::for($mailbox, $settings?->nudges_dismissed ?? []) : [],
            'counts' => [
                'inbox' => $mailbox->messages()->labelled(MailMessage::INBOX)->where('read', false)->distinct()->count('thread_id'),
                'drafts' => $mailbox->messages()->labelled(MailMessage::DRAFT)->count(),
                'scheduled' => $mailbox->messages()->labelled(MailMessage::SCHEDULED)->count(),
                'spam' => $mailbox->messages()->labelled(MailMessage::SPAM)->where('read', false)->distinct()->count('thread_id'),
                'labels' => (object) $this->unreadByLabel($mailbox, $labels),
                'categories' => (object) collect($tabs ? ['primary', ...$tabs] : [])->mapWithKeys(fn (string $tab) => [
                    $tab => $this->inCategory($mailbox->messages()->labelled(MailMessage::INBOX)->where('read', false), $tab, $tabs)->distinct()->count('thread_id'),
                ])->all(),
            ],
            'category' => $category,
            'settings' => [
                'inbox_type' => $settings?->inbox_type ?? 'default',
                'reading_pane' => $settings?->reading_pane ?? 'none',
                'density' => $settings?->density ?? 'default',
                'page_size' => $perPage,
                'nudges' => $settings?->nudges ?? true,
                'conversation_view' => $conversations,
                'categories' => array_values($settings?->categories ?? []),
                'signature' => $settings?->signature ?? '',
                'signatures' => MailSignature::where('mailbox_id', $mailbox->id)->orderBy('name')->get(['id', 'name', 'html']),
                'signature_new' => $settings?->signature_new,
                'signature_reply' => $settings?->signature_reply,
                'address_signatures' => (object) ($settings?->address_signatures ?? []),
                'templates' => MailTemplate::where('mailbox_id', $mailbox->id)->orderBy('name')->get(['id', 'name', 'subject', 'html']),
                // Addresses to send from: the mailbox's own and its aliases.
                'addresses' => [$mailbox->address, ...$mailbox->aliases()->orderBy('address')->pluck('address')->all()],
                'vacation' => $settings?->vacation ?? ['enabled' => false, 'subject' => '', 'message' => '', 'starts_at' => null, 'ends_at' => null, 'contacts_only' => false],
                'undo_seconds' => $settings?->undo_seconds ?? 5,
                'blocked' => $settings?->blocked ?? [],
                'forward_to' => $settings?->forward_to,
                'forward_keep' => $settings?->forward_keep ?? 'keep',
                'ask_images' => (bool) $settings?->ask_images,
            ],
            'filters' => $mailbox->filters()->oldest()->get(['id', 'criteria', 'actions']),
            'forwarding' => $mailbox->forwardingAddresses()->orderBy('address')->get(['id', 'address', 'verified_at']),
            'address' => $mailbox->address,
            // The demo: mail reaches people on the demo only.
            'outsideHeld' => Edition::isDemo(),
        ]);
    }

    /** One thread, all its messages; opening it marks them read. */
    public function show(Request $request, string $thread): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $messages = $mailbox->messages()->inThreads([$thread])->with('attachments')->orderBy('sent_at')->get();
        abort_if($messages->isEmpty(), 404);
        // "Ask before displaying external images": shown when asked, and always for your own and your colleagues' mail.
        $ask = (bool) MailSetting::find($mailbox->id)?->ask_images && ! $request->boolean('images');
        $colleagues = $ask ? Mailbox::where('organization_id', $mailbox->organization_id)->pluck('address')->all() : [];
        $mailbox->messages()->inThreads([$thread])->where('read', false)->update(['read' => true]);

        return response()->json([
            'id' => $thread,
            'subject' => $messages->first()->subject,
            'messages' => $messages->map(fn (MailMessage $message) => MessageView::toArray($message, ! $ask || in_array($message->from_email, $colleagues, true))),
            // Senders' photos from your contacts.
            'photos' => (object) Contacts::photoUrls($request->user(), $messages->pluck('from_email')->unique()->values()->all()),
        ]);
    }

    /** Leave a mailing list: one click where the list allows it (MegaWerk posts for you), else its address to write to or page to visit. */
    public function unsubscribe(Request $request, MailMessage $message, SafeFetch $fetch): JsonResponse
    {
        abort_unless($message->mailbox_id === $this->mailbox($request)->id, 404);
        $way = $message->auth['unsubscribe'] ?? null;
        abort_unless($way, 404);
        if ($way['url'] && $way['one_click'] && $fetch->oneClickUnsubscribe($way['url'])) {
            return response()->json(['done' => true]);
        }

        return response()->json(['done' => false, 'mailto' => $way['mailto'] ? substr($way['mailto'], 7) : null, 'url' => $way['url']]);
    }

    /** Print a conversation: every message, with who, when and attachments, then the browser's print dialog. */
    public function print(Request $request, string $thread): HttpResponse
    {
        $messages = $this->mailbox($request)->messages()->inThreads([$thread])->whereJsonDoesntContain('labels', MailMessage::DRAFT)
            ->with('attachments')->orderBy('sent_at')->get();
        abort_if($messages->isEmpty(), 404);
        $nonce = Str::random(24);

        return response()->view('mail-print', ['messages' => $messages, 'nonce' => $nonce, 'address' => $this->mailbox($request)->address])->withHeaders([
            // The bodies were cleaned on arrival; this page still runs nothing but its own print call.
            'Content-Security-Policy' => "default-src 'none'; img-src data: 'self'; style-src 'unsafe-inline'; script-src 'nonce-{$nonce}'",
        ]);
    }

    /** Download a message as an .eml file. */
    public function download(Request $request, MailMessage $message): HttpResponse
    {
        abort_unless($message->mailbox_id === $this->mailbox($request)->id, 404);
        $name = Str::slug(Str::limit((string) $message->subject, 60, '')) ?: 'message';

        return response(Eml::render($message), 200, [
            'Content-Type' => 'message/rfc822',
            'Content-Disposition' => 'attachment; filename="'.$name.'.eml"',
        ]);
    }

    /** Change one or more threads: read, star, archive, trash, spam, labels. */
    public function update(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $data = $request->validate([
            'threads' => ['required', 'array', 'min:1', 'max:500'],
            'threads.*' => ['string', 'size:26'],
            'read' => ['sometimes', 'boolean'],
            'starred' => ['sometimes', 'boolean'],
            'action' => ['sometimes', Rule::in(['archive', 'inbox', 'trash', 'restore', 'spam', 'not_spam', 'snooze', 'unsnooze', 'important', 'not_important', 'mute', 'unmute'])],
            'until' => ['required_if:action,snooze', 'date', 'after:now'],
            'add' => ['sometimes', 'array'],
            'add.*' => [Rule::exists(MailLabel::class, 'id')->where('mailbox_id', $mailbox->id)],
            'remove' => ['sometimes', 'array'],
            'remove.*' => ['string'],
            'category' => ['sometimes', Rule::in(['primary', 'social', 'promotions', 'updates', 'forums'])],
        ]);

        if (in_array($data['action'] ?? null, ['snooze', 'unsnooze'], true)) {
            // A single message (conversation view off) snoozes its conversation.
            $threads = $mailbox->messages()->inThreads($data['threads'])->distinct()->pluck('thread_id');
            foreach ($threads as $thread) {
                $data['action'] === 'snooze'
                    ? Snooze::until($mailbox->id, $thread, Carbon::parse($data['until']))
                    : Snooze::wake($mailbox->id, $thread);
            }

            return response()->json(['ok' => true]);
        }

        DB::transaction(function () use ($mailbox, $data) {
            $messages = $mailbox->messages()->inThreads($data['threads'])->lockForUpdate()->get();
            foreach ($messages as $message) {
                $received = ! $message->hasLabel(MailMessage::SENT) && ! $message->hasLabel(MailMessage::DRAFT);
                // What each action takes away and adds: archiving only leaves the inbox.
                [$remove, $add] = match ($data['action'] ?? null) {
                    'archive' => [[MailMessage::INBOX], []],
                    'inbox' => [[], $received ? [MailMessage::INBOX] : []],
                    'trash' => [[MailMessage::INBOX], [MailMessage::TRASH]],
                    'restore' => [[MailMessage::TRASH], $received ? [MailMessage::INBOX] : []],
                    'spam' => [[MailMessage::INBOX], [MailMessage::SPAM]],
                    'not_spam' => [[MailMessage::SPAM], [MailMessage::INBOX]],
                    'important' => [[], [MailMessage::IMPORTANT]],
                    'not_important' => [[MailMessage::IMPORTANT], []],
                    // Muting archives the conversation; replies to it stay out of the inbox.
                    'mute' => [[MailMessage::INBOX], [MailMessage::MUTED]],
                    'unmute' => [[MailMessage::MUTED], []],
                    default => [[], []],
                };
                $remove = [...$remove, ...array_diff($data['remove'] ?? [], MailMessage::SYSTEM_LABELS)];
                $add = [...$add, ...($data['add'] ?? [])];
                // "Move to tab": one category at most, none for Primary.
                if (isset($data['category'])) {
                    $remove = [...$remove, ...array_values(Categories::LABELS)];
                    $add = $data['category'] === 'primary' ? $add : [...$add, Categories::LABELS[$data['category']]];
                }

                $message->labels = array_values(array_unique([...array_diff($message->labels, $remove), ...$add]));
                if (array_key_exists('read', $data)) {
                    $message->read = $data['read'];
                }
                if (array_key_exists('starred', $data)) {
                    $message->starred = $data['starred'];
                }
                $message->save();
                // Reporting spam, or rescuing mail from it, teaches this mailbox's spam filter.
                if ($received && in_array($data['action'] ?? null, ['spam', 'not_spam'], true)) {
                    SpamFilter::learn($message, $data['action'] === 'spam');
                }
            }
        });

        return response()->json(['ok' => true]);
    }

    /** Delete threads for good; only from Trash or Spam. */
    public function destroy(Request $request): JsonResponse
    {
        $data = $request->validate(['threads' => ['required', 'array', 'max:500'], 'threads.*' => ['string', 'size:26']]);
        $this->mailbox($request)->messages()->inThreads($data['threads'])
            ->where(fn ($gone) => $gone->whereJsonContains('labels', MailMessage::TRASH)->orWhereJsonContains('labels', MailMessage::SPAM))
            ->with('attachments')->get()->each->purge();

        return response()->json(['ok' => true]);
    }

    /** Wave a nudge away: that conversation isn't suggested again. */
    public function dismissNudge(Request $request, string $thread): JsonResponse
    {
        $settings = MailSetting::firstOrNew(['mailbox_id' => $this->mailbox($request)->id]);
        $settings->nudges_dismissed = array_slice(array_values(array_unique([$thread, ...($settings->nudges_dismissed ?? [])])), 0, 500);
        $settings->save();

        return response()->json(['ok' => true]);
    }

    /**
     * New mail for desktop notifications: unread messages that reached the inbox since the last check (at most the
     * last ten minutes, five at a time), newest first.
     */
    public function arrivals(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $since = Carbon::parse($request->validate(['since' => ['required', 'date']])['since'])->max(now()->subMinutes(10));
        $messages = $mailbox->messages()->labelled(MailMessage::INBOX)->where('read', false)->where('created_at', '>', $since)
            ->whereJsonDoesntContain('labels', MailMessage::SENT)->whereJsonDoesntContain('labels', MailMessage::DRAFT)
            ->latest()->limit(5)->get();

        return response()->json([
            'now' => now()->toIso8601ZuluString(),
            'messages' => $messages->map(fn (MailMessage $message) => [
                'id' => $message->id,
                'thread_id' => $message->thread_id,
                'from' => $message->from_name ?: $message->from_email,
                'subject' => $message->subject,
                'snippet' => Str::limit(trim((string) preg_replace('/\s+/', ' ', (string) $message->text)), 140),
                'important' => $message->hasLabel(MailMessage::IMPORTANT),
            ]),
        ]);
    }

    /**
     * The card on hovering a sender: what your contacts say about them, whether they're a colleague, and how much
     * mail you've had from them. Nothing about anyone outside your contacts and organization beyond the address.
     */
    public function person(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $email = strtolower($request->validate(['email' => ['required', 'string', 'max:255']])['email']);
        $like = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $email).'%';
        $contact = Contact::ownedBy($request->user())->whereNull('trashed_at')->whereRaw("lower(cast(emails as text)) like ? escape '!'", [$like])->get()
            ->first(fn (Contact $contact) => in_array($email, array_map('strtolower', $contact->emailAddresses()), true));
        $colleague = Mailboxes::byAddress([$email])->first(fn (Mailbox $other) => $other->organization_id === $mailbox->organization_id);

        return response()->json([
            'email' => $email,
            'name' => $contact?->displayName() ?: $colleague?->owner?->name,
            'photo' => $contact?->photo ? Contacts::photoUrl($contact) : null,
            'job_title' => $contact?->job_title,
            'company' => $contact?->company,
            'phone' => $contact?->phones[0]['value'] ?? null,
            'contact' => $contact ? route('contacts.index', ['contact' => $contact->id]) : null,
            'colleague' => $colleague !== null,
            'messages' => $mailbox->messages()->whereRaw('lower(from_email) = ?', [$email])->count(),
        ]);
    }

    /**
     * Unread conversations under each label of the mailbox's own (Trash and Spam left out), for the label list.
     *
     * @return array<string, int>
     */
    private function unreadByLabel(Mailbox $mailbox, Collection $labels): array
    {
        if ($labels->isEmpty()) {
            return [];
        }
        $threads = [];
        $ids = $labels->pluck('id')->all();
        $mailbox->messages()->where('read', false)->whereJsonDoesntContain('labels', MailMessage::TRASH)->whereJsonDoesntContain('labels', MailMessage::SPAM)
            ->select('id', 'thread_id', 'labels')->lazyById(1000, 'id')
            ->each(function (MailMessage $message) use (&$threads, $ids) {
                foreach (array_intersect($message->labels, $ids) as $id) {
                    $threads[$id][$message->thread_id] = true;
                }
            });

        return array_map('count', $threads);
    }

    /** People to address mail to: colleagues' mailboxes in this organization and everyone this mailbox has had mail from. */
    public function contacts(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $query = mb_strtolower(trim((string) $request->query('q', '')));
        $like = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $query).'%';
        $colleagues = Mailbox::where('organization_id', $mailbox->organization_id)->whereKeyNot($mailbox->id)
            ->where(fn ($match) => $match->whereRaw("address like ? escape '!'", [$like])
                ->orWhereHas('owner', fn ($owner) => $owner->whereRaw("lower(name) like ? escape '!'", [$like])))
            ->with('owner:id,name')->limit(8)->get()
            ->map(fn (Mailbox $colleague) => ['name' => $colleague->owner->name, 'email' => $colleague->address]);
        // People you write to most come first, then those who wrote to you.
        $written = MailContact::where('mailbox_id', $mailbox->id)
            ->where(fn ($match) => $match->whereRaw("lower(email) like ? escape '!'", [$like])->orWhereRaw("lower(coalesce(name, '')) like ? escape '!'", [$like]))
            ->orderByDesc('uses')->orderByDesc('last_used_at')->limit(8)->get()
            ->map(fn (MailContact $contact) => ['name' => $contact->name, 'email' => $contact->email]);
        $correspondents = $mailbox->messages()->whereRaw("lower(from_email) like ? escape '!'", [$like])
            ->select('from_name', 'from_email')->distinct()->limit(8)->get()
            ->map(fn ($message) => ['name' => $message->from_name, 'email' => $message->from_email]);

        $contacts = collect(Contacts::search($request->user(), $query));
        $people = $contacts->concat($written)->concat($colleagues)->concat($correspondents)->unique('email')->reject(fn ($person) => $person['email'] === $mailbox->address)->take(8)->values();

        return response()->json(['people' => $people]);
    }

    /**
     * Narrow inbox messages to a category tab: its label, or for Primary none of the shown tabs' labels.
     *
     * @param  Builder<MailMessage>|HasMany  $messages
     * @param  list<string>  $tabs
     */
    private function inCategory($messages, string $category, array $tabs)
    {
        if ($category !== 'primary') {
            return $messages->whereJsonContains('labels', Categories::LABELS[$category]);
        }
        foreach ($tabs as $tab) {
            $messages->whereJsonDoesntContain('labels', Categories::LABELS[$tab]);
        }

        return $messages;
    }

    /** @param Builder<MailMessage>|HasMany $messages */
    private function inFolder($messages, string $folder)
    {
        return match ($folder) {
            'inbox' => $messages->whereJsonContains('labels', MailMessage::INBOX),
            'starred' => $messages->where('starred', true)->whereJsonDoesntContain('labels', MailMessage::TRASH),
            'snoozed' => $messages->whereJsonContains('labels', MailMessage::SNOOZED),
            'important' => $messages->whereJsonContains('labels', MailMessage::IMPORTANT)->whereJsonDoesntContain('labels', MailMessage::TRASH)
                ->whereJsonDoesntContain('labels', MailMessage::SPAM),
            'scheduled' => $messages->whereJsonContains('labels', MailMessage::SCHEDULED),
            'sent' => $messages->whereJsonContains('labels', MailMessage::SENT),
            'drafts' => $messages->whereJsonContains('labels', MailMessage::DRAFT),
            'spam' => $messages->whereJsonContains('labels', MailMessage::SPAM),
            'trash' => $messages->whereJsonContains('labels', MailMessage::TRASH),
            'all' => $messages->whereJsonDoesntContain('labels', MailMessage::TRASH)->whereJsonDoesntContain('labels', MailMessage::SPAM)
                ->whereJsonDoesntContain('labels', MailMessage::SCHEDULED),
            default => $messages->whereJsonContains('labels', $folder)->whereJsonDoesntContain('labels', MailMessage::TRASH),
        };
    }

    /**
     * Search: words anywhere, or from:, to:, subject:, has:attachment, is:unread, is:starred.
     */
    private function search($messages, string $query)
    {
        if ($query === '') {
            return $messages;
        }
        preg_match_all('/(\w+):("[^"]*"|\S+)|"([^"]*)"|(\S+)/u', $query, $terms, PREG_SET_ORDER);
        foreach ($terms as $term) {
            [$operator, $value] = [$term[1] ?? '', trim($term[2] ?? '', '"')];
            $word = $operator === '' ? ($term[3] !== '' ? $term[3] : ($term[4] ?? '')) : $value;
            $like = '%'.mb_strtolower(str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $word)).'%';
            match (strtolower($operator)) {
                'from' => $messages->where(fn ($match) => $match->whereRaw("lower(from_email) like ? escape '!'", [$like])->orWhereRaw("lower(from_name) like ? escape '!'", [$like])),
                'to' => $messages->whereRaw("lower(\"to\") like ? escape '!'", [$like]),
                'subject' => $messages->whereRaw("lower(subject) like ? escape '!'", [$like]),
                'has' => strtolower($word) === 'attachment' ? $messages->has('attachments') : null,
                'is' => match (strtolower($word)) {
                    'unread' => $messages->where('read', false),
                    'read' => $messages->where('read', true),
                    'starred' => $messages->where('starred', true),
                    default => null,
                },
                default => $messages->where(fn ($match) => $match->whereRaw("lower(subject) like ? escape '!'", [$like])
                    ->orWhereRaw("lower(text) like ? escape '!'", [$like])
                    ->orWhereRaw("lower(from_email) like ? escape '!'", [$like])
                    ->orWhereRaw("lower(coalesce(from_name, '')) like ? escape '!'", [$like])),
            };
        }

        return $messages;
    }

    /** The signed-in person's mailbox in their current organization. */
    private function mailbox(Request $request): Mailbox
    {
        $mailbox = Mailboxes::for($request->user());
        abort_unless($mailbox, 409, 'Join or create an organization to use Mail.');

        return $mailbox;
    }

    /** @param Collection<int, MailMessage> $messages */
    /** The inbox conversations an inbox type puts first, as a subquery of thread ids; none for the default inbox. */
    private function firstInInbox(Mailbox $mailbox, ?string $type): ?Builder
    {
        $inbox = MailMessage::where('mailbox_id', $mailbox->id)->labelled(MailMessage::INBOX)->select('thread_id')->distinct();

        return match ($type) {
            'important' => $inbox->labelled(MailMessage::IMPORTANT),
            'unread' => $inbox->where('read', false),
            'starred' => $inbox->where('starred', true),
            default => null,
        };
    }

    /** One row of the list: a conversation, or with conversation view off a single message ($id). */
    private function summary(Collection $messages, Mailbox $mailbox, ?string $section = null, ?string $id = null): ?array
    {
        if ($messages->isEmpty()) {
            return null;
        }
        $last = $messages->last();
        $me = $mailbox->address;
        $people = $messages->map(fn (MailMessage $message) => $message->from_email === $me ? 'me' : ($message->from_name ?: $message->from_email))->unique()->values();

        return [
            'id' => $id ?? $last->thread_id,
            'subject' => $messages->first()->subject,
            'snippet' => $last->snippet,
            'people' => $people->take(3)->implode(', '),
            'to' => $last->hasLabel(MailMessage::SENT) || $last->hasLabel(MailMessage::SCHEDULED) ? collect($last->to)->map(fn ($person) => $person['name'] ?: $person['email'])->implode(', ') : null,
            'count' => $messages->count(),
            'unread' => $messages->contains(fn (MailMessage $message) => ! $message->read),
            'starred' => $messages->contains(fn (MailMessage $message) => $message->starred),
            'draft' => $messages->contains(fn (MailMessage $message) => $message->hasLabel(MailMessage::DRAFT)),
            'important' => $messages->contains(fn (MailMessage $message) => $message->hasLabel(MailMessage::IMPORTANT)),
            'labels' => $messages->flatMap(fn (MailMessage $message) => $message->labels)->unique()->values(),
            'attachments' => $messages->sum('attachments_count') > 0,
            'last_at' => $messages->map(fn (MailMessage $message) => $message->woke_at ?? $message->sent_at)->filter()->max() ?? $last->updated_at,
            'snoozed_until' => $messages->max('snoozed_until'),
            'scheduled_at' => $messages->max('scheduled_at'),
            // With an inbox type: whether it's in the first section or "everything else".
            'section' => $section,
        ];
    }
}
