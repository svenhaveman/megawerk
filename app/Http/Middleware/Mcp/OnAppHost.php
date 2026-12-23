<?php

namespace App\Http\Middleware\Mcp;

use App\Support\Mcp\Access;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The MCP server and its sign-in answer on MegaWerk's own address only, never on an organization's own web address
 * or a forged Host header: tokens are issued for one resource, and people agree on one known site.
 */
class OnAppHost
{
    public function handle(Request $request, Closure $next): Response
    {
        abort_unless(strtolower($request->getHttpHost()) === Access::host(), 404);

        return $next($request);
    }
}
