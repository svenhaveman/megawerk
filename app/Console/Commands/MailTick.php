<?php

namespace App\Console\Commands;

use App\Models\MailMessage;
use App\Support\Mail\Postman;
use App\Support\Mail\Snooze;
use Illuminate\Console\Command;
use Throwable;

/** Every minute: send held mail that's due (scheduled, or an undo window whose tab was closed) and wake snoozed conversations. */
class MailTick extends Command
{
    protected $signature = 'mail:tick';

    protected $description = 'Send scheduled mail and wake snoozed conversations';

    public function handle(Postman $postman): int
    {
        $due = MailMessage::whereNotNull('scheduled_at')->where('scheduled_at', '<=', now())->orderBy('scheduled_at')->limit(200)->get();
        foreach ($due as $message) {
            try {
                $postman->release($message);
            } catch (Throwable $error) {
                // One failing message (the mailer down) mustn't hold up the rest; it stays held and is tried again.
                report($error);
            }
        }

        $snoozed = MailMessage::whereNotNull('snoozed_until')->where('snoozed_until', '<=', now())
            ->select('mailbox_id', 'thread_id')->distinct()->limit(500)->get();
        foreach ($snoozed as $thread) {
            Snooze::wake($thread->mailbox_id, $thread->thread_id);
        }

        return self::SUCCESS;
    }
}
