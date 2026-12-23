<?php

namespace App\Http\Middleware;

use App\Support\Auth\Security;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cookie;
use Symfony\Component\HttpFoundation\Response;

/** The organization's session length: after that many hours without using MegaWerk, sign in again. */
class EnforceSessionLength
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $hours = $user?->currentOrganization ? (int) Security::get($user->currentOrganization, 'session_hours') : 0;
        if ($hours > 0) {
            // "Remember me" brings someone back in a new session; the cookie still says when they were here last.
            $seen = (int) ($request->session()->get('last_seen') ?? $request->cookie('last_seen') ?? (Auth::guard('web')->viaRemember() ? 0 : now()->getTimestamp()));
            if (now()->getTimestamp() - $seen > $hours * 3600) {
                Auth::guard('web')->logout();
                $request->session()->invalidate();
                $request->session()->regenerateToken();

                return redirect()->route('login')->with('status', 'You were signed out after a while away. Sign in again.');
            }
        }
        if ($user) {
            $request->session()->put('last_seen', now()->getTimestamp());
            if ($hours > 0) {
                Cookie::queue('last_seen', (string) now()->getTimestamp(), 60 * 24 * 400);
            }
        }

        return $next($request);
    }
}
