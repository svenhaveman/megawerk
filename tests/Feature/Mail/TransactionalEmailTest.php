<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Models\MailDomain;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Dns;
use App\Support\Mail\TransactionalEmail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Organizations' own mail domains in Scaleway Transactional Email, which only sends from domains added and checked there. */
class TransactionalEmailTest extends TestCase
{
    use RefreshDatabase;

    private const API = 'https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/';

    private const PROJECT = '11111111-2222-3333-4444-555555555555';

    private const TEM_DKIM = 'v=DKIM1; h=sha256; k=rsa; p=TEMKEYabc123';

    /** @var array<string, array<int, string>> */
    private array $txt = [];

    private User $ada;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'megawerk.edition' => 'cloud',
            'megawerk.mail.mx_host' => 'mx.megawerk.eu',
            'megawerk.mail.spf' => 'include:_spf.scw-tem.cloud',
            'megawerk.mail.tem' => ['token' => 'scw-secret', 'project_id' => self::PROJECT, 'region' => 'fr-par'],
        ]);
        Mail::fake();
        $txt = &$this->txt;
        $this->app->instance(Dns::class, new class($txt) extends Dns
        {
            public function __construct(private array &$txt) {}

            public function getTXTRecords(string $domain): array
            {
                return $this->txt[$domain] ?? [];
            }

            public function getMXRecords(string $domain): array
            {
                return [];
            }
        });
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@gmail.com']);
        Organization::factory()->create(['name' => 'Acme'])->addMember($this->ada, OrganizationRole::Owner);
    }

    /** @param array<string, mixed> $overrides */
    private function temDomain(array $overrides = []): array
    {
        return ['id' => 'tem-1', 'name' => 'acme.example', 'status' => 'unchecked', 'dkim_config' => self::TEM_DKIM, 'last_error' => null, ...$overrides];
    }

    private function addAndVerify(): MailDomain
    {
        $this->actingAs($this->ada)->post('/admin/mail-domains', ['domain' => 'acme.example'])->assertSessionHasNoErrors();
        $domain = MailDomain::where('domain', 'acme.example')->sole();
        $this->assertNull($domain->tem_domain_id, 'only domains proven to be theirs take a place in the mail service');
        $this->txt['acme.example'] = ['megawerk-verification='.$domain->verification_token, 'v=spf1 include:_spf.scw-tem.cloud ~all'];
        $this->post("/admin/mail-domains/{$domain->id}/check")->assertSessionHasNoErrors();

        return $domain->refresh();
    }

    public function test_a_verified_domain_is_added_and_checked_once_its_sending_record_is_published(): void
    {
        Http::fake([
            self::API.'domains?*' => Http::response(['domains' => [], 'total_count' => 0]),
            self::API.'domains' => Http::response($this->temDomain()),
            self::API.'domains/tem-1/check' => Http::response($this->temDomain(['status' => 'checked'])),
        ]);

        $domain = $this->addAndVerify();
        $this->assertSame(['tem-1', 'unchecked', self::TEM_DKIM], [$domain->tem_domain_id, $domain->tem_status, $domain->tem_dkim]);
        Http::assertSent(fn (Request $request) => $request->method() === 'POST' && $request->url() === self::API.'domains'
            && $request['domain_name'] === 'acme.example' && $request['project_id'] === self::PROJECT && $request->hasHeader('X-Auth-Token', 'scw-secret'));

        $this->get('/admin/mail-domains')->assertInertia(fn (Assert $page) => $page
            ->where('domains.1.records.4', ['key' => 'sending', 'type' => 'TXT', 'host' => self::PROJECT.'._domainkey.acme.example', 'value' => self::TEM_DKIM, 'purpose' => 'Lets MegaWerk’s mail service send as the domain', 'required' => true])
            ->where('domains.1.sending', ['ready' => false, 'error' => null]));
        Http::assertNotSent(fn (Request $request) => str_ends_with($request->url(), '/check'));

        // DNS providers show the key split into strings and spaced out; it's the same key.
        $this->txt[self::PROJECT.'._domainkey.acme.example'] = ['v=DKIM1; h=sha256; k=rsa; p=TEMKEY abc123'];
        $this->post("/admin/mail-domains/{$domain->id}/check");
        $this->assertTrue($domain->refresh()->dns['sending']);
        $this->assertSame('checked', $domain->tem_status);
        $this->get('/admin/mail-domains')->assertInertia(fn (Assert $page) => $page->where('domains.1.sending', ['ready' => true, 'error' => null]));
    }

    public function test_a_domain_already_added_to_tem_by_hand_is_taken_over(): void
    {
        $this->txt[self::PROJECT.'._domainkey.acme.example'] = [self::TEM_DKIM];
        Http::fake([
            self::API.'domains?*' => Http::response(['domains' => [$this->temDomain(['id' => 'tem-old', 'status' => 'revoked']), $this->temDomain(['id' => 'tem-manual'])]]),
            self::API.'domains/tem-manual/check' => Http::response($this->temDomain(['id' => 'tem-manual', 'status' => 'checked'])),
        ]);

        $domain = $this->addAndVerify();

        $this->assertSame(['tem-manual', 'checked'], [$domain->tem_domain_id, $domain->tem_status]);
        Http::assertNotSent(fn (Request $request) => $request->method() === 'POST' && $request->url() === self::API.'domains');
    }

    public function test_already_exists_when_adding_means_the_existing_domain_is_used(): void
    {
        Http::fake([
            self::API.'domains?*' => Http::sequence()->push(['domains' => []])->push(['domains' => [$this->temDomain(['id' => 'tem-race', 'status' => 'checked'])]]),
            self::API.'domains' => Http::response(['type' => 'conflict', 'message' => 'resource already exists'], 409),
        ]);

        $domain = $this->addAndVerify();

        $this->assertSame(['tem-race', 'checked', null], [$domain->tem_domain_id, $domain->tem_status, $domain->tem_error]);
    }

    public function test_a_full_tem_plan_is_explained_and_the_domain_is_added_once_there_is_room(): void
    {
        Http::fake([
            self::API.'domains?*' => Http::response(['domains' => []]),
            self::API.'domains' => Http::sequence()
                ->push(['type' => 'quotas_exceeded', 'message' => 'quota(s) exceeded for this resource', 'details' => [['resource' => 'tem_domains', 'quota' => 5, 'current' => 5]]], 403)
                ->push($this->temDomain()),
        ]);

        $domain = $this->addAndVerify();
        $this->assertNotNull($domain->verified_at, 'receiving works without the mail service');
        $this->assertNull($domain->tem_domain_id);
        $this->get('/admin/mail-domains')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('domains.1.sending', ['ready' => false, 'error' => TransactionalEmail::LIMIT_REACHED]));

        $this->post("/admin/mail-domains/{$domain->id}/check");
        $this->assertSame(['tem-1', null], [$domain->refresh()->tem_domain_id, $domain->tem_error]);
    }

    public function test_removing_a_domain_frees_its_place_in_tem(): void
    {
        Http::fake([
            self::API.'domains?*' => Http::response(['domains' => []]),
            self::API.'domains' => Http::response($this->temDomain()),
            self::API.'domains/tem-1/revoke' => Http::response($this->temDomain(['status' => 'revoked'])),
        ]);
        $domain = $this->addAndVerify();

        $this->delete("/admin/mail-domains/{$domain->id}")->assertSessionHasNoErrors();

        $this->assertModelMissing($domain);
        Http::assertSent(fn (Request $request) => $request->method() === 'POST' && $request->url() === self::API.'domains/tem-1/revoke');
    }
}
