<?php

namespace App\Support\Mail;

use SPFLib\Check\Environment;
use SPFLib\Checker;
use Throwable;

/**
 * Checks incoming mail ourselves when the mail server only hands it over:
 * SPF for the connecting address, DKIM signatures, and the From domain's
 * DMARC policy. Results look like an Authentication-Results header's.
 */
class Verifier
{
    public function __construct(private Dns $dns) {}

    /** @return array{spf: string, mailfrom: string|null, dkim: string, dkim_domain?: string, dmarc: string, dmarc_policy?: string} */
    public function check(string $raw, string $fromDomain, string $ip, string $helo, string $sender): array
    {
        $mailfrom = $sender !== '' ? strtolower(substr((string) strrchr($sender, '@'), 1)) : strtolower($helo);
        try {
            $spf = (new Checker($this->dns))->check(new Environment($ip, $helo, $sender))->getCode();
        } catch (Throwable) {
            $spf = 'temperror';
        }
        $dkim = (new Dkim($this->dns))->verify($raw);
        $dmarc = (new Dmarc($this->dns))->evaluate($fromDomain, $mailfrom ?: null, $spf === 'pass', $dkim['domains']);

        return array_filter([
            'spf' => $spf,
            'mailfrom' => $mailfrom ?: null,
            'dkim' => $dkim['result'],
            'dkim_domain' => $dkim['domains'][0] ?? null,
            'dmarc' => $dmarc['result'],
            'dmarc_policy' => $dmarc['policy'],
        ], fn ($value) => $value !== null);
    }
}
