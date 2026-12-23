<?php

namespace App\Http\Middleware\Mcp;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Tokens are only for MegaWerk's MCP server: asking for one for another (RFC 8707 resource) is invalid_target. */
class ValidateResourceIndicator
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->has('resource') && ! ValidateAuthorizationRequest::isOurs($request->input('resource'))) {
            return response()->json(['error' => 'invalid_target', 'error_description' => 'Tokens are only issued for MegaWerk\'s MCP server.'], 400);
        }

        return $next($request);
    }
}
