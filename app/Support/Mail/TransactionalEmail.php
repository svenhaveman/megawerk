<?php

namespace App\Support\Mail;

use App\Models\MailDomain;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Scaleway Transactional Email (TEM), which sends MegaWerk's outgoing mail. It refuses mail from a domain that
 * isn't added to its project and checked (its SPF and its own DKIM record published), so organizations' own
 * domains are added once they're verified. None of this throws: what went wrong is kept on the domain, to show.
 */
class TransactionalEmail
{
    public const LIMIT_REACHED = 'MegaWerk can’t send from this domain yet: its mail service has room for no more domains. Receiving works. Check again later, or contact support.';

    public static function enabled(): bool
    {
        return filled(config('megawerk.mail.tem.token')) && filled(config('megawerk.mail.tem.project_id'));
    }

    /** Where TEM's DKIM record goes. */
    public static function dkimHost(MailDomain $domain): string
    {
        return config('megawerk.mail.tem.project_id')."._domainkey.{$domain->domain}";
    }

    /** Add the domain to TEM, or find it there if it was added by hand, and remember its id and DKIM key. */
    public function register(MailDomain $domain): void
    {
        try {
            $existing = $this->find($domain);
            if (! $existing) {
                $created = $this->api()->post('domains', [
                    'project_id' => config('megawerk.mail.tem.project_id'),
                    'domain_name' => $domain->domain,
                    'accept_tos' => true,
                    'autoconfig' => false,
                ]);
                if ($this->limitReached($created)) {
                    Log::warning('Scaleway TEM: domain limit reached, '.$domain->domain.' not added', ['response' => $created->json()]);
                    $domain->update(['tem_error' => self::LIMIT_REACHED]);

                    return;
                }
                // Already there (added by hand, or at the same moment): it's the one to use.
                $existing = $created->status() === 409 || preg_match('/already exist/i', (string) $created->json('message')) === 1
                    ? $this->find($domain) : null;
                $existing ??= $created->throw()->json();
            }
            $this->remember($domain, $existing);
        } catch (Throwable $error) {
            report($error);
            $domain->update(['tem_error' => 'MegaWerk couldn’t set up sending from this domain just now. Check again in a while.']);
        }
    }

    /** @return array<string, mixed>|null the domain in TEM, unless it was revoked there */
    private function find(MailDomain $domain): ?array
    {
        return $this->api()->get('domains', ['project_id' => config('megawerk.mail.tem.project_id'), 'name' => $domain->domain, 'page_size' => 100])
            ->throw()->collect('domains')
            ->first(fn (array $found) => strtolower((string) $found['name']) === $domain->domain && ($found['status'] ?? null) !== 'revoked');
    }

    /** Ask TEM to look at the records now, rather than at its own next check, and keep what it says. */
    public function check(MailDomain $domain): void
    {
        try {
            $response = $this->api()->withBody('{}')->post("domains/{$domain->tem_domain_id}/check");
            if ($response->status() === 404) {
                // Removed from TEM by hand: added again on the next check.
                $domain->update(['tem_domain_id' => null, 'tem_status' => null, 'tem_dkim' => null]);

                return;
            }
            $this->remember($domain, $response->throw()->json());
        } catch (Throwable $error) {
            report($error);
        }
    }

    /** Take the domain out of TEM, freeing its place for another. */
    public function remove(MailDomain $domain): void
    {
        if (! $domain->tem_domain_id) {
            return;
        }
        try {
            $response = $this->api()->withBody('{}')->post("domains/{$domain->tem_domain_id}/revoke");
            if ($response->status() !== 404) {
                $response->throw();
            }
        } catch (Throwable $error) {
            report($error);
        }
    }

    /** @param array<string, mixed> $found */
    private function remember(MailDomain $domain, array $found): void
    {
        $status = (string) ($found['status'] ?? '');
        $domain->update([
            'tem_domain_id' => (string) $found['id'],
            'tem_status' => $status ?: null,
            'tem_dkim' => $found['dkim_config'] ?? $domain->tem_dkim,
            'tem_error' => in_array($status, ['invalid', 'locked', 'revoked'], true)
                ? 'The mail service doesn’t accept this domain'.(filled($found['last_error'] ?? null) ? ': '.$found['last_error'] : '.')
                : null,
        ]);
    }

    /** Scaleway answers a full quota (TEM's plan allows a set number of domains) with a quotas_exceeded error. */
    private function limitReached(Response $response): bool
    {
        if (! $response->clientError()) {
            return false;
        }

        return $response->json('type') === 'quotas_exceeded' || preg_match('/quota|limit/i', (string) $response->json('message')) === 1;
    }

    private function api(): PendingRequest
    {
        $region = config('megawerk.mail.tem.region');

        return Http::baseUrl("https://api.scaleway.com/transactional-email/v1alpha1/regions/{$region}/")
            ->withHeaders(['X-Auth-Token' => (string) config('megawerk.mail.tem.token')])->acceptJson()->asJson()->timeout(10);
    }
}
