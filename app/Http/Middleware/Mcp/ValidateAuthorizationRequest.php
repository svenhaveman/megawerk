<?php

namespace App\Http\Middleware\Mcp;

use App\Support\Mcp\Access;
use Closure;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;

/**
 * What OAuth 2.1 and the MCP spec ask of a request to sign in, beyond what the OAuth server checks itself: the
 * authorization code flow only, PKCE with S256 (never "plain"), and, when the app names the server it wants a token
 * for (RFC 8707), MegaWerk's MCP server. Shown as a page rather than sent back, since the app isn't checked yet.
 */
class ValidateAuthorizationRequest
{
    public function handle(Request $request, Closure $next): Response
    {
        $problem = match (true) {
            $request->query('response_type') !== 'code' => 'The app asked to sign in in a way MegaWerk doesn\'t support (response_type must be "code").',
            ! preg_match('/^[A-Za-z0-9\-._~]{43,128}$/', (string) $request->query('code_challenge')) || $request->query('code_challenge_method') !== 'S256' => 'The app didn\'t protect its sign-in with PKCE (S256), which MegaWerk requires.',
            $request->has('resource') && ! self::isOurs($request->query('resource')) => 'The app asked for access to another server than MegaWerk\'s.',
            default => null,
        };

        return $problem === null ? $next($request) : Inertia::render('oauth/authorize', ['problem' => $problem])->toResponse($request)->setStatusCode(400);
    }

    /** Whether a resource indicator names MegaWerk's MCP server (scheme and host in any case, with or without a trailing slash). */
    public static function isOurs(mixed $resource): bool
    {
        if (! is_string($resource)) {
            return false;
        }
        $parts = parse_url($resource);
        if ($parts === false || isset($parts['query']) || isset($parts['fragment'])) {
            return false;
        }
        $normal = strtolower(($parts['scheme'] ?? '').'://'.($parts['host'] ?? '')).(isset($parts['port']) ? ':'.$parts['port'] : '').rtrim($parts['path'] ?? '', '/');

        return $normal === Access::resource();
    }
}
