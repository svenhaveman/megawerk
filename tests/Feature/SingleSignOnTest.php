<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\SsoConnection;
use App\Models\User;
use App\Support\Auth\Security;
use App\Support\Mail\SafeFetch;
use App\Support\Sso\SingleSignOn;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use OneLogin\Saml2\Utils as SamlUtils;
use Tests\TestCase;

/** Single sign-on: OpenID Connect and SAML round trips, and everything they must refuse. */
class SingleSignOnTest extends TestCase
{
    use RefreshDatabase;

    private Organization $acme;

    private User $owner;

    private User $member;

    protected function setUp(): void
    {
        parent::setUp();
        $this->acme = Organization::factory()->create(['name' => 'Acme']);
        $this->owner = User::factory()->create(['email' => 'owner@acme.example']);
        $this->member = User::factory()->create(['email' => 'Member@acme.example']);
        $this->acme->addMember($this->owner, OrganizationRole::Owner);
        $this->acme->addMember($this->member, OrganizationRole::Member);
        $this->app->instance(SafeFetch::class, new class extends SafeFetch
        {
            protected function resolve(string $host): array
            {
                return ['idp.example' => ['93.184.216.34'], 'inside.example' => ['10.0.0.9']][$host] ?? [];
            }
        });
    }

    private function token(array $claims): string
    {
        $part = fn (array $data) => rtrim(strtr(base64_encode(json_encode($data)), '+/', '-_'), '=');

        return $part(['alg' => 'RS256']).'.'.$part($claims).'.signature';
    }

    /** Set up OpenID Connect as the owner; the provider answers its token request with these claims. */
    private function oidc(callable $claims, bool $enforced = false): void
    {
        Http::fake([
            'https://idp.example/.well-known/openid-configuration' => Http::response(['issuer' => 'https://idp.example', 'authorization_endpoint' => 'https://idp.example/authorize', 'token_endpoint' => 'https://idp.example/token']),
            'https://idp.example/token' => fn ($request) => Http::response(['id_token' => $this->token($claims($request))]),
        ]);
        $this->actingAs($this->owner)->put('/admin/sso', [
            'protocol' => 'oidc', 'enabled' => true, 'enforced' => $enforced,
            'oidc_issuer' => 'https://idp.example', 'oidc_client_id' => 'megawerk', 'oidc_client_secret' => 's3cret',
        ])->assertSessionHasNoErrors();
        auth()->logout();
    }

    /** Ask to sign in with SSO; the provider's address that comes back, as query parameters. */
    private function startSso(string $email): array
    {
        $location = $this->post('/sso', ['email' => $email])->assertRedirect()->headers->get('Location');
        parse_str((string) parse_url($location, PHP_URL_QUERY), $query);

        return [$location, $query];
    }

    public function test_openid_connect_signs_a_member_in_and_checks_state_nonce_and_audience(): void
    {
        $nonce = null;
        $this->oidc(function ($request) use (&$nonce) {
            return ['iss' => 'https://idp.example', 'aud' => 'megawerk', 'exp' => time() + 300, 'nonce' => $nonce, 'email' => 'member@acme.example', 'email_verified' => true];
        });

        [$location, $query] = $this->startSso('member@acme.example');
        $this->assertStringStartsWith('https://idp.example/authorize?', $location);
        $this->assertSame(['code', 'megawerk', route('sso.oidc.callback'), 'member@acme.example'], [$query['response_type'], $query['client_id'], $query['redirect_uri'], $query['login_hint']]);
        $nonce = $query['nonce'];
        $this->get('/sso/oidc/callback?'.http_build_query(['code' => 'the-code', 'state' => $query['state']]))->assertRedirect(route('dashboard', absolute: false));
        $this->assertAuthenticatedAs($this->member);
        Http::assertSent(fn ($request) => $request->url() === 'https://idp.example/token' && $request['code'] === 'the-code' && $request->header('Authorization')[0] === 'Basic '.base64_encode('megawerk:s3cret'));

        // The state is used up, a forged one is refused, and so is a token for another nonce.
        auth()->logout();
        $this->get('/sso/oidc/callback?'.http_build_query(['code' => 'x', 'state' => $query['state']]))->assertRedirect(route('sso.create'))->assertSessionHasErrors('email');
        [, $query] = $this->startSso('member@acme.example');
        $nonce = 'someone-elses';
        $this->get('/sso/oidc/callback?'.http_build_query(['code' => 'x', 'state' => $query['state']]))->assertSessionHasErrors('email');
        $this->assertGuest();
    }

    public function test_openid_connect_refuses_other_audiences_unverified_addresses_and_non_members(): void
    {
        $claims = [];
        $nonce = null;
        $this->oidc(function () use (&$claims, &$nonce) {
            return ['iss' => 'https://idp.example', 'aud' => 'megawerk', 'exp' => time() + 300, 'nonce' => $nonce, 'email' => 'member@acme.example', ...$claims];
        });
        User::factory()->create(['email' => 'stranger@acme.example']);
        // Many attempts in a row; sign-in throttling isn't what this is about.
        $this->withoutMiddleware(ThrottleRequests::class);
        foreach ([['aud' => 'another-app'], ['iss' => 'https://evil.example'], ['exp' => time() - 3600], ['email_verified' => false], ['email' => 'stranger@acme.example']] as $wrong) {
            $claims = $wrong;
            [, $query] = $this->startSso('member@acme.example');
            $nonce = $query['nonce'];
            $this->get('/sso/oidc/callback?'.http_build_query(['code' => 'x', 'state' => $query['state']]))->assertSessionHasErrors('email');
            $this->assertGuest();
        }
        $this->post('/sso', ['email' => 'nobody@elsewhere.example'])->assertSessionHasErrors('email');
    }

    public function test_an_identity_provider_only_speaks_for_its_own_domains_when_the_account_is_also_elsewhere(): void
    {
        $nonce = null;
        $this->oidc(function () use (&$nonce) {
            return ['iss' => 'https://idp.example', 'aud' => 'megawerk', 'exp' => time() + 300, 'nonce' => $nonce, 'email' => 'member@acme.example'];
        });
        // The member's account also belongs to another organization, so Acme's provider can't vouch for it…
        Organization::factory()->create(['name' => 'Bigcorp'])->addMember($this->member, OrganizationRole::Member);
        $this->withoutMiddleware(ThrottleRequests::class);
        [, $query] = $this->startSso('member@acme.example');
        $nonce = $query['nonce'];
        $this->get('/sso/oidc/callback?'.http_build_query(['code' => 'x', 'state' => $query['state']]))->assertSessionHasErrors('email');
        $this->assertGuest();

        // …unless the address is on a domain Acme has verified.
        $this->acme->mailDomains()->create(['domain' => 'acme.example', 'verified_at' => now()]);
        [, $query] = $this->startSso('member@acme.example');
        $nonce = $query['nonce'];
        $this->get('/sso/oidc/callback?'.http_build_query(['code' => 'x', 'state' => $query['state']]));
        $this->assertAuthenticatedAs($this->member);
    }

    public function test_the_issuer_must_be_a_public_https_provider(): void
    {
        Http::fake();
        $this->actingAs($this->owner)->put('/admin/sso', ['protocol' => 'oidc', 'enabled' => true, 'enforced' => false, 'oidc_issuer' => 'https://inside.example', 'oidc_client_id' => 'x', 'oidc_client_secret' => 'y'])
            ->assertSessionHasErrors('oidc_issuer');
        $this->actingAs($this->owner)->put('/admin/sso', ['protocol' => 'oidc', 'enabled' => true, 'enforced' => false, 'oidc_issuer' => 'http://idp.example', 'oidc_client_id' => 'x', 'oidc_client_secret' => 'y'])
            ->assertSessionHasErrors('oidc_issuer');
        Http::assertNothingSent();
        $this->actingAs($this->member)->get('/admin/sso')->assertForbidden();
        $this->assertNull(SsoConnection::first());
    }

    public function test_required_sso_stops_member_passwords_but_not_the_owners_and_skips_two_step_verification(): void
    {
        $nonce = null;
        $this->oidc(function () use (&$nonce) {
            return ['iss' => 'https://idp.example', 'aud' => 'megawerk', 'exp' => time() + 300, 'nonce' => $nonce, 'email' => 'member@acme.example'];
        }, enforced: true);
        $this->acme->update(['security' => [...Security::DEFAULTS, 'require_two_factor' => true]]);

        $this->post('/login', ['email' => 'Member@acme.example', 'password' => 'password'])->assertSessionHasErrors('email');
        $this->assertGuest();
        $this->post('/login', ['email' => 'owner@acme.example', 'password' => 'password']);
        $this->assertAuthenticatedAs($this->owner);
        auth()->logout();

        [, $query] = $this->startSso('member@acme.example');
        $nonce = $query['nonce'];
        $this->get('/sso/oidc/callback?'.http_build_query(['code' => 'x', 'state' => $query['state']]));
        $this->get('/drive')->assertOk();
    }

    /** @return array{0: string, 1: string} a private key and its self-signed certificate */
    private function keyPair(): array
    {
        $key = openssl_pkey_new(['private_key_bits' => 2048]);
        $cert = openssl_csr_sign(openssl_csr_new(['commonName' => 'idp.example'], $key), null, $key, 30);
        openssl_pkey_export($key, $pem);
        openssl_x509_export($cert, $certificate);

        return [$pem, $certificate];
    }

    private function samlResponse(string $requestId, string $email, ?array $signer, int $organization): string
    {
        $acs = route('sso.saml.acs', $organization);
        $audience = route('sso.saml.metadata', $organization);
        $now = gmdate('Y-m-d\TH:i:s\Z');
        $later = gmdate('Y-m-d\TH:i:s\Z', time() + 300);
        $id = '_'.Str::random(32);
        $xml = <<<XML
        <samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="{$id}" Version="2.0" IssueInstant="{$now}" Destination="{$acs}" InResponseTo="{$requestId}"><saml:Issuer>https://idp.example/saml</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion ID="{$id}a" Version="2.0" IssueInstant="{$now}"><saml:Issuer>https://idp.example/saml</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">{$email}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="{$later}" Recipient="{$acs}" InResponseTo="{$requestId}"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="{$now}" NotOnOrAfter="{$later}"><saml:AudienceRestriction><saml:Audience>{$audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="{$now}" SessionIndex="_s"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement></saml:Assertion></samlp:Response>
        XML;

        return base64_encode($signer ? SamlUtils::addSign($xml, $signer[0], $signer[1]) : $xml);
    }

    public function test_saml_signs_a_member_in_once_with_a_signed_answer_to_our_request(): void
    {
        [$key, $certificate] = $this->keyPair();
        $this->actingAs($this->owner)->put('/admin/sso', [
            'protocol' => 'saml', 'enabled' => true, 'enforced' => false,
            'saml_entity_id' => 'https://idp.example/saml', 'saml_sso_url' => 'https://idp.example/sso', 'saml_certificate' => $certificate,
        ])->assertSessionHasNoErrors();
        auth()->logout();
        $this->get("/sso/saml/{$this->acme->id}/metadata")->assertOk()->assertSee(route('sso.saml.acs', $this->acme), false);

        // The browser that starts carries the request's id in a cookie, and must be the one that comes back.
        $requestId = function () {
            preg_match('/ID="([^"]+)"/', gzinflate(base64_decode($this->startSso('member@acme.example')[1]['SAMLRequest'])), $match);
            $this->withCookie(SingleSignOn::SAML_COOKIE, $match[1]);

            return $match[1];
        };
        $acs = "/sso/saml/{$this->acme->id}/acs";

        // Unsigned, signed by someone else, or not an answer to our request: refused.
        $this->post($acs, ['SAMLResponse' => $this->samlResponse($requestId(), 'member@acme.example', null, $this->acme->id)])->assertSessionHasErrors('email');
        $this->post($acs, ['SAMLResponse' => $this->samlResponse($requestId(), 'member@acme.example', $this->keyPair(), $this->acme->id)])->assertSessionHasErrors('email');
        $this->post($acs, ['SAMLResponse' => $this->samlResponse('_made-up', 'member@acme.example', [$key, $certificate], $this->acme->id)])->assertSessionHasErrors('email');
        $this->assertGuest();

        $elsewhere = $this->samlResponse($requestId(), 'member@acme.example', [$key, $certificate], $this->acme->id);
        $this->withCookie(SingleSignOn::SAML_COOKIE, 'another-browser')->post($acs, ['SAMLResponse' => $elsewhere])->assertSessionHasErrors('email');
        $this->assertGuest();

        $answer = $this->samlResponse($requestId(), 'member@acme.example', [$key, $certificate], $this->acme->id);
        $this->post($acs, ['SAMLResponse' => $answer])->assertRedirect(route('dashboard', absolute: false));
        $this->assertAuthenticatedAs($this->member);

        // The same answer again is a replay.
        auth()->logout();
        $this->post($acs, ['SAMLResponse' => $answer])->assertSessionHasErrors('email');
        $this->assertGuest();
        // And another organization's ACS doesn't take it.
        $this->post('/sso/saml/'.Organization::factory()->create()->id.'/acs', ['SAMLResponse' => $answer])->assertNotFound();
    }

    public function test_a_saml_certificate_must_be_a_certificate(): void
    {
        $this->actingAs($this->owner)->put('/admin/sso', ['protocol' => 'saml', 'enabled' => true, 'enforced' => false, 'saml_entity_id' => 'x', 'saml_sso_url' => 'https://idp.example/sso', 'saml_certificate' => 'not a certificate'])
            ->assertSessionHasErrors('saml_certificate');
    }
}
