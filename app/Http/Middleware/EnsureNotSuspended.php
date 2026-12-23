<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Someone an admin suspended can't use that organization: they move to another one of theirs, or are signed
 * out when there's none.
 */
class EnsureNotSuspended
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $organization = $user?->currentOrganization;
        if ($organization && $organization->suspends($user)) {
            $other = $user->organizations()->whereNull('organization_user.suspended_at')->value('organizations.id');
            if ($other) {
                $user->forceFill(['current_organization_id' => $other])->save();
            } else {
                Auth::guard('web')->logout();
                $request->session()->invalidate();
                $request->session()->regenerateToken();

                return redirect()->route('login')->with('status', "Your account in {$organization->name} is suspended. Ask an admin there.");
            }
        }

        return $next($request);
    }
}
