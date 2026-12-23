<?php

namespace App\Http\Controllers\Mcp;

use App\Http\Controllers\Controller;
use App\Support\Mcp\Access;
use Illuminate\Http\JsonResponse;

/** How AI assistants find out how to sign in, from the MCP server's address alone. */
class OAuthMetadataController extends Controller
{
    /** OAuth 2.0 Protected Resource Metadata (RFC 9728) for /mcp. */
    public function resource(): JsonResponse
    {
        return response()->json([
            'resource' => Access::resource(),
            'authorization_servers' => [Access::issuer()],
            'scopes_supported' => [Access::SCOPE],
            'bearer_methods_supported' => ['header'],
            'resource_name' => 'MegaWerk',
            'resource_documentation' => route('help.show', 'ai-assistants'),
        ])->header('Cache-Control', 'public, max-age=3600');
    }

    /** OAuth 2.0 Authorization Server Metadata (RFC 8414). */
    public function server(): JsonResponse
    {
        return response()->json([
            'issuer' => Access::issuer(),
            'authorization_endpoint' => Access::issuer().'/oauth/authorize',
            'token_endpoint' => Access::issuer().'/oauth/token',
            'registration_endpoint' => Access::issuer().'/oauth/register',
            'scopes_supported' => [Access::SCOPE],
            'response_types_supported' => ['code'],
            'response_modes_supported' => ['query'],
            'grant_types_supported' => ['authorization_code', 'refresh_token'],
            'token_endpoint_auth_methods_supported' => ['none'],
            'code_challenge_methods_supported' => ['S256'],
            'client_id_metadata_document_supported' => true,
            'authorization_response_iss_parameter_supported' => true,
            'service_documentation' => route('help.show', 'ai-assistants'),
        ])->header('Cache-Control', 'public, max-age=3600');
    }
}
