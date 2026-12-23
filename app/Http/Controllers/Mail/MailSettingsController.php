<?php

namespace App\Http\Controllers\Mail;

use App\Http\Controllers\Controller;
use App\Mail\ForwardingConfirmationMail;
use App\Models\Mailbox;
use App\Models\MailFilter;
use App\Models\MailForwardingAddress;
use App\Models\MailLabel;
use App\Models\MailSetting;
use App\Models\MailTemplate;
use App\Support\Auth\Security;
use App\Support\Edition;
use App\Support\Mail\Filters;
use App\Support\Mail\HtmlCleaner;
use App\Support\Mail\Mailboxes;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** A mailbox's own labels, signature and vacation responder. */
class MailSettingsController extends Controller
{
    public function update(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $data = $request->validate([
            'signature' => ['nullable', 'string', 'max:20000'],
            'vacation' => ['nullable', 'array'],
            'vacation.enabled' => ['boolean'],
            'vacation.subject' => ['nullable', 'string', 'max:255'],
            'vacation.message' => ['nullable', 'string', 'max:20000'],
            'vacation.starts_at' => ['nullable', 'date_format:Y-m-d'],
            'vacation.ends_at' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:vacation.starts_at'],
            'vacation.contacts_only' => ['boolean'],
            'undo_seconds' => ['sometimes', Rule::in([5, 10, 20, 30])],
            'ask_images' => ['sometimes', 'boolean'],
            'forward_to' => ['sometimes', 'nullable', Rule::exists(MailForwardingAddress::class, 'address')->where('mailbox_id', $mailbox->id)->whereNotNull('verified_at')],
            'forward_keep' => ['sometimes', Rule::in(['keep', 'read', 'archive', 'trash'])],
            'inbox_type' => ['sometimes', Rule::in(['default', 'important', 'unread', 'starred'])],
            'reading_pane' => ['sometimes', Rule::in(['none', 'right', 'below'])],
            'page_size' => ['sometimes', 'integer', Rule::in([25, 50, 100])],
            'nudges' => ['sometimes', 'boolean'],
            'conversation_view' => ['sometimes', 'boolean'],
            'categories' => ['sometimes', 'array'],
            'categories.*' => [Rule::in(['social', 'promotions', 'updates', 'forums'])],
            'density' => ['sometimes', Rule::in(['default', 'compact'])],
        ]);
        $settings = MailSetting::firstOrNew(['mailbox_id' => $mailbox->id]);
        if ($request->has('signature')) {
            $settings->signature = HtmlCleaner::clean((string) $data['signature']);
        }
        if ($request->has('vacation')) {
            $settings->vacation = $data['vacation'];
            // A new or changed responder answers everyone again.
            $settings->vacation_replied = [];
        }
        if (isset($data['undo_seconds'])) {
            $settings->undo_seconds = $data['undo_seconds'];
        }
        if (isset($data['ask_images'])) {
            $settings->ask_images = $data['ask_images'];
        }
        if (array_key_exists('forward_to', $data)) {
            $settings->forward_to = $data['forward_to'];
        }
        if (isset($data['forward_keep'])) {
            $settings->forward_keep = $data['forward_keep'];
        }
        $settings->fill(collect($data)->only(['inbox_type', 'reading_pane', 'density', 'page_size', 'nudges', 'categories', 'conversation_view'])->all());
        $settings->save();

        return response()->json(['signature' => $settings->signature, 'vacation' => $settings->vacation, 'undo_seconds' => $settings->undo_seconds]);
    }

    /** A new label, nested under another when a parent is given. */
    public function storeLabel(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $request->merge(['name' => $this->nestedName($mailbox, $request)]);
        $label = $mailbox->labels()->create($request->validate($this->labelRules($mailbox)));

        return response()->json($label->only(MailLabel::SHOWN), 201);
    }

    /** Rename (its sub-labels move with it), move under another label, recolour, or show and hide it. */
    public function updateLabel(Request $request, MailLabel $label): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        abort_unless($label->mailbox_id === $mailbox->id, 404);
        if ($request->has('name')) {
            $request->merge(['name' => $this->nestedName($mailbox, $request, $label)]);
        }
        $data = $request->validate(Arr::only($this->labelRules($mailbox, $label), array_keys($request->only(['name', 'color', 'show_in_menu', 'show_in_list']))));
        $before = $label->name;
        DB::transaction(function () use ($mailbox, $label, $data, $before) {
            $label->update($data);
            if ($label->name !== $before) {
                $this->renameChildren($mailbox, $before, $label->name);
            }
        });

        return response()->json($label->only(MailLabel::SHOWN));
    }

    /** Remove a label everywhere it's used; the messages stay, and its sub-labels move up a level. */
    public function destroyLabel(Request $request, MailLabel $label): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        abort_unless($label->mailbox_id === $mailbox->id, 404);
        $parent = str_contains($label->name, '/') ? Str::beforeLast($label->name, '/') : null;
        $mailbox->messages()->whereJsonContains('labels', $label->id)->get()->each(
            fn ($message) => $message->update(['labels' => array_values(array_diff($message->labels, [$label->id]))])
        );
        // Filters that applied it keep their other actions.
        $mailbox->filters()->get()->filter(fn (MailFilter $filter) => ($filter->actions['label'] ?? null) === $label->id)
            ->each(fn (MailFilter $filter) => $filter->update(['actions' => Arr::except($filter->actions, 'label')]));
        $label->delete();
        $this->renameChildren($mailbox, $label->name, $parent);

        return response()->json(['ok' => true]);
    }

    /** Add a forwarding address: its owner gets a link to confirm, and nothing is forwarded until they do. */
    public function addForwarding(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $address = strtolower((string) $request->validate(['address' => ['required', 'email', 'max:255']])['address']);
        if (Mailboxes::byAddress([$address])->contains(fn ($own) => $own->id === $mailbox->id)) {
            throw ValidationException::withMessages(['address' => 'That’s this mailbox’s own address.']);
        }
        // The confirmation goes out by system mail, which the demo doesn't send.
        if (Edition::isDemo()) {
            throw ValidationException::withMessages(['address' => 'The demo doesn’t forward mail. On your own MegaWerk it does.']);
        }
        if (! Security::get($mailbox->organization, 'external_forwarding') && ! Mailboxes::byAddress([$address])->contains(fn ($own) => $own->organization_id === $mailbox->organization_id)) {
            throw ValidationException::withMessages(['address' => 'Your organization doesn’t allow forwarding mail outside it.']);
        }
        abort_if($mailbox->forwardingAddresses()->count() >= 20, 422, 'That’s enough forwarding addresses.');
        $token = Str::random(48);
        $forwarding = $mailbox->forwardingAddresses()->updateOrCreate(['address' => $address], ['token_hash' => hash('sha256', $token)]);
        Mail::to($address)->send(new ForwardingConfirmationMail($forwarding, route('mail.forwarding.confirm', $token)));

        return response()->json($forwarding->only('id', 'address', 'verified_at'), 201);
    }

    public function removeForwarding(Request $request, MailForwardingAddress $forwarding): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        abort_unless($forwarding->mailbox_id === $mailbox->id, 404);
        MailSetting::where('mailbox_id', $mailbox->id)->where('forward_to', $forwarding->address)->update(['forward_to' => null]);
        $mailbox->filters()->get()->filter(fn (MailFilter $filter) => ($filter->actions['forward'] ?? null) === $forwarding->address)
            ->each(fn (MailFilter $filter) => $filter->update(['actions' => Arr::except($filter->actions, 'forward')]));
        $forwarding->delete();

        return response()->json(['ok' => true]);
    }

    /** The confirmation link, for the owner of the address (no sign-in): a page with a button, since link scanners open links. */
    public function showConfirmation(string $token): HttpResponse
    {
        $forwarding = MailForwardingAddress::where('token_hash', hash('sha256', $token))->with('mailbox')->first();
        abort_unless($forwarding, 404);

        return response()->view('mail-forwarding-confirm', ['forwarding' => $forwarding, 'token' => $token]);
    }

    public function confirm(string $token): HttpResponse
    {
        $forwarding = MailForwardingAddress::where('token_hash', hash('sha256', $token))->with('mailbox')->first();
        abort_unless($forwarding, 404);
        $forwarding->update(['verified_at' => $forwarding->verified_at ?? now()]);

        return response()->view('mail-forwarding-confirm', ['forwarding' => $forwarding, 'token' => $token, 'confirmed' => true]);
    }

    /** Block a sender: their mail goes to Spam from now on. */
    public function block(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $email = strtolower($request->validate(['email' => ['required', 'email', 'max:255']])['email']);
        abort_if($email === $mailbox->address, 422, 'You can’t block yourself.');
        $settings = MailSetting::firstOrNew(['mailbox_id' => $mailbox->id]);
        $settings->blocked = array_values(array_unique([...($settings->blocked ?? []), $email]));
        $settings->save();

        return response()->json(['blocked' => $settings->blocked]);
    }

    public function unblock(Request $request): JsonResponse
    {
        $email = strtolower((string) $request->validate(['email' => ['required', 'string']])['email']);
        $settings = MailSetting::firstOrNew(['mailbox_id' => $this->mailbox($request)->id]);
        $settings->blocked = array_values(array_diff($settings->blocked ?? [], [$email]));
        $settings->save();

        return response()->json(['blocked' => $settings->blocked]);
    }

    public function storeFilter(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $filter = $mailbox->filters()->create($this->validFilter($request, $mailbox));
        $applied = $request->boolean('apply_existing') ? Filters::applyToExisting($filter) : 0;

        return response()->json([...$filter->only('id', 'criteria', 'actions'), 'applied' => $applied], 201);
    }

    public function updateFilter(Request $request, MailFilter $filter): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        abort_unless($filter->mailbox_id === $mailbox->id, 404);
        $filter->update($this->validFilter($request, $mailbox));
        $applied = $request->boolean('apply_existing') ? Filters::applyToExisting($filter) : 0;

        return response()->json([...$filter->only('id', 'criteria', 'actions'), 'applied' => $applied]);
    }

    public function destroyFilter(Request $request, MailFilter $filter): JsonResponse
    {
        abort_unless($filter->mailbox_id === $this->mailbox($request)->id, 404);
        $filter->delete();

        return response()->json(['ok' => true]);
    }

    /** @return array{criteria: array, actions: array} */
    private function validFilter(Request $request, Mailbox $mailbox): array
    {
        $data = $request->validate([
            'criteria' => ['required', 'array'],
            'criteria.from' => ['nullable', 'string', 'max:255'],
            'criteria.to' => ['nullable', 'string', 'max:255'],
            'criteria.subject' => ['nullable', 'string', 'max:255'],
            'criteria.has_words' => ['nullable', 'string', 'max:500'],
            'criteria.doesnt_have' => ['nullable', 'string', 'max:500'],
            'criteria.has_attachment' => ['boolean'],
            'actions' => ['required', 'array'],
            'actions.skip_inbox' => ['boolean'],
            'actions.mark_read' => ['boolean'],
            'actions.star' => ['boolean'],
            'actions.never_spam' => ['boolean'],
            'actions.trash' => ['boolean'],
            'actions.important' => ['boolean'],
            'actions.not_important' => ['boolean'],
            'actions.forward' => ['nullable', Rule::exists(MailForwardingAddress::class, 'address')->where('mailbox_id', $mailbox->id)->whereNotNull('verified_at')],
            'actions.label' => ['nullable', Rule::exists(MailLabel::class, 'id')->where('mailbox_id', $mailbox->id)],
            'actions.template' => ['nullable', Rule::exists(MailTemplate::class, 'id')->where('mailbox_id', $mailbox->id)],
            'apply_existing' => ['boolean'],
        ]);
        // Only what's filled in counts; a filter needs something to match and something to do.
        $keep = fn (array $values) => array_filter($values, fn ($value) => $value !== null && $value !== '' && $value !== false);
        $criteria = $keep(Arr::only($data['criteria'], ['from', 'to', 'subject', 'has_words', 'doesnt_have', 'has_attachment']));
        $actions = $keep(Arr::only($data['actions'], ['skip_inbox', 'mark_read', 'star', 'never_spam', 'trash', 'label', 'important', 'not_important', 'forward', 'template']));
        if (! $criteria) {
            throw ValidationException::withMessages(['criteria' => 'Fill in at least one thing to match.']);
        }
        if (! $actions) {
            throw ValidationException::withMessages(['actions' => 'Choose at least one thing to do with matching mail.']);
        }

        return ['criteria' => $criteria, 'actions' => $actions];
    }

    private function labelRules(Mailbox $mailbox, ?MailLabel $label = null): array
    {
        return [
            'name' => ['required', 'string', 'max:100', 'not_regex:#(^/|/$|//)#', Rule::unique('mail_labels', 'name')->where('mailbox_id', $mailbox->id)->ignore($label?->id)],
            'color' => ['nullable', 'regex:/^#[0-9a-f]{6}$/i'],
            'show_in_menu' => ['sometimes', Rule::in(['show', 'hide', 'unread'])],
            'show_in_list' => ['sometimes', 'boolean'],
        ];
    }

    /** The label's full name: under its parent ("Clients/Acme") when one is given, never under itself or its own sub-labels. */
    private function nestedName(Mailbox $mailbox, Request $request, ?MailLabel $label = null): string
    {
        $name = trim((string) $request->input('name'));
        // Renamed without saying where: it stays under the parent it had.
        if (! $request->has('parent')) {
            return $label && str_contains($label->name, '/') ? Str::beforeLast($label->name, '/').'/'.$name : $name;
        }
        if (! $request->filled('parent')) {
            return $name;
        }
        $parent = $mailbox->labels()->findOrFail($request->input('parent'));
        if ($label && ($parent->id === $label->id || str_starts_with($parent->name.'/', $label->name.'/'))) {
            throw ValidationException::withMessages(['parent' => 'A label can’t go under itself.']);
        }

        return $parent->name.'/'.$name;
    }

    /** Sub-labels follow their parent's new name (or move up a level when it's gone: $to null). */
    private function renameChildren(Mailbox $mailbox, string $from, ?string $to): void
    {
        $mailbox->labels()->where('name', 'like', str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $from).'/%')->get()
            ->filter(fn (MailLabel $child) => str_starts_with($child->name, $from.'/'))
            ->each(function (MailLabel $child) use ($from, $to) {
                $rest = substr($child->name, strlen($from) + 1);
                $child->update(['name' => $to !== null ? "{$to}/{$rest}" : $rest]);
            });
    }

    private function mailbox(Request $request): Mailbox
    {
        $mailbox = Mailboxes::for($request->user());
        abort_unless($mailbox, 409, 'Join or create an organization to use Mail.');

        return $mailbox;
    }
}
