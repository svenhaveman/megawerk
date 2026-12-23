<?php

namespace App\Support\Mail;

use App\Models\Mailbox;
use App\Models\MailMessage;

/**
 * Nudges: important mail you haven't answered in 3 to 14 days ("Reply?"), and mail you sent that nobody
 * has answered in that time ("Follow up?"). Newsletters, automatic mail and conversations waved away don't count.
 */
class Nudges
{
    private const AFTER_DAYS = 3;

    private const UNTIL_DAYS = 14;

    /**
     * @param  list<string>  $dismissed  conversations not to nudge about
     * @return list<array{thread_id: string, kind: 'reply'|'follow_up', days: int, subject: string, people: string}>
     */
    public static function for(Mailbox $mailbox, array $dismissed = [], int $limit = 3): array
    {
        $quietSince = now()->subDays(self::AFTER_DAYS);
        $threads = $mailbox->messages()->whereBetween('sent_at', [now()->subDays(self::UNTIL_DAYS), $quietSince])
            ->whereJsonDoesntContain('labels', MailMessage::DRAFT)->whereNotIn('thread_id', $dismissed)
            ->orderByDesc('sent_at')->limit(100)->pluck('thread_id')->unique();
        if ($threads->isEmpty()) {
            return [];
        }
        $nudges = [];
        $conversations = $mailbox->messages()->whereIn('thread_id', $threads)->whereJsonDoesntContain('labels', MailMessage::DRAFT)
            ->whereJsonDoesntContain('labels', MailMessage::SCHEDULED)->orderBy('sent_at')->get()->groupBy('thread_id');
        foreach ($threads as $thread) {
            $messages = $conversations[$thread] ?? collect();
            $last = $messages->last();
            // Anything since (an answer, a follow-up) and the conversation isn't waiting any more.
            if (! $last || $last->sent_at === null || $last->sent_at->gt($quietSince) || $last->hasLabel(MailMessage::TRASH) || $last->hasLabel(MailMessage::SPAM)) {
                continue;
            }
            $kind = self::kind($mailbox, $last);
            if ($kind) {
                $other = $kind === 'reply' ? ($last->from_name ?: $last->from_email) : collect($last->to)->map(fn ($person) => $person['name'] ?: $person['email'])->implode(', ');
                $nudges[] = ['thread_id' => $thread, 'kind' => $kind, 'days' => (int) $last->sent_at->diffInDays(now()), 'subject' => (string) $messages->first()->subject, 'people' => $other];
            }
            if (count($nudges) >= $limit) {
                break;
            }
        }

        return $nudges;
    }

    private static function kind(Mailbox $mailbox, MailMessage $last): ?string
    {
        if (! empty($last->auth['automatic'])) {
            return null;
        }
        if ($last->hasLabel(MailMessage::SENT)) {
            $others = collect([...$last->to, ...$last->cc])->reject(fn ($person) => strtolower($person['email']) === $mailbox->address);

            return $others->isNotEmpty() ? 'follow_up' : null;
        }
        $automatic = ! empty($last->auth['unsubscribe']) || preg_match('/(no-?reply|mailer-daemon|notifications?@)/i', $last->from_email);

        return ! $automatic && $last->hasLabel(MailMessage::INBOX) && $last->hasLabel(MailMessage::IMPORTANT) ? 'reply' : null;
    }
}
