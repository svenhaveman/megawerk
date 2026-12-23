<?php

namespace App\Http\Middleware;

use App\Support\Auth\Security;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** When the organization requires 2-step verification, people without it set it up before anything else. */
class EnsureTwoFactor
{
    private const ALLOWED = ['password.edit', 'two-factor.start', 'two-factor.confirm', 'logout', 'profile.edit', 'appearance'];

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        // Signed in through this organization's identity provider: that did the checking (not another organization's).
        if ($user && (int) $request->session()->get('auth.sso') !== (int) $user->current_organization_id && ! $user->hasTwoFactor() && $user->currentOrganization && Security::get($user->currentOrganization, 'require_two_factor')
            && ! in_array($request->route()?->getName(), self::ALLOWED, true)) {
            abort_if($request->expectsJson(), 403, "{$user->currentOrganization->name} requires 2-step verification. Set it up under Settings → Password and security.");

            return redirect()->route('password.edit')->with('status', "{$user->currentOrganization->name} requires 2-step verification. Set it up to go on.");
        }

        return $next($request);
    }
}
