<?php

namespace App\Http\Controllers\Mail;

use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Models\Group;
use App\Models\MailAttachment;
use App\Models\Mailbox;
use App\Models\MailMessage;
use App\Models\MailSetting;
use App\Support\Demo;
use App\Support\DriveAccess;
use App\Support\Edition;
use App\Support\Mail\HtmlCleaner;
use App\Support\Mail\InlineImages;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\MessageView;
use App\Support\Mail\Postman;
use App\Support\Mail\RawMessages;
use App\Support\Mail\RemoteImages;
use App\Support\Storage\Quotas;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;

/** Writing mail: drafts that save as you type, attachments (uploaded or from Drive), and sending. */
class ComposeController extends Controller
{
    private function rules(): array
    {
        return [
            'to' => ['array', 'max:100'],
            'to.*.email' => ['required', 'email'],
            'to.*.name' => ['nullable', 'string', 'max:255'],
            'cc' => ['array', 'max:100'],
            'cc.*.email' => ['required', 'email'],
            'cc.*.name' => ['nullable', 'string', 'max:255'],
            'bcc' => ['array', 'max:100'],
            'bcc.*.email' => ['required', 'email'],
            'bcc.*.name' => ['nullable', 'string', 'max:255'],
            'subject' => ['nullable', 'string', 'max:255'],
            'html' => ['nullable', 'string', 'max:2000000'],
            'in_reply_to' => ['nullable', 'string', 'max:998'],
            // Send as one of the mailbox's own addresses (an alias).
            'from' => ['nullable', 'email', 'max:255'],
        ];
    }

    /** Create or update a draft. */
    public function saveDraft(Request $request, ?MailMessage $draft = null): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        if ($draft) {
            $this->ownDraft($mailbox, $draft);
        }
        $data = $request->validate($this->rules());
        $this->ownAddress($mailbox, $data['from'] ?? null);
        // A reply quotes what was shown: proxied images go back to their own addresses.
        $html = HtmlCleaner::clean(RemoteImages::restore((string) ($data['html'] ?? '')));
        if ($draft) {
            $html = InlineImages::forStorage($html, $draft);
            RawMessages::forget($draft);
        }

        $draft ??= new MailMessage;
        $draft->forceFill(['mailbox_id' => $mailbox->id])->fill([
            'thread_id' => $draft->thread_id ?? ($data['in_reply_to'] ?? null
                ? ($mailbox->messages()->where('message_id', $data['in_reply_to'])->value('thread_id') ?? (string) Str::ulid())
                : (string) Str::ulid()),
            'message_id' => $draft->message_id ?? '<'.Str::ulid().'@draft>',
            'in_reply_to' => $data['in_reply_to'] ?? null,
            'from_name' => $request->user()->name,
            'from_email' => strtolower($data['from'] ?? $mailbox->address),
            'to' => $data['to'] ?? [],
            'cc' => $data['cc'] ?? [],
            'bcc' => $data['bcc'] ?? [],
            'subject' => $data['subject'] ?? '',
            'snippet' => mb_substr(HtmlCleaner::text($html), 0, 200),
            'html' => $html,
            'text' => HtmlCleaner::text($html),
            'labels' => [MailMessage::DRAFT],
            'read' => true,
            'sent_at' => now(),
        ])->save();

        return response()->json(['id' => $draft->id, 'thread_id' => $draft->thread_id]);
    }

    /** Only the mailbox's own address and its aliases can be sent from. */
    private function ownAddress(Mailbox $mailbox, ?string $address): void
    {
        if ($address && Mailboxes::byAddress([$address])->first()?->id !== $mailbox->id) {
            throw ValidationException::withMessages(['from' => 'You can only send from your own addresses.']);
        }
    }

    /**
     * Which of these recipients a message won't reach on the demo: everyone who isn't on it.
     * The composer warns before sending instead of a note arriving afterwards.
     */
    public function outside(Request $request): JsonResponse
    {
        $data = $request->validate(['addresses' => ['array', 'max:300'], 'addresses.*' => ['string', 'max:255']]);
        $mailbox = $this->mailbox($request);
        if (! Edition::isDemo()) {
            return response()->json(['outside' => []]);
        }
        $addresses = collect($data['addresses'] ?? [])->map(fn ($address) => strtolower(trim($address)))->filter()->unique();
        $hosted = Mailboxes::byAddress($addresses);
        $groups = Group::whereIn('address', $addresses)->pluck('address')->flip();

        return response()->json(['outside' => $addresses
            ->reject(fn ($address) => $hosted->has($address) || $groups->has($address) || Mailboxes::hostsDomainOf($address))
            ->values()]);
    }

    public function discard(Request $request, MailMessage $draft): JsonResponse
    {
        $this->ownDraft($this->mailbox($request), $draft);
        $draft->load('attachments')->purge();

        return response()->json(['ok' => true]);
    }

    public function send(Request $request, Postman $postman): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $data = $request->validate([
            ...$this->rules(),
            'draft' => ['nullable', 'string', 'size:26'],
            // The webmail holds every message for the undo window; a time sends it later.
            'undo' => ['boolean'],
            'send_at' => ['nullable', 'date', 'after:now'],
        ]);
        abort_if(empty($data['to']) && empty($data['cc']) && empty($data['bcc']), 422, 'Add at least one recipient.');
        $this->ownAddress($mailbox, $data['from'] ?? null);
        $data['html'] = RemoteImages::restore((string) ($data['html'] ?? ''));

        $draft = null;
        if (! empty($data['draft'])) {
            $draft = $mailbox->messages()->findOrFail($data['draft']);
            $this->ownDraft($mailbox, $draft);
            $data['html'] = InlineImages::forStorage(HtmlCleaner::clean((string) ($data['html'] ?? '')), $draft);
            // Images taken out of the body don't travel as hidden parts.
            $draft->attachments()->where('inline', true)->get()
                ->reject(fn ($image) => str_contains($data['html'], 'cid:'.$image->content_id))->each->delete();
        }
        if (! empty($data['send_at'])) {
            $held = $postman->schedule($mailbox, $data, $draft, Carbon::parse($data['send_at']));

            return response()->json(['id' => $held->id, 'thread_id' => $held->thread_id, 'scheduled_at' => $held->scheduled_at], 201);
        }
        if ($request->boolean('undo')) {
            $seconds = MailSetting::find($mailbox->id)?->undo_seconds ?? 5;
            $held = $postman->schedule($mailbox, $data, $draft, now()->addSeconds($seconds));

            return response()->json(['id' => $held->id, 'thread_id' => $held->thread_id, 'undo_until' => $held->scheduled_at], 201);
        }
        $sent = $postman->send($mailbox, $data, $draft);

        return response()->json(['id' => $sent->id, 'thread_id' => $sent->thread_id], 201);
    }

    /** Send a held message now: the undo window is over, or "Send now" on a scheduled one. */
    public function release(Request $request, MailMessage $message, Postman $postman): JsonResponse
    {
        abort_unless($message->mailbox_id === $this->mailbox($request)->id, 404);
        try {
            return response()->json(['sent' => $postman->release($message)]);
        } catch (TransportExceptionInterface $error) {
            // The mail service can't take it right now: it stays in the outbox and is tried again shortly.
            report($error);

            return response()->json(['sent' => false, 'retrying' => true]);
        }
    }

    /** Undo send, or cancel a scheduled send: back to a draft to edit. */
    public function cancel(Request $request, MailMessage $message, Postman $postman): JsonResponse
    {
        abort_unless($message->mailbox_id === $this->mailbox($request)->id, 404);
        abort_unless($postman->cancel($message), 409, 'The message has already been sent.');

        return response()->json(MessageView::toArray($message->fresh()));
    }

    /** Attach an uploaded file to a draft. */
    public function attach(Request $request, MailMessage $draft): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $this->ownDraft($mailbox, $draft);
        RawMessages::forget($draft);
        $data = $request->validate([
            'file' => ['required', 'file', 'max:'.intdiv(config('megawerk.mail.max_attachment_size'), 1024)],
            'inline' => ['boolean'],
        ]);
        $file = $data['file'];
        $inline = ($data['inline'] ?? false) && str_starts_with((string) $file->getMimeType(), 'image/');
        $this->checkTotal($draft, $file->getSize());

        $disk = config('drive.disk');
        $path = 'mail/'.$mailbox->id.'/'.Str::ulid();
        Storage::disk($disk)->putFileAs(dirname($path), $file, basename($path));
        $attachment = $draft->attachments()->create([
            'name' => mb_substr($file->getClientOriginalName() ?: 'attachment', 0, 255),
            'mime_type' => $file->getClientMimeType(),
            'size' => $file->getSize(),
            'disk' => $disk,
            'path' => $path,
            'content_id' => $inline ? Str::ulid().'@megawerk' : null,
            'inline' => $inline,
        ]);

        return response()->json([
            ...$attachment->only('id', 'name', 'size', 'mime_type', 'content_id', 'inline'),
            'url' => $inline ? route('mail.attachments.show', ['attachment' => $attachment->id, 'inline' => 1]) : null,
        ], 201);
    }

    /** Forwarding: the attachments of a message in your mailbox come along (sharing the stored files). */
    public function attachForwarded(Request $request, MailMessage $draft): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $this->ownDraft($mailbox, $draft);
        RawMessages::forget($draft);
        $source = $mailbox->messages()->with('attachments')->findOrFail($request->validate(['message' => ['required', 'string', 'size:26']])['message']);

        $copies = $source->attachments->map(fn ($attachment) => $draft->attachments()->create(
            $attachment->only('name', 'mime_type', 'size', 'disk', 'path', 'content_id', 'inline')
        ));

        return response()->json(['attachments' => $copies->where('inline', false)->values()->map->only('id', 'name', 'size', 'mime_type')], 201);
    }

    /** Files and folders to pick from Drive: a folder's contents, or a search across what you can open. */
    public function driveFiles(Request $request, DriveAccess $access): JsonResponse
    {
        $user = $request->user();
        $query = trim((string) $request->query('q', ''));
        $folder = $request->query('folder') ? DriveItem::findOrFail($request->query('folder')) : null;
        if ($folder) {
            Gate::authorize('view', $folder);
        }

        $items = $query !== ''
            ? DriveItem::visible()->where('type', '!=', DriveItemType::Folder)
                ->where(fn ($mine) => $mine->where('user_id', $user->id)->orWhereIn('id', DriveItemShare::where('user_id', $user->id)->select('drive_item_id')))
                ->whereRaw("lower(name) like ? escape '!'", ['%'.mb_strtolower(str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $query)).'%'])
                ->limit(50)->get()
            : ($folder
                ? $folder->children()->visible()->foldersFirst()->limit(200)->get()
                : $user->driveItems()->visible()->whereNull('parent_id')->foldersFirst()->limit(200)->get());

        return response()->json([
            'folder' => $folder?->only('id', 'name', 'parent_id'),
            'items' => $items->filter(fn (DriveItem $item) => $access->roleFor($user, $item) !== null)->values()->map(fn (DriveItem $item) => [
                ...$item->only('id', 'name', 'size', 'mime_type'),
                'type' => $item->type->value,
                'url' => match ($item->type) {
                    DriveItemType::Document => route('docs.show', $item),
                    DriveItemType::Spreadsheet => route('sheets.show', $item),
                    DriveItemType::Presentation => route('slides.show', $item),
                    DriveItemType::Folder => route('drive.folder', $item),
                    default => route('drive.items.download', $item),
                },
            ]),
        ]);
    }

    /** Attach a copy of a Drive file to a draft. */
    public function attachFromDrive(Request $request, MailMessage $draft): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $this->ownDraft($mailbox, $draft);
        RawMessages::forget($draft);
        $item = DriveItem::findOrFail($request->validate(['item' => ['required', 'string']])['item']);
        Gate::authorize('view', $item);
        abort_unless($item->type === DriveItemType::File && ! $item->pending && ! $item->isTrashed(), 422, 'Only files can be attached.');
        $this->checkTotal($draft, (int) $item->size);

        $disk = config('drive.disk');
        $path = 'mail/'.$mailbox->id.'/'.Str::ulid();
        Storage::disk($disk)->writeStream($path, Storage::disk($item->disk)->readStream($item->path));
        $attachment = $draft->attachments()->create(['name' => $item->name, 'mime_type' => $item->mime_type, 'size' => $item->size, 'disk' => $disk, 'path' => $path]);

        return response()->json($attachment->only('id', 'name', 'size', 'mime_type'), 201);
    }

    public function detach(Request $request, MailAttachment $attachment): JsonResponse
    {
        $draft = $attachment->message;
        $this->ownDraft($this->mailbox($request), $draft);
        RawMessages::forget($draft);
        if (! MailAttachment::where('path', $attachment->path)->whereKeyNot($attachment->id)->exists()) {
            Storage::disk($attachment->disk)->delete($attachment->path);
        }
        $attachment->delete();

        return response()->json(['ok' => true]);
    }

    /** Download (or, for images and PDFs with ?inline=1, show) an attachment of a message in your mailbox. */
    public function download(Request $request, MailAttachment $attachment): StreamedResponse
    {
        abort_unless($attachment->message->mailbox_id === $this->mailbox($request)->id, 404);
        // Shown in the conversation's preview: the types browsers render themselves, in a sandbox.
        $inline = $request->boolean('inline') && preg_match('#^(image/(png|jpeg|gif|webp)|application/pdf|text/plain|video/(mp4|webm)|audio/(mpeg|ogg|wav))$#', (string) $attachment->mime_type);

        return Storage::disk($attachment->disk)->response($attachment->path, $attachment->name, [
            'Content-Type' => $inline ? $attachment->mime_type : 'application/octet-stream',
            'Content-Security-Policy' => 'sandbox',
            'X-Content-Type-Options' => 'nosniff',
        ], $inline ? 'inline' : 'attachment');
    }

    /** "Save to Drive": a copy of the attachment in My Drive, counted against storage like an upload. */
    public function saveToDrive(Request $request, MailAttachment $attachment): JsonResponse
    {
        abort_unless($attachment->message->mailbox_id === $this->mailbox($request)->id, 404);
        $user = $request->user();
        if ($refusal = Quotas::refusal($user, (int) $attachment->size)) {
            throw ValidationException::withMessages(['size' => $refusal]);
        }
        $item = new DriveItem([
            'name' => mb_substr($attachment->name, 0, 255), 'size' => $attachment->size, 'mime_type' => $attachment->mime_type,
            'type' => DriveItemType::File, 'disk' => config('drive.disk'), 'pending' => false, 'uploaded_by' => $user->id,
        ]);
        $item->id = $item->newUniqueId();
        $item->path = "users/{$user->id}/{$item->id}";
        Storage::disk($item->disk)->writeStream($item->path, Storage::disk($attachment->disk)->readStream($attachment->path));
        $user->driveItems()->save($item);

        return response()->json(['id' => $item->id, 'name' => $item->name], 201);
    }

    private function checkTotal(MailMessage $draft, int $adding): void
    {
        abort_if($draft->attachments()->sum('size') + $adding > config('megawerk.mail.max_attachment_size'), 413, 'Attachments can be 25 MB in total.');
        abort_if(Demo::storageFull($adding), 413, 'The demo’s storage is full right now. Try again later.');
    }

    private function ownDraft(Mailbox $mailbox, MailMessage $draft): void
    {
        abort_unless($draft->mailbox_id === $mailbox->id && $draft->hasLabel(MailMessage::DRAFT), 404);
    }

    private function mailbox(Request $request): Mailbox
    {
        $mailbox = Mailboxes::for($request->user());
        abort_unless($mailbox, 409, 'Join or create an organization to use Mail.');

        return $mailbox;
    }
}
