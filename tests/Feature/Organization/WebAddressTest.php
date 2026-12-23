<?php

namespace Tests\Feature\Organization;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\OrganizationDomain;
use App\Models\SsoConnection;
use App\Models\User;
use App\Support\Mail\Dns;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Organizations' own web addresses: adding one, DNS, the certificate on Scaleway, and the sign-in page there. */
class WebAddressTest extends TestCase
{
    use RefreshDatabase;

    private array $txt = [];

    private array $cname = [];

    private Organization $acme;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        config(['app.url' => 'https://megawerk.eu', 'megawerk.domains.scaleway' => ['token' => 'scw-token', 'region' => 'fr-par', 'namespace_id' => 'ns-1', 'container' => 'megawerk-web']]);
        $txt = &$this->txt;
        $cname = &$this->cname;
        $this->app->instance(Dns::class, new class($txt, $cname) extends Dns
        {
            public function __construct(private array &$txt, private array &$cname) {}

            public function getTXTRecords(string $domain): array
            {
                return $this->txt[$domain] ?? [];
            }

            public function getCNAME(string $host): ?string
            {
                return $this->cname[$host] ?? null;
            }
        });
        Http::fake([
            'api.scaleway.com/containers/v1beta1/regions/fr-par/containers?*' => Http::response(['containers' => [['id' => 'ctr-1', 'domain_name' => 'megawerkweb-abc.functions.fnc.fr-par.scw.cloud']]]),
            'api.scaleway.com/containers/v1beta1/regions/fr-par/domains' => Http::response(['id' => 'dom-1', 'status' => 'pending']),
            'api.scaleway.com/containers/v1beta1/regions/fr-par/domains/dom-1' => fn ($request) => $request->method() === 'DELETE' ? Http::response([], 200) : Http::response(['id' => 'dom-1', 'status' => 'ready']),
        ]);
        $this->acme = Organization::factory()->create(['name' => 'Acme']);
        $this->owner = User::factory()->create();
        $this->acme->addMember($this->owner, OrganizationRole::Owner);
    }

    public function test_an_address_is_verified_by_dns_then_added_to_the_container_and_removed_from_it(): void
    {
        $this->actingAs($this->owner);
        $this->post('/admin/web-address', ['host' => 'https://Workspace.Acme.example/'])->assertSessionHasNoErrors();
        $domain = OrganizationDomain::sole();
        $this->assertSame('workspace.acme.example', $domain->host);
        $this->assertNull($domain->verified_at);
        $this->get('/admin/web-address')->assertInertia(fn ($page) => $page->where('automatic', true)
            ->where('domains.0.records.0.value', "megawerk-verification={$domain->verification_token}")
            ->where('domains.0.records.1.value', 'megawerkweb-abc.functions.fnc.fr-par.scw.cloud'));
        Http::assertNotSent(fn ($request) => $request->method() === 'POST');

        $this->txt['_megawerk.workspace.acme.example'] = ["megawerk-verification={$domain->verification_token}"];
        $this->cname['workspace.acme.example'] = 'megawerkweb-abc.functions.fnc.fr-par.scw.cloud.';
        $this->post("/admin/web-address/{$domain->id}/check");
        $this->assertSame(['dom-1', 'pending', true], [$domain->fresh()->hosting_id, $domain->fresh()->hosting_status, $domain->fresh()->routed]);
        Http::assertSent(fn ($request) => $request->method() === 'POST' && $request['hostname'] === 'workspace.acme.example' && $request['container_id'] === 'ctr-1' && $request->header('X-Auth-Token')[0] === 'scw-token');
        $this->post("/admin/web-address/{$domain->id}/check");
        $this->assertSame('ready', $domain->fresh()->hosting_status);

        $this->delete("/admin/web-address/{$domain->id}");
        $this->assertModelMissing($domain);
        Http::assertSent(fn ($request) => $request->method() === 'DELETE' && str_ends_with($request->url(), '/domains/dom-1'));
    }

    public function test_only_subdomains_nobody_else_has_and_only_admins(): void
    {
        OrganizationDomain::forceCreate(['organization_id' => Organization::factory()->create()->id, 'host' => 'taken.globex.example', 'verification_token' => 'x']);
        $this->actingAs($this->owner);
        foreach (['acme.example', 'app.megawerk.eu', 'taken.globex.example', 'not a domain'] as $host) {
            $this->post('/admin/web-address', ['host' => $host])->assertSessionHasErrors('host');
        }
        $member = User::factory()->create();
        $this->acme->addMember($member, OrganizationRole::Member);
        $this->actingAs($member)->get('/admin/web-address')->assertForbidden();
        $taken = OrganizationDomain::sole();
        $this->actingAs($this->owner)->delete("/admin/web-address/{$taken->id}")->assertNotFound();
    }

    public function test_the_sign_in_page_on_a_verified_address_names_the_organization_and_goes_straight_to_its_sso(): void
    {
        $domain = $this->acme->domains()->create(['host' => 'workspace.acme.example', 'verification_token' => 'x']);
        $this->get('http://workspace.acme.example/login')->assertInertia(fn ($page) => $page->where('site', null));

        $domain->update(['verified_at' => now()]);
        cache()->flush();
        $this->get('http://workspace.acme.example/login')->assertInertia(fn ($page) => $page->where('site', ['name' => 'Acme', 'sso' => false]));
        $this->get('http://megawerk.eu/login')->assertInertia(fn ($page) => $page->where('site', null));

        $connection = new SsoConnection(['protocol' => 'saml', 'enabled' => true, 'saml_entity_id' => 'https://idp.example/saml', 'saml_sso_url' => 'https://idp.example/sso', 'saml_certificate' => 'MIIB']);
        $connection->organization_id = $this->acme->id;
        $connection->save();
        $this->get('http://workspace.acme.example/sso')->assertInertia(fn ($page) => $page->where('site.sso', true));
        $location = $this->post('http://workspace.acme.example/sso', ['email' => ''])->assertRedirect()->headers->get('Location');
        $this->assertStringStartsWith('https://idp.example/sso?SAMLRequest=', $location);
        // Elsewhere an address is still needed.
        $this->post('http://megawerk.eu/sso', ['email' => ''])->assertSessionHasErrors('email');
    }
}
