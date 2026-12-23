<?php

namespace App\Support\Mail;

use Illuminate\Support\Str;
use ZBateson\MailMimeParser\IMessage;

/**
 * SPF, DKIM and DMARC results, as our own mail server recorded them in an
 * Authentication-Results header (RFC 8601). Only headers carrying our
 * server's authserv-id count: anyone can write such a header into a message.
 */
class Authentication
{
    /** @return array{spf?: string, dkim?: string, dkim_domain?: string, dmarc?: string, mailfrom?: string}|null */
    public static function results(IMessage $message): ?array
    {
        $trusted = strtolower((string) config('megawerk.mail.authserv_id'));
        if ($trusted === '') {
            return null;
        }
        foreach ($message->getAllHeadersByName('Authentication-Results') as $header) {
            $parts = array_map('trim', explode(';', preg_replace('/\([^)]*\)/', '', $header->getRawValue())));
            $authserv = strtolower(strtok(array_shift($parts) ?? '', " \t"));
            if ($authserv !== $trusted) {
                continue;
            }

            return self::parse($parts);
        }

        return null;
    }

    /**
     * Whether the checks show a message comes from the domain in its From: a passing DMARC, or a passing SPF or DKIM
     * for that domain. Without any results (a mail server that passes none on) there's nothing to doubt it by.
     *
     * @param  array<string, mixed>  $auth
     */
    public static function verifiesSender(array $auth, string $from): bool
    {
        if (! array_intersect_key($auth, array_flip(['spf', 'dkim', 'dmarc']))) {
            return true;
        }
        $domain = Str::lower(Str::afterLast($from, '@'));
        $aligned = function (?string $checked) use ($domain) {
            $checked = Str::lower(Str::afterLast((string) $checked, '@'));

            return $checked !== '' && ($checked === $domain || str_ends_with($checked, ".{$domain}") || str_ends_with($domain, ".{$checked}"));
        };

        return ($auth['dmarc'] ?? null) === 'pass'
            || (($auth['spf'] ?? null) === 'pass' && $aligned($auth['mailfrom'] ?? null))
            || (($auth['dkim'] ?? null) === 'pass' && $aligned($auth['dkim_domain'] ?? null));
    }

    /** @param array<int, string> $parts "spf=pass smtp.mailfrom=…", "dkim=pass header.d=…", "dmarc=fail header.from=…" */
    private static function parse(array $parts): array
    {
        $results = [];
        foreach ($parts as $part) {
            if (! preg_match('/^(spf|dkim|dmarc)\s*=\s*(\w+)(.*)$/i', $part, $match)) {
                continue;
            }
            [$method, $result, $properties] = [strtolower($match[1]), strtolower($match[2]), $match[3]];
            preg_match_all('/([\w.]+)\s*=\s*("[^"]*"|\S+)/', $properties, $pairs, PREG_SET_ORDER);
            $props = collect($pairs)->mapWithKeys(fn ($pair) => [strtolower($pair[1]) => strtolower(trim($pair[2], '"'))]);

            if ($method === 'dkim') {
                // Several signatures: one that passes is enough.
                if (($results['dkim'] ?? null) !== 'pass') {
                    $results['dkim'] = $result;
                    $results['dkim_domain'] = $props['header.d'] ?? $props['header.i'] ?? null;
                }
            } else {
                $results[$method] = $result;
                if ($method === 'spf') {
                    $results['mailfrom'] = $props['smtp.mailfrom'] ?? null;
                }
            }
        }

        return array_filter($results, fn ($value) => $value !== null);
    }
}
