<?php

namespace App\Http\Middleware\Mcp;

use App\Support\Mcp\Access;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * RFC 9207: when the OAuth server sends someone back to an app (with a code, or an error), it says who it is (iss),
 * so the app can tell its answer apart from another server's (mix-up attacks). Advertised in the server's metadata.
 */
class AddIssuerToAuthorizationResponse
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        $target = $response->isRedirection() ? (string) $response->headers->get('Location') : '';
        parse_str((string) parse_url($target, PHP_URL_QUERY), $query);
        // Back to the app (not on to MegaWerk's own sign-in), with its answer.
        if ($target !== '' && ! str_starts_with($target, Access::issuer().'/') && (isset($query['code']) || isset($query['error'])) && ! isset($query['iss'])) {
            [$base, $fragment] = array_pad(explode('#', $target, 2), 2, null);
            $response->headers->set('Location', $base.(str_contains($base, '?') ? '&' : '?').'iss='.rawurlencode(Access::issuer()).($fragment !== null ? '#'.$fragment : ''));
        }

        return $response;
    }
}
