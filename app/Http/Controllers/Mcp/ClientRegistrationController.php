<?php

namespace App\Http\Controllers\Mcp;

use App\Http\Controllers\Controller;
use App\Support\Mcp\Access;
use App\Support\Mcp\RedirectUris;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Laravel\Passport\ClientRepository;

/**
 * OAuth 2.0 Dynamic Client Registration (RFC 7591), for assistants that don't use a client metadata document yet
 * (the MCP spec keeps it for them, deprecated). Public clients only: PKCE instead of a secret. Registering grants
 * nothing; each person still signs in and agrees. Apps nobody connected are cleared out (mcp:prune-clients).
 */
class ClientRegistrationController extends Controller
{
    public function __invoke(Request $request, ClientRepository $clients): JsonResponse
    {
        $metadata = $request->json()->all();
        $problem = match (true) {
            ! RedirectUris::allValid($metadata['redirect_uris'] ?? null) => ['invalid_redirect_uri', 'redirect_uris must list 1 to 10 https addresses, http://localhost or 127.0.0.1 addresses, or a desktop app\'s own scheme.'],
            isset($metadata['client_name']) && (! is_string($metadata['client_name']) || mb_strlen($metadata['client_name']) > 120) => ['invalid_client_metadata', 'client_name must be text of at most 120 characters.'],
            ($metadata['token_endpoint_auth_method'] ?? 'none') !== 'none' => ['invalid_client_metadata', 'Only public clients (token_endpoint_auth_method "none", with PKCE) can register.'],
            isset($metadata['grant_types']) && (! is_array($metadata['grant_types']) || array_diff($metadata['grant_types'], ['authorization_code', 'refresh_token']) !== [] || ! in_array('authorization_code', $metadata['grant_types'], true)) => ['invalid_client_metadata', 'grant_types may only be authorization_code and refresh_token.'],
            isset($metadata['response_types']) && $metadata['response_types'] !== ['code'] => ['invalid_client_metadata', 'response_types may only be ["code"].'],
            isset($metadata['client_uri']) && (! is_string($metadata['client_uri']) || ! str_starts_with($metadata['client_uri'], 'https://') || strlen($metadata['client_uri']) > 2048) => ['invalid_client_metadata', 'client_uri must be an https address.'],
            default => null,
        };
        if ($problem) {
            return response()->json(['error' => $problem[0], 'error_description' => $problem[1]], 400);
        }

        $name = trim((string) ($metadata['client_name'] ?? '')) ?: (string) (parse_url($metadata['redirect_uris'][0], PHP_URL_HOST) ?: 'AI assistant');
        $client = $clients->createAuthorizationCodeGrantClient(name: $name, redirectUris: $metadata['redirect_uris'], confidential: false, enableDeviceFlow: false);
        $client->forceFill(['client_uri' => $metadata['client_uri'] ?? null])->save();

        return response()->json([
            'client_id' => $client->getKey(),
            'client_id_issued_at' => $client->created_at->getTimestamp(),
            'client_name' => $client->name,
            'redirect_uris' => $client->redirect_uris,
            'grant_types' => ['authorization_code', 'refresh_token'],
            'response_types' => ['code'],
            'token_endpoint_auth_method' => 'none',
            'scope' => Access::SCOPE,
            ...($client->client_uri ? ['client_uri' => $client->client_uri] : []),
        ], 201)->header('Cache-Control', 'no-store');
    }
}
