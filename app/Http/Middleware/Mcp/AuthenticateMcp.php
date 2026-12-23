<?php

namespace App\Http\Middleware\Mcp;

use App\Models\McpConnection;
use App\Models\User;
use App\Support\Mcp\Access;
use App\Support\Mcp\Context;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\Response;

/**
 * Every request to /mcp: a valid access token from MegaWerk's own OAuth server (bearer only, never a cookie) with the
 * documents:read scope, for a connection that still exists, in an organization whose plan includes AI assistants,
 * whose admin allows them, and where the person is still a member, within the rate limit.
 */
class AuthenticateMcp
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->bearerToken() ? Auth::guard('mcp')->user() : null;
        if (! $user instanceof User) {
            // An expired or revoked token says so, so the assistant renews it or signs in again.
            return $this->unauthorized($request, $request->bearerToken() ? 'invalid_token' : null);
        }
        $token = $user->token();
        if (! $token?->can(Access::SCOPE)) {
            return $this->refuse($request, 'This token may not read documents. Connect the app again.', 403, 'Bearer error="insufficient_scope", scope="'.Access::SCOPE.'", resource_metadata="'.self::metadataUrl().'"');
        }

        // Signed out from Settings → Connected apps (tokens are revoked too, this is belt and braces).
        $connection = McpConnection::with(['organization', 'client'])->where('user_id', $user->id)->where('oauth_client_id', $token->oauth_client_id)->first();
        if (! $connection) {
            return $this->unauthorized($request, 'invalid_token');
        }
        $organization = $connection->organization;
        if ($refusal = Access::refusal($organization)) {
            return $this->refuse($request, $refusal);
        }
        if (! $organization->hasActiveMember($user)) {
            return $this->refuse($request, "You're no longer a member of {$organization->name}, or your account there is suspended.");
        }

        $key = "mcp:{$user->id}:{$token->oauth_client_id}";
        if (RateLimiter::tooManyAttempts($key, config('mcp.requests_per_minute'))) {
            return $this->refuse($request, 'Too many requests. Wait a minute and try again.', 429)
                ->header('Retry-After', (string) RateLimiter::availableIn($key));
        }
        RateLimiter::hit($key, 60);

        Auth::shouldUse('mcp');
        app()->instance(Context::class, new Context($user, $organization, $connection));
        if (! $connection->last_used_at || $connection->last_used_at->lt(now()->subMinute())) {
            $connection->forceFill(['last_used_at' => now()])->save();
        }

        return $next($request);
    }

    /** Where clients learn how to get a token (RFC 9728), in every 401. */
    public static function metadataUrl(): string
    {
        return Access::issuer().'/.well-known/oauth-protected-resource/mcp';
    }

    private function unauthorized(Request $request, ?string $error = null): JsonResponse
    {
        $challenge = 'Bearer resource_metadata="'.self::metadataUrl().'", scope="'.Access::SCOPE.'"'.($error ? ', error="'.$error.'"' : '');

        return $this->refuse($request, 'Sign in to MegaWerk to use this server.', 401, $challenge);
    }

    /** A JSON-RPC error for the request's id, with an HTTP status clients act on. */
    private function refuse(Request $request, string $message, int $status = 403, ?string $challenge = null): JsonResponse
    {
        $id = $request->json('id');
        $response = response()->json([
            'jsonrpc' => '2.0',
            'id' => is_int($id) || is_string($id) ? $id : null,
            'error' => ['code' => -32001, 'message' => $message],
        ], $status);

        return $challenge ? $response->header('WWW-Authenticate', $challenge) : $response;
    }
}
