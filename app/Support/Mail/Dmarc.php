<?php

namespace App\Support\Mail;

/**
 * DMARC (RFC 7489): the From domain's published policy, and whether SPF or
 * DKIM passed for a domain aligned with it (the same organizational domain,
 * or exactly the same with strict alignment).
 */
class Dmarc
{
    public function __construct(private Dns $dns) {}

    /**
     * @param  array<int, string>  $dkimDomains
     * @return array{result: string, policy: string|null}
     */
    public function evaluate(string $fromDomain, ?string $spfDomain, bool $spfPass, array $dkimDomains): array
    {
        $fromDomain = strtolower($fromDomain);
        $organization = self::organizationalDomain($fromDomain);
        $record = $this->record($fromDomain);
        $inherited = false;
        if (! $record && $organization !== $fromDomain) {
            $record = $this->record($organization);
            $inherited = true;
        }
        if (! $record) {
            return ['result' => 'none', 'policy' => null];
        }
        $policy = strtolower($inherited && isset($record['sp']) ? $record['sp'] : ($record['p'] ?? 'none'));
        $aligned = fn (?string $domain, string $mode) => $domain !== null
            && ($mode === 's' ? strtolower($domain) === $fromDomain : self::organizationalDomain(strtolower($domain)) === $organization);

        $pass = ($spfPass && $aligned($spfDomain, strtolower($record['aspf'] ?? 'r')))
            || collect($dkimDomains)->contains(fn ($domain) => $aligned($domain, strtolower($record['adkim'] ?? 'r')));

        return ['result' => $pass ? 'pass' : 'fail', 'policy' => in_array($policy, ['none', 'quarantine', 'reject'], true) ? $policy : 'none'];
    }

    /**
     * The registrable domain: the last two labels, or three under the common second-level suffixes
     * (co.uk, com.au…). Without the full Public Suffix List this errs on the strict side.
     */
    public static function organizationalDomain(string $domain): string
    {
        $labels = explode('.', trim(strtolower($domain), '.'));
        $count = count($labels);
        if ($count <= 2) {
            return implode('.', $labels);
        }
        $take = strlen($labels[$count - 1]) === 2 && in_array($labels[$count - 2], ['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ne', 'or'], true) ? 3 : 2;

        return implode('.', array_slice($labels, -$take));
    }

    /** @return array<string, string>|null */
    private function record(string $domain): ?array
    {
        foreach ($this->dns->getTXTRecords('_dmarc.'.$domain) as $text) {
            if (preg_match('/^\s*v\s*=\s*DMARC1\s*(;|$)/i', $text)) {
                $tags = [];
                foreach (explode(';', $text) as $pair) {
                    if (str_contains($pair, '=')) {
                        [$name, $value] = explode('=', $pair, 2);
                        $tags[strtolower(trim($name))] = trim($value);
                    }
                }

                return $tags;
            }
        }

        return null;
    }
}
