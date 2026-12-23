<?php

namespace App\Support\Mail;

use App\Models\Mailbox;
use App\Models\MailContact;
use App\Models\MailMessage;

/**
 * The importance marker, without the guesswork of a model: mail is
 * important when it's written to you by a colleague, by someone you've
 * written to, or in a conversation you're part of. Automatic mail never is.
 */
class Importance
{
    public static function guess(Mailbox $mailbox, MailMessage $message, bool $automatic): bool
    {
        $sender = strtolower($message->from_email);
        if ($automatic || preg_match('/(no-?reply|mailer-daemon|notifications?|newsletter|bounce)/', $sender)) {
            return false;
        }
        $toMe = collect($message->to)->contains(fn ($person) => strtolower($person['email']) === $mailbox->address);

        return ($toMe && Mailboxes::isColleague($mailbox, $sender))
            || $mailbox->messages()->labelled(MailMessage::SENT)->where('thread_id', $message->thread_id)->exists()
            || MailContact::where('mailbox_id', $mailbox->id)->where('email', $sender)->exists();
    }
}
