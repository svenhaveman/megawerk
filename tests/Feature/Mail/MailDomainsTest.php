<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Models\MailDomain;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Dns;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** An organization's own mail domains: add, publish records, verify, make primary, remove. */
class MailDomainsTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, array<int, string>> */
    private array $txt = [];

    /** @var array<string, array<int, string>> */
    private array $mx = [];

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.edition' => 'cloud', 'megawerk.mail.mx_host' => 'mx.megawerk.eu', 'megawerk.mail.spf' => 'include:_spf.scw-tem.cloud']);
        Mail::fake();
        $txt = &$this->txt;
        $mx = &$this->mx;
        $this->app->instance(Dns::class, new class($txt, $mx) extends Dns
        {
            public function __construct(private array &$txt, private array &$mx) {}

            public function getTXTRecords(string $domain): array
            {
                return $this->txt[$domain] ?? [];
            }

            public function getMXRecords(string $domain): array
            {
                return $this->mx[$domain] ?? [];
            }
        });
        $acme = Organization::factory()->create(['name' => 'Acme']);
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@gmail.com']);
        $this->grace = User::factory()->create(['name' => 'Grace', 'email' => 'grace@outlook.com']);
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
    }

    private function publish(MailDomain $domain): void
    {
        $this->txt[$domain->domain] = ['megawerk-verification='.$domain->verification_token, 'v=spf1 include:_spf.scw-tem.cloud ~all'];
        $this->mx[$domain->domain] = ['mx.megawerk.eu.'];
        $this->txt["{$domain->dkim_selector}._domainkey.{$domain->domain}"] = ["v=DKIM1; k=rsa; p={$domain->dkim_public_key}"];
    }

    public function test_managers_add_a_domain_and_see_the_records_to_publish(): void
    {
        $this->actingAs($this->grace)->post('/admin/mail-domains', ['domain' => 'acme.example'])->assertForbidden();
        $this->actingAs($this->ada);
        foreach (['not a domain', 'megawerk.eu', 'acme.megawerk.eu'] as $bad) {
            $this->post('/admin/mail-domains', ['domain' => $bad])->assertSessionHasErrors('domain');
        }
        $this->post('/admin/mail-domains', ['domain' => 'Acme.Example'])->assertSessionHasNoErrors();
        $this->post('/admin/mail-domains', ['domain' => 'acme.example'])->assertSessionHasErrors('domain');

        $this->get('/admin/mail-domains')->assertInertia(fn (Assert $page) => $page
            ->component('settings/mail-domains')
            ->where('domains.0.domain', 'acme.megawerk.eu')->where('domains.0.managed', true)->where('domains.0.primary', true)
            ->where('domains.1.domain', 'acme.example')->where('domains.1.verified', false)
            ->where('domains.1.records', fn ($records) => collect($records)->pluck('key')->all() === ['verification', 'mx', 'spf', 'dkim', 'dmarc'])
            ->where('domains.1.records.1.value', '10 mx.megawerk.eu')
            ->where('domains.1.records.2.value', 'v=spf1 include:_spf.scw-tem.cloud ~all')
            ->where('domains.1.dns.verification', false));
    }

    public function test_the_domain_is_verified_once_its_record_is_found_and_only_then_receives_mail(): void
    {
        $this->actingAs($this->ada)->post('/admin/mail-domains', ['domain' => 'acme.example']);
        $domain = MailDomain::where('domain', 'acme.example')->sole();
        $this->assertFalse(Mailboxes::hostsDomainOf('ada@acme.example'), 'an unverified domain is someone else’s until proven');
        $this->post("/admin/mail-domains/{$domain->id}/primary")->assertSessionHasErrors('domain');

        $this->publish($domain);
        $this->post("/admin/mail-domains/{$domain->id}/check");
        $domain->refresh();
        $this->assertNotNull($domain->verified_at);
        $this->assertSame(['verification' => true, 'mx' => true, 'spf' => true, 'dkim' => true, 'dmarc' => false], $domain->dns);
        $this->assertTrue(Mailboxes::hostsDomainOf('ada@acme.example'));
    }

    public function test_making_a_domain_primary_moves_addresses_and_old_ones_keep_receiving(): void
    {
        $old = Mailboxes::for($this->grace->fresh())->address;
        $this->actingAs($this->ada)->post('/admin/mail-domains', ['domain' => 'acme.example']);
        $domain = MailDomain::where('domain', 'acme.example')->sole();
        $this->publish($domain);
        $this->post("/admin/mail-domains/{$domain->id}/check");
        $this->post("/admin/mail-domains/{$domain->id}/primary")->assertSessionHasNoErrors();

        $grace = Mailboxes::for($this->grace->fresh());
        $this->assertSame('grace@acme.example', $grace->address);
        $this->assertSame([$old], $grace->aliases()->pluck('address')->all());

        $this->postJson('/mail/send', ['to' => [['email' => $old]], 'subject' => 'Old address', 'html' => 'Hi']);
        $this->postJson('/mail/send', ['to' => [['email' => 'grace@acme.example']], 'subject' => 'New address', 'html' => 'Hi']);
        $this->assertSame(['New address', 'Old address'], $grace->messages()->orderBy('subject')->pluck('subject')->all());
        $this->assertSame('ada@acme.example', Mailboxes::for($this->ada->fresh())->messages()->labelled('SENT')->value('from_email'));

        // The primary domain stays; the old platform subdomain can go, and its aliases with it.
        $platform = MailDomain::where('domain', 'acme.megawerk.eu')->sole();
        $this->delete("/admin/mail-domains/{$domain->id}")->assertSessionHasErrors('domain');
        $this->delete("/admin/mail-domains/{$platform->id}")->assertSessionHasNoErrors();
        $this->assertSame([], $grace->aliases()->pluck('address')->all());
    }

    public function test_another_organization_cannot_touch_the_domain(): void
    {
        $this->actingAs($this->ada)->post('/admin/mail-domains', ['domain' => 'acme.example']);
        $domain = MailDomain::where('domain', 'acme.example')->sole();
        $bob = User::factory()->create();
        Organization::factory()->create()->addMember($bob, OrganizationRole::Owner);

        $this->actingAs($bob->fresh())->post("/admin/mail-domains/{$domain->id}/check")->assertNotFound();
        $this->delete("/admin/mail-domains/{$domain->id}")->assertNotFound();
    }
}
