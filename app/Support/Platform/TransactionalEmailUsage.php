<?php

namespace App\Support\Platform;

use App\Models\MailDomain;
use App\Models\MailMessage;
use App\Support\Mail\TransactionalEmail;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * How this install uses Scaleway Transactional Email (TEM), which sends all its outgoing mail: domains against the
 * plan's limit, and emails sent this month against the free ones. Scaleway's answers are cached for a few minutes;
 * when it can't be reached, the last answer it gave is shown (or MegaWerk's own records, before there is one).
 */
class TransactionalEmailUsage
{
    private const CACHE_KEY = 'platform.tem';

    private const LAST_KEY = 'platform.tem.last';

    private const MINUTES = 5;

    /** @return array<string, mixed> */
    public static function summary(): array
    {
        $tem = config('megawerk.mail.tem');
        $scaleway = TransactionalEmail::enabled() ? self::fromScaleway() : null;
        $answer = $scaleway['answer'] ?? null;
        $offer = $answer['offer'] ?? null;

        $domains = $answer ? self::scalewayDomains($answer['domains']) : self::appDomains();
        $limit = (int) ($offer['max_domains'] ?? 0) ?: (int) $tem['domain_limit'];
        $free = (int) ($offer['included_monthly_emails'] ?? 0) ?: (int) $tem['free_emails'];
        $sent = $answer ? (int) ($answer['consumption']['monthly_emails_count'] ?? 0) : self::appSentThisMonth();
        $beyond = max(0, $sent - $free);

        return [
            'enabled' => TransactionalEmail::enabled(),
            // Where the figures come from: Scaleway's API, or MegaWerk's own records.
            'source' => $answer ? 'scaleway' : 'app',
            'fetched_at' => $answer['fetched_at'] ?? null,
            'unreachable' => $scaleway !== null && $scaleway['unreachable'],
            'plan' => [
                'name' => isset($offer['offer_name']) && $offer['offer_name'] !== 'unknown_name' ? ucfirst((string) $offer['offer_name']) : $tem['plan'],
                'domain_limit' => $limit,
                'free_emails' => $free,
                'price_per_thousand' => (int) $tem['price_per_thousand'],
                'upgrade' => $tem['upgrade'],
            ],
            'domains' => $domains,
            'domains_used' => $answer ? (int) ($answer['consumption']['domains_count'] ?? count($domains)) : count($domains),
            // Teams whose verified domain couldn't be added because the plan has no room for more.
            'waiting' => MailDomain::with('organization:id,name')->where('tem_error', TransactionalEmail::LIMIT_REACHED)->orderBy('verified_at')->get()
                ->map(fn (MailDomain $domain) => ['domain' => $domain->domain, 'organization' => $domain->organization?->only('id', 'name')])->all(),
            'emails' => [
                'sent' => $sent,
                'beyond_free' => $beyond,
                // Pro rata: Scaleway bills per 1,000 beyond the free ones.
                'cost' => (int) round($beyond * (int) $tem['price_per_thousand'] / 1000),
            ],
        ];
    }

    /**
     * Scaleway's answer (cached for a few minutes), or its last one when it can't be reached now.
     *
     * @return array{answer: array<string, mixed>|null, unreachable: bool}
     */
    private static function fromScaleway(): array
    {
        $cached = Cache::get(self::CACHE_KEY);
        if ($cached !== null) {
            return $cached;
        }
        try {
            $answer = self::ask();
            Cache::forever(self::LAST_KEY, $answer);
            $result = ['answer' => $answer, 'unreachable' => false];
        } catch (Throwable $error) {
            report($error);
            $result = ['answer' => Cache::get(self::LAST_KEY), 'unreachable' => true];
        }
        Cache::put(self::CACHE_KEY, $result, now()->addMinutes(self::MINUTES));

        return $result;
    }

    /** @return array<string, mixed> */
    private static function ask(): array
    {
        $project = ['project_id' => config('megawerk.mail.tem.project_id')];
        $api = Http::baseUrl('https://api.scaleway.com/transactional-email/v1alpha1/regions/'.config('megawerk.mail.tem.region').'/')
            ->withHeaders(['X-Auth-Token' => (string) config('megawerk.mail.tem.token')])->acceptJson()->timeout(5);

        return [
            'consumption' => $api->get('project-consumption', $project)->throw()->json(),
            'offer' => $api->get('offer-subscriptions', $project)->throw()->collect('offer_subscriptions')->first(),
            'domains' => $api->get('domains', [...$project, 'page_size' => 100])->throw()->collect('domains')
                ->reject(fn (array $domain) => ($domain['status'] ?? null) === 'revoked')
                ->map(fn (array $domain) => ['name' => strtolower((string) $domain['name']), 'status' => (string) ($domain['status'] ?? 'unknown')])->values()->all(),
            'fetched_at' => now()->toIso8601String(),
        ];
    }

    /**
     * The domains in TEM, with the team each belongs to; the one system mail comes from is the platform's own.
     *
     * @param  list<array{name: string, status: string}>  $domains
     * @return list<array<string, mixed>>
     */
    private static function scalewayDomains(array $domains): array
    {
        $teams = MailDomain::with('organization:id,name')->whereIn('domain', array_column($domains, 'name'))->get()->keyBy('domain');

        return array_map(fn (array $domain) => [
            ...$domain,
            'platform' => $domain['name'] === self::systemDomain(),
            'organization' => $teams->get($domain['name'])?->organization?->only('id', 'name'),
        ], $domains);
    }

    /**
     * Without Scaleway's answer: the domains MegaWerk added to TEM itself, and the system mail's.
     *
     * @return list<array<string, mixed>>
     */
    private static function appDomains(): array
    {
        $teams = MailDomain::with('organization:id,name')->whereNotNull('tem_domain_id')->orderBy('domain')->get()->map(fn (MailDomain $domain) => [
            'name' => $domain->domain,
            'status' => $domain->tem_status ?? 'unknown',
            'platform' => false,
            'organization' => $domain->organization?->only('id', 'name'),
        ]);

        return TransactionalEmail::enabled() && self::systemDomain()
            ? [['name' => self::systemDomain(), 'status' => 'unknown', 'platform' => true, 'organization' => null], ...$teams->all()]
            : $teams->all();
    }

    /** The domain MegaWerk's own mail (invitations, password resets) comes from, e.g. notify.example.com. */
    private static function systemDomain(): ?string
    {
        $address = (string) config('mail.from.address');

        return str_contains($address, '@') ? strtolower(substr($address, strrpos($address, '@') + 1)) : null;
    }

    /** MegaWerk's own count: messages its people sent this month (mail between teams included, its system mail not). */
    private static function appSentThisMonth(): int
    {
        return MailMessage::where('created_at', '>=', now()->startOfMonth())->whereJsonContains('labels', MailMessage::SENT)->count();
    }
}
