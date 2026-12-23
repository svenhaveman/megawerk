<?php

namespace App\Support\Mail;

use App\Models\MailFilter;
use App\Models\MailMessage;

/**
 * Filters: incoming mail matching from, to, subject, words or
 * attachments gets labelled, archived, starred, marked read or trashed.
 */
class Filters
{
    /**
     * Run a mailbox's filters on a message that just arrived in it.
     *
     * @return array{forward: list<string>, templates: list<string>} where matching filters forward it, and the templates they answer with
     */
    public static function apply(MailMessage $message): array
    {
        $forward = [];
        $templates = [];
        $filters = MailFilter::where('mailbox_id', $message->mailbox_id)->oldest()->get();
        foreach ($filters as $filter) {
            if (self::matches($filter->criteria, $message)) {
                self::act($filter->actions, $message);
                if (! empty($filter->actions['forward'])) {
                    $forward[] = $filter->actions['forward'];
                }
                if (! empty($filter->actions['template'])) {
                    $templates[] = $filter->actions['template'];
                }
            }
        }
        if ($message->isDirty()) {
            $message->save();
        }

        return ['forward' => $forward, 'templates' => array_values(array_unique($templates))];
    }

    /** "Also apply filter to matching conversations": what's already in the mailbox. */
    public static function applyToExisting(MailFilter $filter): int
    {
        $changed = 0;
        MailMessage::where('mailbox_id', $filter->mailbox_id)
            ->whereJsonDoesntContain('labels', MailMessage::SENT)
            ->whereJsonDoesntContain('labels', MailMessage::DRAFT)
            ->whereJsonDoesntContain('labels', MailMessage::SCHEDULED)
            ->chunkById(500, function ($messages) use ($filter, &$changed) {
                foreach ($messages as $message) {
                    if (self::matches($filter->criteria, $message)) {
                        self::act($filter->actions, $message);
                        if ($message->isDirty()) {
                            $message->save();
                            $changed++;
                        }
                    }
                }
            });

        return $changed;
    }

    public static function matches(array $criteria, MailMessage $message): bool
    {
        $contains = fn (string $haystack, string $needle) => str_contains(mb_strtolower($haystack), mb_strtolower(trim($needle)));
        $people = fn (array $list) => collect($list)->map(fn ($person) => ($person['name'] ?? '').' '.$person['email'])->implode(' ');
        $words = fn (?string $text) => array_filter(preg_split('/\s+/', trim((string) $text)) ?: []);
        $body = $message->subject.' '.$message->text;

        return (empty($criteria['from']) || $contains(($message->from_name ?? '').' '.$message->from_email, $criteria['from']))
            && (empty($criteria['to']) || $contains($people([...$message->to, ...$message->cc]), $criteria['to']))
            && (empty($criteria['subject']) || $contains((string) $message->subject, $criteria['subject']))
            && collect($words($criteria['has_words'] ?? null))->every(fn ($word) => $contains($body, $word))
            && collect($words($criteria['doesnt_have'] ?? null))->doesntContain(fn ($word) => $contains($body, $word))
            && (empty($criteria['has_attachment']) || $message->attachments()->where('inline', false)->exists());
    }

    private static function act(array $actions, MailMessage $message): void
    {
        $labels = $message->labels;
        if (! empty($actions['never_spam']) && in_array(MailMessage::SPAM, $labels, true)) {
            $labels = [...array_diff($labels, [MailMessage::SPAM]), MailMessage::INBOX];
        }
        if (! empty($actions['skip_inbox'])) {
            $labels = array_diff($labels, [MailMessage::INBOX]);
        }
        if (! empty($actions['trash'])) {
            $labels = [...array_diff($labels, [MailMessage::INBOX]), MailMessage::TRASH];
        }
        if (! empty($actions['label'])) {
            $labels[] = $actions['label'];
        }
        if (! empty($actions['important'])) {
            $labels[] = MailMessage::IMPORTANT;
        }
        if (! empty($actions['not_important'])) {
            $labels = array_diff($labels, [MailMessage::IMPORTANT]);
        }
        $message->labels = array_values(array_unique($labels));
        if (! empty($actions['mark_read'])) {
            $message->read = true;
        }
        if (! empty($actions['star'])) {
            $message->starred = true;
        }
    }
}
