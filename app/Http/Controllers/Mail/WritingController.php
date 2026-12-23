<?php

namespace App\Http\Controllers\Mail;

use App\Http\Controllers\Controller;
use App\Models\Mailbox;
use App\Models\MailFilter;
use App\Models\MailSetting;
use App\Models\MailSignature;
use App\Models\MailTemplate;
use App\Support\Mail\HtmlCleaner;
use App\Support\Mail\Mailboxes;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Validation\Rule;

/** Mail settings for writing: signatures (one for new mail, one for replies) and templates. */
class WritingController extends Controller
{
    public function storeSignature(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        abort_if($mailbox->hasMany(MailSignature::class)->count() >= 20, 422, 'That’s enough signatures.');
        $data = $request->validate(['name' => ['required', 'string', 'max:100'], 'html' => ['nullable', 'string', 'max:20000']]);
        $signature = MailSignature::create(['mailbox_id' => $mailbox->id, 'name' => $data['name'], 'html' => HtmlCleaner::clean((string) ($data['html'] ?? ''))]);
        // The first one is used straight away.
        $settings = MailSetting::firstOrNew(['mailbox_id' => $mailbox->id]);
        if (! $settings->signature_new && ! $settings->signature_reply) {
            $settings->fill(['signature_new' => $signature->id, 'signature_reply' => $signature->id])->save();
        }

        return response()->json($signature->only('id', 'name', 'html'), 201);
    }

    public function updateSignature(Request $request, MailSignature $signature): JsonResponse
    {
        $this->own($request, $signature->mailbox_id);
        $data = $request->validate(['name' => ['required', 'string', 'max:100'], 'html' => ['nullable', 'string', 'max:20000']]);
        $signature->update(['name' => $data['name'], 'html' => HtmlCleaner::clean((string) ($data['html'] ?? ''))]);

        return response()->json($signature->only('id', 'name', 'html'));
    }

    public function destroySignature(Request $request, MailSignature $signature): JsonResponse
    {
        $this->own($request, $signature->mailbox_id);
        MailSetting::where('mailbox_id', $signature->mailbox_id)->where('signature_new', $signature->id)->update(['signature_new' => null]);
        MailSetting::where('mailbox_id', $signature->mailbox_id)->where('signature_reply', $signature->id)->update(['signature_reply' => null]);
        $settings = MailSetting::where('mailbox_id', $signature->mailbox_id)->first();
        if ($settings?->address_signatures) {
            $settings->address_signatures = array_map(fn (array $pair) => array_map(fn ($id) => $id === $signature->id ? null : $id, $pair), $settings->address_signatures);
            $settings->save();
        }
        $signature->delete();

        return response()->json(['ok' => true]);
    }

    /**
     * Which signature goes on new mail, and which on replies and forwards (or none): for the mailbox's own address,
     * or for sending as one of its aliases, where "same" follows the mailbox's own.
     */
    public function defaults(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        $ids = MailSignature::where('mailbox_id', $mailbox->id)->pluck('id')->all();
        $address = $request->validate(['address' => ['nullable', 'string', Rule::in($mailbox->aliases()->pluck('address')->all())]])['address'] ?? null;
        $choices = $address ? [...$ids, 'same'] : $ids;
        $data = $request->validate([
            'signature_new' => ['nullable', 'in:'.implode(',', $choices ?: ['-'])],
            'signature_reply' => ['nullable', 'in:'.implode(',', $choices ?: ['-'])],
        ]);
        $settings = MailSetting::firstOrNew(['mailbox_id' => $mailbox->id]);
        if (! $address) {
            $settings->fill($data)->save();

            return response()->json($data);
        }
        // Only what differs from the mailbox's own is kept for the alias.
        $perAddress = $settings->address_signatures ?? [];
        $own = array_filter(['new' => $data['signature_new'] ?? null, 'reply' => $data['signature_reply'] ?? null], fn ($choice) => $choice !== 'same');
        if ($own) {
            $perAddress[$address] = $own;
        } else {
            unset($perAddress[$address]);
        }
        $settings->address_signatures = $perAddress ?: null;
        $settings->save();

        return response()->json(['address_signatures' => (object) $perAddress]);
    }

    public function storeTemplate(Request $request): JsonResponse
    {
        $mailbox = $this->mailbox($request);
        abort_if(MailTemplate::where('mailbox_id', $mailbox->id)->count() >= 100, 422, 'That’s enough templates.');
        $data = $request->validate(['name' => ['required', 'string', 'max:100'], 'subject' => ['nullable', 'string', 'max:255'], 'html' => ['nullable', 'string', 'max:500000']]);
        $template = MailTemplate::create(['mailbox_id' => $mailbox->id, 'name' => $data['name'], 'subject' => (string) ($data['subject'] ?? ''), 'html' => HtmlCleaner::clean((string) ($data['html'] ?? ''))]);

        return response()->json($template->only('id', 'name', 'subject', 'html'), 201);
    }

    public function destroyTemplate(Request $request, MailTemplate $template): JsonResponse
    {
        $this->own($request, $template->mailbox_id);
        // Filters that sent it keep their other actions (or go, when it was all they did).
        MailFilter::where('mailbox_id', $template->mailbox_id)->get()->filter(fn (MailFilter $filter) => ($filter->actions['template'] ?? null) === $template->id)
            ->each(fn (MailFilter $filter) => count($filter->actions) > 1 ? $filter->update(['actions' => Arr::except($filter->actions, 'template')]) : $filter->delete());
        $template->delete();

        return response()->json(['ok' => true]);
    }

    private function own(Request $request, string $mailboxId): void
    {
        abort_unless($mailboxId === $this->mailbox($request)->id, 404);
    }

    private function mailbox(Request $request): Mailbox
    {
        $mailbox = Mailboxes::for($request->user());
        abort_unless($mailbox, 409, 'Join or create an organization to use Mail.');

        return $mailbox;
    }
}
