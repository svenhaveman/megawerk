<?php

namespace App\Support\Mail;

use App\Models\MailMessage;
use Carbon\CarbonInterface;

/** Snoozing a conversation takes it out of the inbox until a time; then it comes back on top, unread. */
class Snooze
{
    public static function until(string $mailboxId, string $threadId, CarbonInterface $until): void
    {
        foreach (self::thread($mailboxId, $threadId)->get() as $message) {
            $message->update([
                'labels' => array_values(array_unique([...array_diff($message->labels, [MailMessage::INBOX]), MailMessage::SNOOZED])),
                'snoozed_until' => $until,
            ]);
        }
    }

    /** Back to the inbox: when the time comes, when unsnoozed, or when a new message arrives in it. */
    public static function wake(string $mailboxId, string $threadId): void
    {
        $messages = self::thread($mailboxId, $threadId)->whereJsonContains('labels', MailMessage::SNOOZED)->orderBy('sent_at')->get();
        foreach ($messages as $message) {
            $received = ! $message->hasLabel(MailMessage::SENT) && ! $message->hasLabel(MailMessage::DRAFT);
            $message->update([
                'labels' => array_values(array_unique([...array_diff($message->labels, [MailMessage::SNOOZED]), ...($received ? [MailMessage::INBOX] : [])])),
                'snoozed_until' => null,
                'woke_at' => now(),
            ]);
        }
        $messages->last()?->update(['read' => false]);
    }

    private static function thread(string $mailboxId, string $threadId)
    {
        return MailMessage::where('mailbox_id', $mailboxId)->where('thread_id', $threadId);
    }
}
