<?php

namespace Tests\Concerns;

use App\Models\Organization;
use App\Models\User;
use App\Support\Mcp\Access;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

/** For AI assistant (MCP) tests: an OAuth server with keys, the whole sign-in as an assistant does it, and MCP calls. */
trait ConnectsAssistants
{
    private static ?array $keys = null;

    protected const REDIRECT = 'https://assistant.example/callback';

    protected function setUpOAuthServer(): void
    {
        if (self::$keys === null) {
            $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
            openssl_pkey_export($key, $private);
            self::$keys = [$private, openssl_pkey_get_details($key)['key']];
        }
        config(['passport.private_key' => self::$keys[0], 'passport.public_key' => self::$keys[1]]);
    }

    /** Signs an app up (dynamic client registration), as Claude does the first time. */
    protected function registerApp(string $name = 'Claude'): string
    {
        return $this->postJson('/oauth/register', ['client_name' => $name, 'redirect_uris' => [self::REDIRECT]])
            ->assertCreated()->json('client_id');
    }

    /** @return array{0: string, 1: string} a PKCE verifier and its S256 challenge */
    protected function pkce(): array
    {
        $verifier = Str::random(64);

        return [$verifier, rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=')];
    }

    protected function authorizeUrl(string $clientId, string $challenge, array $extra = []): string
    {
        return '/oauth/authorize?'.http_build_query([
            'response_type' => 'code',
            'client_id' => $clientId,
            'redirect_uri' => self::REDIRECT,
            'code_challenge' => $challenge,
            'code_challenge_method' => 'S256',
            'state' => 'state-123',
            'scope' => Access::SCOPE,
            'resource' => Access::resource(),
            ...$extra,
        ]);
    }

    /**
     * Signs in, agrees for the organization, and swaps the code for tokens, as an assistant does.
     *
     * @return array{access_token: string, refresh_token: string, client_id: string}
     */
    protected function connectAssistant(User $user, Organization $organization, ?string $clientId = null): array
    {
        $clientId ??= $this->registerApp();
        [$verifier, $challenge] = $this->pkce();
        $page = $this->actingAs($user)->get($this->authorizeUrl($clientId, $challenge))->assertOk();
        $redirect = $this->post('/oauth/authorize', [
            'auth_token' => $page->viewData('page')['props']['authToken'],
            'organization_id' => $organization->id,
        ])->assertRedirect()->headers->get('Location');
        parse_str((string) parse_url($redirect, PHP_URL_QUERY), $query);

        $tokens = $this->postJson('/oauth/token', [
            'grant_type' => 'authorization_code',
            'client_id' => $clientId,
            'redirect_uri' => self::REDIRECT,
            'code_verifier' => $verifier,
            'code' => $query['code'],
            'resource' => Access::resource(),
        ])->assertOk()->json();
        // Assistants call the MCP server without MegaWerk's session.
        $this->app['auth']->forgetGuards();

        return ['access_token' => $tokens['access_token'], 'refresh_token' => $tokens['refresh_token'], 'client_id' => $clientId];
    }

    /** A request to /mcp as an assistant on the 2026-07-28 protocol sends it. */
    protected function mcp(?string $token, string $method, array $params = [], array $headers = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $name = $method === 'tools/call' ? ($params['name'] ?? null) : null;

        return $this->call('POST', '/mcp', [], [], [], $this->transformHeadersToServerVars(array_filter([
            'Authorization' => $token ? "Bearer {$token}" : null,
            'Content-Type' => 'application/json',
            'Accept' => 'application/json, text/event-stream',
            'MCP-Protocol-Version' => '2026-07-28',
            'Mcp-Method' => $method,
            'Mcp-Name' => $name,
            ...$headers,
        ])), json_encode([
            'jsonrpc' => '2.0',
            'id' => 1,
            'method' => $method,
            'params' => [
                ...$params,
                '_meta' => [
                    'io.modelcontextprotocol/protocolVersion' => '2026-07-28',
                    'io.modelcontextprotocol/clientCapabilities' => (object) [],
                ],
            ],
        ]));
    }

    /** Calls a tool and hands back its result (structured content, text and whether it's an error). */
    protected function tool(string $token, string $name, array $arguments): array
    {
        return $this->mcp($token, 'tools/call', ['name' => $name, 'arguments' => (object) $arguments])->assertOk()->json('result');
    }
}
