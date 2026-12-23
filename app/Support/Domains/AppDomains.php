<?php

namespace App\Support\Domains;

use App\Models\Organization;
use App\Models\OrganizationDomain;
use App\Support\Mail\Dns;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

/** Organizations' own web addresses: adding one, the DNS records, checking them, and serving it. */
class AppDomains
{
    public function __construct(private Dns $dns, private Hosting $hosting) {}

    public function add(Organization $organization, string $host): OrganizationDomain
    {
        $host = Str::lower(trim($host, ". \t/"));
        $host = preg_replace('#^https?://#', '', $host);
        $platform = Str::lower((string) parse_url((string) config('app.url'), PHP_URL_HOST));
        $error = match (true) {
            ! preg_match('/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$/', $host) => 'Enter a subdomain like workspace.example.com.',
            $host === $platform || str_ends_with($host, '.'.$platform) || $host === $this->hosting->target() => 'That’s MegaWerk’s own address.',
            OrganizationDomain::where('host', $host)->exists() => 'That address is already in use.',
            $organization->domains()->count() >= 5 => 'An organization can have up to five web addresses.',
            default => null,
        };
        if ($error) {
            throw ValidationException::withMessages(['host' => $error]);
        }

        return $organization->domains()->create(['host' => $host, 'verification_token' => Str::random(32)]);
    }

    /** @return array<int, array{type: string, host: string, value: string, purpose: string}> */
    public function records(OrganizationDomain $domain): array
    {
        return [
            ['type' => 'TXT', 'host' => "_megawerk.{$domain->host}", 'value' => "megawerk-verification={$domain->verification_token}", 'purpose' => 'Proves the domain is yours'],
            ['type' => 'CNAME', 'host' => $domain->host, 'value' => $this->hosting->target(), 'purpose' => 'Sends the address to MegaWerk'],
        ];
    }

    /** Look at DNS again; once it's verified, have the hosting serve it (and issue its certificate). */
    public function check(OrganizationDomain $domain): OrganizationDomain
    {
        $verified = in_array("megawerk-verification={$domain->verification_token}", array_map('trim', $this->dns->getTXTRecords("_megawerk.{$domain->host}")), true);
        $routed = rtrim(Str::lower((string) $this->dns->getCNAME($domain->host)), '.') === Str::lower($this->hosting->target());
        $domain->fill(['verified_at' => $verified ? ($domain->verified_at ?? now()) : null, 'routed' => $routed, 'checked_at' => now()]);
        try {
            if ($verified && ! $domain->hosting_id && $this->hosting->automatic()) {
                $attached = $this->hosting->attach($domain->host);
                $domain->fill(['hosting_id' => $attached['id'] ?? null, 'hosting_status' => $attached['status'] ?? null]);
            } elseif ($domain->hosting_id) {
                $domain->hosting_status = $this->hosting->status($domain->hosting_id) ?? $domain->hosting_status;
            }
        } catch (Throwable $failure) {
            report($failure);
            $domain->hosting_status = 'error';
        }
        $domain->save();
        Cache::forget($this->cacheKey($domain->host));

        return $domain;
    }

    public function remove(OrganizationDomain $domain): void
    {
        if ($domain->hosting_id) {
            $this->hosting->detach($domain->hosting_id);
        }
        $domain->delete();
        Cache::forget($this->cacheKey($domain->host));
    }

    /** The organization whose verified web address this host is, if any. */
    public function organizationFor(string $host): ?Organization
    {
        $id = Cache::remember($this->cacheKey($host), 300, fn () => OrganizationDomain::where('host', Str::lower($host))->whereNotNull('verified_at')->value('organization_id') ?? 0);

        return $id ? Organization::find($id) : null;
    }

    public function hosting(): Hosting
    {
        return $this->hosting;
    }

    private function cacheKey(string $host): string
    {
        return 'megawerk.domains.host.'.sha1(Str::lower($host));
    }
}
