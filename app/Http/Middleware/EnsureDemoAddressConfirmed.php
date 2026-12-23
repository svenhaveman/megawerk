<?php

namespace App\Http\Middleware;

use App\Support\Edition;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** On the demo, people confirm their email address before they look around. Public pages stay open to them. */
class EnsureDemoAddressConfirmed
{
    private const ALLOWED = ['verification.notice', 'verification.verify', 'verification.send', 'profile.edit', 'profile.update', 'profile.destroy', 'logout'];

    public function handle(Request $request, Closure $next): Response
    {
        $route = $request->route();
        if (! Edition::isDemo() || ! $request->user() || $request->user()->hasVerifiedEmail()
            || in_array($route?->getName(), self::ALLOWED, true) || ! in_array('auth', $route?->gatherMiddleware() ?? [], true)) {
            return $next($request);
        }
        abort_if($request->expectsJson(), 403, 'Confirm your email address first.');

        return redirect()->guest(route('verification.notice'));
    }
}
