<?php

namespace App\Listeners;

use App\Models\MailMessage;
use App\Support\Edition;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\OutboundMail;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Str;

/**
 * The demo sends nothing but the mail people need to get into their account: anyone can sign up, so anything else could
 * be used to bother strangers. Returning false stops Laravel's mailer. Mail between people on the demo is delivered
 * without it; for a message to someone elsewhere, the sender finds a note in their inbox.
 */
class KeepDemoMailInside
{
    private const ALLOWED = [VerifyEmail::class, ResetPassword::class];

    public function handle(MessageSending $event): ?bool
    {
        if (! Edition::isDemo() || in_array($event->data['__laravel_notification'] ?? null, self::ALLOWED, true)) {
            return null;
        }
        // Automatic replies (the vacation responder) just don't go; people get told.
        if (is_a((string) ($event->data['__laravel_mailable'] ?? ''), OutboundMail::class, true) && empty($event->data['automatic'])) {
            $this->tellSender($event);
        }

        return false;
    }

    private function tellSender(MessageSending $event): void
    {
        $mailbox = Mailboxes::byAddress([$event->message->getFrom()[0]?->getAddress() ?? ''])->first();
        if (! $mailbox) {
            return;
        }
        $messageId = '<'.trim((string) $event->message->getHeaders()->get('Message-ID')?->getBodyAsString(), '<>').'>';
        $sent = $mailbox->messages()->where('message_id', $messageId)->first();
        $who = collect($event->data['recipients'] ?? [])->pluck('email')->implode(', ');
        $notice = new MailMessage;
        $notice->forceFill(['mailbox_id' => $mailbox->id])->fill([
            'thread_id' => $sent?->thread_id ?? (string) Str::ulid(),
            'message_id' => '<'.Str::ulid().'@'.Str::after($mailbox->address, '@').'>',
            'in_reply_to' => $messageId,
            'from_name' => 'MegaWerk',
            'from_email' => 'mailer-daemon@'.Str::after($mailbox->address, '@'),
            'to' => [['name' => $mailbox->owner->name, 'email' => $mailbox->address]],
            'cc' => [],
            'bcc' => [],
            'subject' => 'Not sent outside the demo',
            'snippet' => "Your message wasn’t sent to {$who}: in the demo, mail only reaches people on the demo.",
            'html' => '<p>Your message wasn’t sent to <b>'.e($who).'</b>. In the demo, mail only reaches people on the demo.</p>'
                .'<p>Install MegaWerk on your own server to write to anyone: <a href="'.e(route('help.show', 'self-hosting')).'">how to install it</a>.</p>',
            'text' => "Your message wasn’t sent to {$who}. In the demo, mail only reaches people on the demo. Install MegaWerk on your own server to write to anyone: ".route('help.show', 'self-hosting'),
            'labels' => [MailMessage::INBOX],
            'read' => false,
            'sent_at' => now(),
        ])->save();
    }
}
