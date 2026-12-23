<?php

namespace App\Http\Middleware\Mcp;

use App\Support\Mcp\Access;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The MCP spec's DNS-rebinding guard (Streamable HTTP): a request that names an Origin other than MegaWerk's own is
 * refused with 403. Assistants call from their servers or apps without an Origin; web pages elsewhere can't.
 */
class ValidateOrigin
{
    public function handle(Request $request, Closure $next): Response
    {
        $origin = $request->headers->get('Origin');
        if ($origin !== null && rtrim(strtolower($origin), '/') !== strtolower(Access::issuer())) {
            return response()->json([
                'jsonrpc' => '2.0',
                'id' => null,
                'error' => ['code' => -32600, 'message' => 'Requests from web pages on other sites are not allowed.'],
            ], 403);
        }

        return $next($request);
    }
}
