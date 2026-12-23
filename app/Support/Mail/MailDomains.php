<?php

namespace App\Support\Mail;

use App\Models\MailAlias;
use App\Models\Mailbox;
use App\Models\MailDomain;
use App\Models\Organization;
use App\Support\Edition;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * An organization's own mail domains, as in Workspace's admin console:
 * add one, publish the records it lists, check them, then make it the
 * primary domain (everyone's address moves there; old ones keep working).
 */
class MailDomains
{
    public function __construct(private Dns $dns, private TransactionalEmail $tem) {}

    public function add(Organization $organization, string $domain): MailDomain
    {
        $domain = strtolower(trim($domain, ". \t"));
        $platform = strtolower((string) config('megawerk.mail.cloud_domain'));
        $errors = match (true) {
            ! preg_match('/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/', $domain) => 'Enter a domain like example.com.',
            Edition::isCloud() && ($domain === $platform || str_ends_with($domain, '.'.$platform)) => 'That’s MegaWerk’s own domain.',
            MailDomain::where('domain', $domain)->exists() => 'That domain is already in use.',
            default => null,
        };
        if ($errors) {
            throw ValidationException::withMessages(['domain' => $errors]);
        }

        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $private);

        return $organization->mailDomains()->create([
            'domain' => $domain,
            'is_default' => false,
            'verification_token' => Str::random(32),
            'dkim_selector' => 'megawerk'.now()->format('Ym'),
            'dkim_public_key' => preg_replace('/-----[^-]+-----|\s+/', '', openssl_pkey_get_details($key)['key']),
            'dkim_private_key' => $private,
        ]);
    }

    /**
     * The DNS records to publish.
     *
     * @return array<int, array{key: string, type: string, host: string, value: string, purpose: string, required: bool}>
     */
    public function records(MailDomain $domain): array
    {
        $mx = (string) config('megawerk.mail.mx_host');
        $spf = trim((string) config('megawerk.mail.spf'));

        return array_values(array_filter([
            $domain->verification_token ? ['key' => 'verification', 'type' => 'TXT', 'host' => $domain->domain, 'value' => 'megawerk-verification='.$domain->verification_token, 'purpose' => 'Proves the domain is yours', 'required' => true] : null,
            $mx !== '' ? ['key' => 'mx', 'type' => 'MX', 'host' => $domain->domain, 'value' => "10 {$mx}", 'purpose' => 'Delivers mail for the domain to MegaWerk', 'required' => true] : null,
            // The mail service checks it before it sends anything from the domain.
            ['key' => 'spf', 'type' => 'TXT', 'host' => $domain->domain, 'value' => 'v=spf1 '.($spf !== '' ? $spf.' ' : '').'~all', 'purpose' => 'Says which servers may send as the domain', 'required' => TransactionalEmail::enabled()],
            $domain->dkim_public_key ? ['key' => 'dkim', 'type' => 'TXT', 'host' => "{$domain->dkim_selector}._domainkey.{$domain->domain}", 'value' => "v=DKIM1; k=rsa; p={$domain->dkim_public_key}", 'purpose' => 'Lets receivers check MegaWerk’s signature on your mail', 'required' => false] : null,
            // Known once the domain is verified and added to the mail service (Scaleway Transactional Email).
            $domain->tem_dkim && TransactionalEmail::enabled() ? ['key' => 'sending', 'type' => 'TXT', 'host' => TransactionalEmail::dkimHost($domain), 'value' => $domain->tem_dkim, 'purpose' => 'Lets MegaWerk’s mail service send as the domain', 'required' => true] : null,
            ['key' => 'dmarc', 'type' => 'TXT', 'host' => "_dmarc.{$domain->domain}", 'value' => 'v=DMARC1; p=quarantine; adkim=r; aspf=r', 'purpose' => 'Tells receivers to distrust mail that fails those checks', 'required' => false],
        ]));
    }

    /**
     * Look the records up, mark the domain verified once the ownership record is there, and remember what was found.
     * A verified domain is added to the mail service, which is asked to check it once its records are there.
     */
    public function check(MailDomain $domain): MailDomain
    {
        $found = $this->lookUp($domain);
        $domain->fill(['dns' => $found, 'dns_checked_at' => now()]);
        if (! $domain->verified_at && ($found['verification'] ?? false)) {
            $domain->verified_at = now();
        }
        $domain->save();
        if ($domain->verified_at && TransactionalEmail::enabled()) {
            $this->setUpSending($domain);
        }

        return $domain;
    }

    /**
     * Only verified domains are added to the mail service: its plan has room for a few, and anyone could add any
     * domain. Its DKIM record is known once added; mail from the domain goes out once the service checked it.
     */
    private function setUpSending(MailDomain $domain): void
    {
        if (! $domain->tem_domain_id) {
            $this->tem->register($domain);
            if (! $domain->tem_domain_id) {
                return;
            }
            // Its record may be there already (added by hand before).
            $domain->update(['dns' => [...($domain->dns ?? []), 'sending' => $this->lookUp($domain)['sending'] ?? false]]);
        }
        if ($domain->tem_status !== 'checked' && ($domain->dns['spf'] ?? false) && ($domain->dns['sending'] ?? false)) {
            $this->tem->check($domain);
        }
    }

    /** @return array<string, bool> whether each record is published */
    private function lookUp(MailDomain $domain): array
    {
        $txt = fn (string $name) => rescue(fn () => $this->dns->getTXTRecords($name), [], false);
        $dkimKey = fn (string $value) => preg_match('/(?:^|;)p=([^;]+)/', preg_replace('/\s+/', '', $value), $match) ? $match[1] : null;
        $found = [];
        foreach ($this->records($domain) as $record) {
            $found[$record['key']] = match ($record['key']) {
                'verification' => in_array($record['value'], array_map('trim', $txt($domain->domain)), true),
                'mx' => collect(rescue(fn () => $this->dns->getMXRecords($domain->domain), [], false))
                    ->contains(fn ($host) => strtolower(rtrim((string) $host, '.')) === strtolower((string) config('megawerk.mail.mx_host'))),
                'spf' => collect($txt($domain->domain))->contains(fn ($value) => str_starts_with(strtolower($value), 'v=spf1')
                    && (trim((string) config('megawerk.mail.spf')) === '' || str_contains(strtolower($value), strtolower(trim((string) config('megawerk.mail.spf')))))),
                'dkim' => collect($txt("{$domain->dkim_selector}._domainkey.{$domain->domain}"))
                    ->contains(fn ($value) => str_contains(preg_replace('/\s+/', '', $value), 'p='.$domain->dkim_public_key)),
                'dmarc' => collect($txt("_dmarc.{$domain->domain}"))->contains(fn ($value) => preg_match('/^\s*v\s*=\s*DMARC1/i', $value) === 1),
                'sending' => collect($txt($record['host']))->contains(fn ($value) => $dkimKey($value) !== null && $dkimKey($value) === $dkimKey($record['value'])),
            };
        }

        return $found;
    }

    /**
     * Everyone's address moves to this domain (same name before the @); the old address stays as an alias,
     * so mail to it still arrives.
     */
    public function makePrimary(MailDomain $domain): void
    {
        if (! $domain->verified_at) {
            throw ValidationException::withMessages(['domain' => 'Verify the domain first.']);
        }
        DB::transaction(function () use ($domain) {
            $domain->organization->mailDomains()->update(['is_default' => false]);
            $domain->update(['is_default' => true]);
            foreach (Mailbox::where('organization_id', $domain->organization_id)->lockForUpdate()->get() as $mailbox) {
                if (Str::after($mailbox->address, '@') === $domain->domain) {
                    continue;
                }
                $local = Str::before($mailbox->address, '@');
                $address = "{$local}@{$domain->domain}";
                // The new address may already be this mailbox's alias; anyone else's, and it gets a number.
                MailAlias::where('mailbox_id', $mailbox->id)->where('address', $address)->delete();
                for ($n = 2; Mailboxes::taken($address); $n++) {
                    $address = "{$local}{$n}@{$domain->domain}";
                }
                $mailbox->aliases()->create(['address' => $mailbox->address]);
                $mailbox->update(['address' => $address]);
            }
        });
    }

    /** Remove a domain that isn't the primary one; addresses on it stop working. */
    public function remove(MailDomain $domain): void
    {
        if ($domain->is_default) {
            throw ValidationException::withMessages(['domain' => 'Make another domain primary first.']);
        }
        MailAlias::whereIn('mailbox_id', Mailbox::where('organization_id', $domain->organization_id)->select('id'))
            ->where('address', 'like', '%@'.$domain->domain)->delete();
        $this->tem->remove($domain);
        $domain->delete();
    }
}
