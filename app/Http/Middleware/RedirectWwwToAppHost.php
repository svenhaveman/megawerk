<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * www. in front of MegaWerk's own address reaches the app too (people type it); send it on to the real address, so
 * sign-ins and links live on one host.
 */
class RedirectWwwToAppHost
{
    public function handle(Request $request, Closure $next): Response
    {
        $appUrl = rtrim((string) config('app.url'), '/');
        $appHost = parse_url($appUrl, PHP_URL_HOST);

        if ($appHost && $request->getHost() === 'www.'.$appHost) {
            return new RedirectResponse($appUrl.$request->getRequestUri(), 301);
        }

        return $next($request);
    }
}
