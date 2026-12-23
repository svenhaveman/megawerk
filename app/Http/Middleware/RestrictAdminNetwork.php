<?php

namespace App\Http\Middleware;

use App\Support\Auth\Security;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\IpUtils;
use Symfony\Component\HttpFoundation\Response;

/** The Admin console only from the networks the organization allows (Admin console → Security), when it lists any. */
class RestrictAdminNetwork
{
    public function handle(Request $request, Closure $next): Response
    {
        $networks = Security::get($request->user()?->currentOrganization, 'admin_networks');
        abort_if($networks && ! IpUtils::checkIp((string) $request->ip(), $networks), 403, "Your organization allows the Admin console only from its own networks, and {$request->ip()} isn't one of them.");

        return $next($request);
    }
}
