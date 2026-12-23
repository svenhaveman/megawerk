<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\TransactionalEmail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use RuntimeException;
use Tests\TestCase;

/** The platform console's outgoing mail: Scaleway TEM's domains and emails against its plan, cached, and without Scaleway. */
class PlatformMailUsageTest extends TestCase
{
    use RefreshDatabase;

    private const API = 'https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/';

    private User $operator;

    private Organization $acme;

    private bool $down = false;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'megawerk.edition' => 'cloud',
            'megawerk.platform_admins' => ['ops@megawerk.eu'],
            'mail.from.address' => 'no-reply@notify.megawerk.eu',
            'megawerk.mail.tem.token' => 'scw-secret',
            'megawerk.mail.tem.project_id' => 'project-1',
            'megawerk.mail.tem.region' => 'fr-par',
            'megawerk.mail.tem.domain_limit' => 5,
            'megawerk.mail.tem.free_emails' => 300,
            'megawerk.mail.tem.price_per_thousand' => 25,
        ]);
        $this->operator = User::factory()->create(['email' => 'ops@megawerk.eu']);
        $this->acme = Organization::factory()->create(['name' => 'Acme']);
        $this->acme->mailDomains()->create(['domain' => 'acme.example', 'verified_at' => now(), 'verification_token' => 'x', 'tem_domain_id' => 'dom-2', 'tem_status' => 'checked']);
    }

    /** Scaleway's TEM API: 4 of 5 domains (one revoked, not counted), 1,300 emails this month. */
    private function fakeScaleway(array $offer = ['offer_name' => 'essential', 'max_domains' => 5, 'included_monthly_emails' => 300]): void
    {
        Http::fake(function (Request $request) use ($offer) {
            if ($this->down) {
                throw new RuntimeException('Scaleway is down');
            }

            return match (true) {
                str_starts_with($request->url(), self::API.'project-consumption') => Http::response(['project_id' => 'project-1', 'domains_count' => 4, 'monthly_emails_count' => 1300]),
                str_starts_with($request->url(), self::API.'offer-subscriptions') => Http::response(['total_count' => $offer ? 1 : 0, 'offer_subscriptions' => $offer ? [$offer] : []]),
                str_starts_with($request->url(), self::API.'domains') => Http::response(['total_count' => 5, 'domains' => [
                    ['id' => 'dom-1', 'name' => 'notify.megawerk.eu', 'status' => 'checked'],
                    ['id' => 'dom-2', 'name' => 'acme.example', 'status' => 'checked'],
                    ['id' => 'dom-3', 'name' => 'globex.example', 'status' => 'pending'],
                    ['id' => 'dom-4', 'name' => 'Added-By-Hand.example', 'status' => 'invalid'],
                    ['id' => 'dom-5', 'name' => 'old.example', 'status' => 'revoked'],
                ]]),
            };
        });
    }

    public function test_it_shows_scaleways_domains_and_emails_against_the_plan_and_caches_them(): void
    {
        $this->fakeScaleway();

        $this->actingAs($this->operator)->get('/platform')->assertInertia(fn (Assert $page) => $page
            ->where('mail.source', 'scaleway')
            ->where('mail.unreachable', false)
            ->where('mail.plan.name', 'Essential')
            ->where('mail.plan.domain_limit', 5)
            ->where('mail.domains_used', 4)
            ->has('mail.domains', 4)
            ->where('mail.domains.0', ['name' => 'notify.megawerk.eu', 'status' => 'checked', 'platform' => true, 'organization' => null])
            ->where('mail.domains.1.organization', ['id' => $this->acme->id, 'name' => 'Acme'])
            ->where('mail.domains.3', ['name' => 'added-by-hand.example', 'status' => 'invalid', 'platform' => false, 'organization' => null])
            // 1,000 beyond the 300 free, at €0.25 per 1,000.
            ->where('mail.emails', ['sent' => 1300, 'beyond_free' => 1000, 'cost' => 25]));
        Http::assertSentCount(3);
        Http::assertSent(fn (Request $request) => $request->hasHeader('X-Auth-Token', 'scw-secret') && $request['project_id'] === 'project-1');

        // From the cache for a few minutes.
        $this->actingAs($this->operator)->get('/platform')->assertOk();
        Http::assertSentCount(3);
    }

    public function test_the_limits_come_from_config_when_scaleway_names_no_plan_and_waiting_teams_are_listed(): void
    {
        config(['megawerk.mail.tem.plan' => 'Scale', 'megawerk.mail.tem.domain_limit' => 4]);
        $this->fakeScaleway(offer: []);
        $globex = Organization::factory()->create(['name' => 'Globex']);
        $globex->mailDomains()->create(['domain' => 'globex.example', 'verified_at' => now(), 'verification_token' => 'y', 'tem_error' => TransactionalEmail::LIMIT_REACHED]);

        $this->actingAs($this->operator)->get('/platform')->assertInertia(fn (Assert $page) => $page
            ->where('mail.plan.name', 'Scale')
            ->where('mail.plan.domain_limit', 4)
            ->where('mail.plan.free_emails', 300)
            ->where('mail.waiting', [['domain' => 'globex.example', 'organization' => ['id' => $globex->id, 'name' => 'Globex']]]));
    }

    public function test_when_scaleway_is_down_it_shows_its_last_answer_or_megawerks_own_records(): void
    {
        $this->fakeScaleway();
        $this->down = true;
        $ada = User::factory()->create();
        $this->acme->addMember($ada, OrganizationRole::Owner);
        Mailboxes::defaultDomain($this->acme, 'acme');
        $mailbox = Mailboxes::in($this->acme, $ada);
        $mailbox->messages()->create(['thread_id' => (string) Str::ulid(), 'message_id' => 'm1', 'from_email' => 'ada@acme.example', 'to' => [], 'cc' => [], 'bcc' => [], 'labels' => ['SENT']]);
        $mailbox->messages()->create(['thread_id' => (string) Str::ulid(), 'message_id' => 'm2', 'from_email' => 'x@example.com', 'to' => [], 'cc' => [], 'bcc' => [], 'labels' => ['INBOX']]);

        // No answer yet: MegaWerk's own records.
        $this->actingAs($this->operator)->get('/platform')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('mail.source', 'app')
            ->where('mail.unreachable', true)
            ->where('mail.emails.sent', 1)
            ->where('mail.domains_used', 2)
            ->where('mail.domains.0.name', 'notify.megawerk.eu')
            ->where('mail.domains.1', ['name' => 'acme.example', 'status' => 'checked', 'platform' => false, 'organization' => ['id' => $this->acme->id, 'name' => 'Acme']]));

        // Once Scaleway has answered, its last answer stands in while it's down.
        $this->down = false;
        Cache::forget('platform.tem');
        $this->actingAs($this->operator)->get('/platform');
        $this->down = true;
        Cache::forget('platform.tem');
        $this->actingAs($this->operator)->get('/platform')->assertInertia(fn (Assert $page) => $page
            ->where('mail.source', 'scaleway')
            ->where('mail.unreachable', true)
            ->where('mail.emails.sent', 1300)
            ->where('mail.domains_used', 4));
    }

    public function test_without_scaleway_configured_there_is_nothing_to_show(): void
    {
        config(['megawerk.mail.tem.token' => null]);
        Http::fake();

        $this->actingAs($this->operator)->get('/platform')->assertInertia(fn (Assert $page) => $page
            ->where('mail', null));
        Http::assertNothingSent();
    }
}
