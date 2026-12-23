<?php

namespace App\Support\Mail;

use App\Models\Mailbox;
use App\Models\MailMessage;
use App\Models\MailSetting;
use Illuminate\Support\Facades\DB;

/**
 * Each mailbox's own spam filter, learning from you: messages you report
 * as spam or rescue from it (and those you reply to) teach it which words
 * and senders mean spam. A naive Bayes classifier over the most telling
 * words, as spam filters have done since Paul Graham's "A Plan for Spam".
 */
class SpamFilter
{
    /** It decides only once it has seen this much of both. */
    private const MIN_TRAINED = 5;

    private const THRESHOLD = 0.9;

    /** @return array<int, string> */
    public static function tokens(MailMessage $message): array
    {
        $words = fn (string $text) => preg_match_all('/[\p{L}\p{N}$€£][\p{L}\p{N}\'$€£.-]{2,30}/u', mb_strtolower($text), $found) ? $found[0] : [];
        $address = strtolower($message->from_email);
        $tokens = [
            ...array_map(fn ($word) => 's:'.$word, $words((string) $message->subject)),
            ...$words(mb_substr((string) $message->text, 0, 10_000)),
            'from:'.$address,
            'domain:'.substr(strrchr($address, '@') ?: '', 1),
        ];

        return array_slice(array_values(array_unique(array_map(fn ($token) => mb_substr(trim($token, '.-\''), 0, 64), $tokens))), 0, 400);
    }

    /** How likely a message is spam, or null while the filter hasn't learnt enough. */
    public static function probability(Mailbox $mailbox, MailMessage $message): ?float
    {
        $settings = MailSetting::find($mailbox->id);
        [$spam, $ham] = [(int) $settings?->spam_trained, (int) $settings?->ham_trained];
        if ($spam < self::MIN_TRAINED || $ham < self::MIN_TRAINED) {
            return null;
        }
        $counts = DB::table('mail_spam_tokens')->where('mailbox_id', $mailbox->id)->whereIn('token', self::tokens($message))->get();
        $scores = $counts->map(function ($count) use ($spam, $ham) {
            $inSpam = $count->spam / $spam;
            $inHam = $count->ham / $ham;
            $p = $inSpam / max($inSpam + $inHam, 1e-9);
            $seen = $count->spam + $count->ham;

            // Robinson's correction: a word seen once says little.
            return (0.5 + $seen * $p) / (1 + $seen);
        })->sortByDesc(fn ($score) => abs($score - 0.5))->take(15);
        if ($scores->isEmpty()) {
            return null;
        }
        $logSpam = $scores->sum(fn ($score) => log(max($score, 1e-6)));
        $logHam = $scores->sum(fn ($score) => log(max(1 - $score, 1e-6)));

        return 1 / (1 + exp($logHam - $logSpam));
    }

    public static function isSpam(Mailbox $mailbox, MailMessage $message): bool
    {
        return (self::probability($mailbox, $message) ?? 0) >= self::THRESHOLD;
    }

    /** Learn from a message: spam, or good mail. Telling it again the other way unlearns the first. */
    public static function learn(MailMessage $message, bool $spam): void
    {
        $auth = $message->auth ?? [];
        $was = $auth['trained'] ?? null;
        $now = $spam ? 'spam' : 'ham';
        if ($was === $now) {
            return;
        }
        $tokens = self::tokens($message);
        $table = DB::table('mail_spam_tokens')->where('mailbox_id', $message->mailbox_id);
        $settings = MailSetting::firstOrCreate(['mailbox_id' => $message->mailbox_id]);
        if ($was) {
            (clone $table)->whereIn('token', $tokens)->where($was, '>', 0)->decrement($was);
            $settings->decrement($was.'_trained');
        }
        DB::table('mail_spam_tokens')->upsert(
            array_map(fn ($token) => ['mailbox_id' => $message->mailbox_id, 'token' => $token, 'spam' => (int) $spam, 'ham' => (int) ! $spam], $tokens),
            ['mailbox_id', 'token'],
            [$now => DB::raw("mail_spam_tokens.{$now} + 1")],
        );
        $settings->increment($now.'_trained');
        $message->forceFill(['auth' => [...$auth, 'trained' => $now]])->saveQuietly();
    }
}
