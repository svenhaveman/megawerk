<?php

namespace Tests\Feature\Mcp;

use App\Enums\OrganizationRole;
use App\Models\AuditEvent;
use App\Models\McpConnection;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mcp\Access;
use App\Support\Mcp\ClientMetadataDocuments;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\Concerns\ConnectsAssistants;
use Tests\TestCase;

/** How AI assistants find out how to sign in, register, sign people in with consent, and get and renew tokens. */
class OAuthTest extends TestCase
{
    use ConnectsAssistants, RefreshDatabase;

    private User $ada;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpOAuthServer();
        $this->ada = User::factory()->create();
        $this->acme = Organization::factory()->create(['name' => 'Acme', 'security' => ['ai_assistants' => true]]);
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
    }

    protected function tearDown(): void
    {
        ClientMetadataDocuments::resolveHostsUsing(null);
        parent::tearDown();
    }

    public function test_an_assistant_finds_how_to_sign_in_from_the_server_address_alone(): void
    {
        $challenge = $this->mcp(null, 'tools/list')->assertUnauthorized()->headers->get('WWW-Authenticate');
        $this->assertStringContainsString('resource_metadata="'.Access::issuer().'/.well-known/oauth-protected-resource/mcp"', $challenge);

        $this->getJson('/.well-known/oauth-protected-resource/mcp')->assertOk()
            ->assertJsonPath('resource', Access::resource())
            ->assertJsonPath('authorization_servers', [Access::issuer()])
            ->assertJsonPath('scopes_supported', [Access::SCOPE])
            ->assertHeader('Access-Control-Allow-Origin', '*');

        $this->getJson('/.well-known/oauth-authorization-server')->assertOk()
            ->assertJsonPath('issuer', Access::issuer())
            ->assertJsonPath('code_challenge_methods_supported', ['S256'])
            ->assertJsonPath('client_id_metadata_document_supported', true)
            ->assertJsonPath('authorization_response_iss_parameter_supported', true)
            ->assertJsonPath('token_endpoint_auth_methods_supported', ['none']);
    }

    public function test_only_megawerks_own_address_answers(): void
    {
        $this->getJson('http://docs.acme.example/.well-known/oauth-authorization-server')->assertNotFound();
        $this->postJson('http://docs.acme.example/mcp', [])->assertNotFound();
    }

    public function test_signing_in_asks_consent_and_gives_short_lived_tokens_that_renew(): void
    {
        $clientId = $this->registerApp();
        [$verifier, $challenge] = $this->pkce();

        // Not signed in: MegaWerk's own sign-in first (with its 2-step verification and SSO), then back here.
        $this->get($this->authorizeUrl($clientId, $challenge))->assertRedirect('/login');

        $page = $this->actingAs($this->ada)->get($this->authorizeUrl($clientId, $challenge))->assertOk();
        $props = $page->viewData('page')['props'];
        $this->assertSame('Claude', $props['app']['name']);
        $this->assertFalse($props['app']['verified']);
        $this->assertSame([['id' => $this->acme->id, 'name' => 'Acme', 'refusal' => null]], $props['organizations']);

        $location = $this->post('/oauth/authorize', ['auth_token' => $props['authToken'], 'organization_id' => $this->acme->id])
            ->assertRedirect()->headers->get('Location');
        $this->assertStringStartsWith(self::REDIRECT.'?', $location);
        parse_str(parse_url($location, PHP_URL_QUERY), $query);
        $this->assertSame('state-123', $query['state']);
        $this->assertSame(Access::issuer(), $query['iss']);

        // The code only with the verifier that matches its challenge (PKCE).
        $exchange = fn (string $verifier) => $this->postJson('/oauth/token', [
            'grant_type' => 'authorization_code', 'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
            'code_verifier' => $verifier, 'code' => $query['code'], 'resource' => Access::resource(),
        ]);
        $exchange(str_repeat('x', 64))->assertStatus(400);
        $tokens = $exchange($verifier)->assertOk()->json();
        $this->assertSame(3600, $tokens['expires_in']);
        $this->mcp($tokens['access_token'], 'tools/list')->assertOk();

        // Renewing replaces the refresh token: the old one stops working.
        $renew = fn (string $refresh) => $this->postJson('/oauth/token', ['grant_type' => 'refresh_token', 'client_id' => $clientId, 'refresh_token' => $refresh]);
        $renewed = $renew($tokens['refresh_token'])->assertOk()->json();
        $this->mcp($renewed['access_token'], 'tools/list')->assertOk();
        $renew($tokens['refresh_token'])->assertStatus(400);

        $this->assertSame($this->acme->id, McpConnection::sole()->organization_id);
        $this->assertTrue(AuditEvent::where('action', 'mcp.connected')->where('organization_id', $this->acme->id)->exists());
    }

    public function test_sign_in_without_pkce_s256_or_for_another_server_is_refused(): void
    {
        $clientId = $this->registerApp();
        [, $challenge] = $this->pkce();
        $this->actingAs($this->ada);

        $this->get($this->authorizeUrl($clientId, $challenge, ['code_challenge_method' => 'plain']))->assertStatus(400);
        $this->get($this->authorizeUrl($clientId, $challenge, ['code_challenge' => null]))->assertStatus(400);
        $this->get($this->authorizeUrl($clientId, $challenge, ['resource' => 'https://other.example/mcp']))->assertStatus(400);
        $this->postJson('/oauth/token', ['grant_type' => 'refresh_token', 'client_id' => $clientId, 'refresh_token' => 'x', 'resource' => 'https://other.example/mcp'])
            ->assertStatus(400)->assertJsonPath('error', 'invalid_target');
    }

    public function test_apps_may_only_return_to_https_or_this_computer(): void
    {
        foreach (['http://evil.example/cb', 'https://user:pass@evil.example/cb', 'javascript:alert(1)', 'https://ok.example/cb#frag'] as $uri) {
            $this->postJson('/oauth/register', ['client_name' => 'App', 'redirect_uris' => [$uri]])->assertStatus(400)->assertJsonPath('error', 'invalid_redirect_uri');
        }
        $this->postJson('/oauth/register', ['redirect_uris' => ['http://127.0.0.1:33418/callback']])->assertCreated();
        $this->postJson('/oauth/register', ['redirect_uris' => [self::REDIRECT], 'token_endpoint_auth_method' => 'client_secret_basic'])
            ->assertStatus(400)->assertJsonPath('error', 'invalid_client_metadata');
    }

    public function test_an_app_can_name_itself_by_its_metadata_document(): void
    {
        $url = 'https://assistant.example/oauth/client.json';
        ClientMetadataDocuments::resolveHostsUsing(fn () => ['93.184.215.14']);
        Http::fake([$url => Http::response(['client_id' => $url, 'client_name' => 'Assistant', 'redirect_uris' => [self::REDIRECT], 'client_uri' => 'https://assistant.example'])]);

        $tokens = $this->connectAssistant($this->ada, $this->acme, $url);

        $this->mcp($tokens['access_token'], 'tools/list')->assertOk();
        $this->assertSame('Assistant', McpConnection::sole()->client->name);
        Http::assertSentCount(1);
    }

    public function test_metadata_documents_on_private_addresses_or_naming_another_client_are_refused(): void
    {
        $url = 'https://assistant.example/oauth/client.json';
        [, $challenge] = $this->pkce();
        Http::fake([$url => Http::response(['client_id' => 'https://elsewhere.example/client.json', 'client_name' => 'X', 'redirect_uris' => [self::REDIRECT]])]);

        ClientMetadataDocuments::resolveHostsUsing(fn () => ['10.0.0.5']);
        $this->actingAs($this->ada)->get($this->authorizeUrl($url, $challenge))->assertUnauthorized();
        Http::assertNothingSent();

        ClientMetadataDocuments::resolveHostsUsing(fn () => ['93.184.215.14']);
        $this->get($this->authorizeUrl($url, $challenge))->assertUnauthorized();
    }

    public function test_consent_only_for_an_organization_that_allows_assistants(): void
    {
        $other = Organization::factory()->create(['name' => 'Other']);
        $other->addMember($this->ada, OrganizationRole::Member);
        [, $challenge] = $this->pkce();
        $page = $this->actingAs($this->ada)->get($this->authorizeUrl($this->registerApp(), $challenge))->assertOk();
        $props = $page->viewData('page')['props'];
        $this->assertStringContainsString('hasn\'t allowed AI assistants', collect($props['organizations'])->firstWhere('name', 'Other')['refusal']);

        $this->post('/oauth/authorize', ['auth_token' => $props['authToken'], 'organization_id' => $other->id])->assertSessionHasErrors('organization_id');
        $this->assertSame(0, McpConnection::count());
    }

    public function test_cancelling_sends_the_app_back_with_access_denied(): void
    {
        [, $challenge] = $this->pkce();
        $page = $this->actingAs($this->ada)->get($this->authorizeUrl($this->registerApp(), $challenge));
        $location = $this->delete('/oauth/authorize', ['auth_token' => $page->viewData('page')['props']['authToken']])->assertRedirect()->headers->get('Location');

        parse_str(parse_url($location, PHP_URL_QUERY), $query);
        $this->assertSame('access_denied', $query['error']);
        $this->assertSame(Access::issuer(), $query['iss']);
    }
}
