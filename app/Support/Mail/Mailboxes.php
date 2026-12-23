<?php

namespace App\Support\Mail;

use App\Models\Group;
use App\Models\MailAlias;
use App\Models\Mailbox;
use App\Models\MailDomain;
use App\Models\Organization;
use App\Models\User;
use App\Support\Edition;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

/**
 * Addresses and mailboxes, per organization: every organization has its own
 * mail domain (with several organizations: slug.example.com by default), and every member
 * a mailbox on it. Mail only ever lands in mailboxes on domains this MegaWerk hosts.
 */
class Mailboxes
{
    /** Names that can't be a team's address with several organizations: they're the platform's own. */
    public const RESERVED_TEAMS = ['abuse', 'account', 'accounts', 'admin', 'administrator', 'api', 'app', 'assets', 'autoconfig', 'autodiscover', 'billing', 'blog', 'cdn', 'docs', 'ftp', 'help', 'imap', 'mail', 'megawerk', 'meet', 'meet-media', 'mx', 'ns0', 'ns1', 'platform', 'pop', 'postmaster', 'root', 'sales', 'security', 'smtp', 'sso', 'static', 'status', 'support', 'webmail', 'webmaster', 'www'];

    /** Addresses mail servers and MegaWerk itself use on every domain. */
    public const RESERVED_LOCALS = ['abuse', 'hostmaster', 'mailer-daemon', 'no-reply', 'noreply', 'postmaster'];

    /** A team's address as it's typed: a-z, 0-9 and hyphens, not at either end, and no punycode (xn--) lookalikes. */
    public const TEAM_PATTERN = '/^(?!xn--)[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/';

    /** The part of an address before the @. */
    public const LOCAL_PATTERN = '/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/';

    /** The address a team name suggests: "Acme B.V." becomes acme-bv. */
    public static function teamSlug(string $name): string
    {
        return trim(Str::limit(Str::slug($name), 40, ''), '-') ?: 'team';
    }

    /** The domain a team's addresses get with several organizations on one install. */
    public static function teamDomain(string $slug): string
    {
        return strtolower($slug).'.'.config('megawerk.mail.cloud_domain');
    }

    public static function teamAvailable(string $slug): bool
    {
        return ! in_array($slug, self::RESERVED_TEAMS, true) && ! MailDomain::where('domain', self::teamDomain($slug))->exists();
    }

    /** The team address itself when it's free, otherwise the first free one with a number after it. */
    public static function freeTeam(string $slug): string
    {
        $free = $slug;
        for ($n = 2; ! self::teamAvailable($free); $n++) {
            $free = Str::limit($slug, 36, '')."-{$n}";
        }

        return $free;
    }

    /** The part before the @ that someone's sign-in address or name suggests. */
    public static function localPart(User $user): string
    {
        return Str::of(Str::before($user->email, '@'))->lower()->ascii()->replaceMatches('/[^a-z0-9._-]+/', '')->trim('.')->value()
            ?: Str::slug($user->name, '.') ?: 'user';
    }

    /**
     * The organization's default mail domain, created the first time it's needed. With several organizations it's
     * {team}.example.com: the team address chosen at sign-up, or one made from the organization's name.
     */
    public static function defaultDomain(Organization $organization, ?string $team = null): MailDomain
    {
        $existing = $organization->mailDomains()->where('is_default', true)->first();
        if ($existing) {
            return $existing;
        }

        if (Edition::isCloud()) {
            $domain = self::teamDomain(self::freeTeam($team ?? self::teamSlug($organization->name ?: 'team')));
        } else {
            $base = strtolower(config('megawerk.mail.domain') ?: (parse_url((string) config('app.url'), PHP_URL_HOST) ?: 'localhost'));
            $domain = $base;
            for ($n = 2; MailDomain::where('domain', $domain)->exists(); $n++) {
                $domain = Str::before($base, '.')."-{$n}".(str_contains($base, '.') ? '.'.Str::after($base, '.') : '');
            }
        }

        // The platform's own subdomains (and a self-hosted install's configured domain) need no DNS checks.
        $created = $organization->mailDomains()->create(['domain' => $domain, 'is_default' => true, 'verified_at' => now()]);

        // Everyone in the organization can receive mail from the start.
        foreach ($organization->members as $member) {
            self::in($organization, $member, $created);
        }

        return $created;
    }

    /** Someone's mailbox in their current organization, created with an address the first time. */
    public static function for(User $user): ?Mailbox
    {
        $organization = $user->currentOrganization;

        return $organization ? self::in($organization, $user) : null;
    }

    /** Someone's mailbox in an organization, created the first time with an address on its default domain ($local@, when given). */
    public static function in(Organization $organization, User $user, ?MailDomain $default = null, ?string $local = null): Mailbox
    {
        $mailbox = Mailbox::where('organization_id', $organization->id)->where('user_id', $user->id)->first();
        if ($mailbox) {
            return $mailbox;
        }

        $domain = ($default ?? self::defaultDomain($organization))->domain;
        // Making the default domain may have created this mailbox already.
        $mailbox = Mailbox::where('organization_id', $organization->id)->where('user_id', $user->id)->first();
        if ($mailbox) {
            return $mailbox;
        }
        $local ??= self::localPart($user);
        $address = "{$local}@{$domain}";
        for ($n = 2; self::taken($address); $n++) {
            $address = "{$local}{$n}@{$domain}";
        }

        return Mailbox::create(['organization_id' => $organization->id, 'user_id' => $user->id, 'address' => $address]);
    }

    /** Whether mail for this address is ours to deliver (its domain is hosted here, verified). */
    /**
     * The mailboxes these addresses reach, by their own address or an alias, keyed by the address as given.
     *
     * @param  iterable<int, string>  $addresses
     * @return Collection<string, Mailbox>
     */
    public static function byAddress(iterable $addresses): Collection
    {
        $wanted = collect($addresses)->map(fn ($address) => strtolower(trim((string) $address, '<> ')))->filter()->unique()->values();
        if ($wanted->isEmpty()) {
            return new Collection;
        }
        $own = Mailbox::whereIn('address', $wanted)->get()->keyBy('address');
        $aliased = MailAlias::whereIn('address', $wanted)->with('mailbox')->get()->mapWithKeys(fn (MailAlias $alias) => [$alias->address => $alias->mailbox]);

        return $wanted->mapWithKeys(fn ($address) => [$address => $own[$address] ?? $aliased[$address] ?? null])->filter();
    }

    /** Whether an address belongs to someone in the same organization as this mailbox. */
    public static function isColleague(Mailbox $mailbox, string $address): bool
    {
        return self::byAddress([$address])->contains(fn (Mailbox $other) => $other->organization_id === $mailbox->organization_id);
    }

    public static function taken(string $address): bool
    {
        return Mailbox::where('address', $address)->exists() || MailAlias::where('address', $address)->exists() || Group::where('address', $address)->exists();
    }

    public static function hostsDomainOf(string $address): bool
    {
        return MailDomain::where('domain', strtolower(Str::after($address, '@')))->whereNotNull('verified_at')->exists();
    }
}
