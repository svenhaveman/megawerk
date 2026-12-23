<?php

namespace App\Http\Middleware;

use App\Support\Platform\Operators;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** The platform console: only for an install's operators; to everyone else (and on self-hosted installs) it isn't there. */
class EnsurePlatformOperator
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        abort_unless(Operators::listed($user), 404);

        if (! Operators::includes($user)) {
            redirect()->setIntendedUrl($request->fullUrl());

            return to_route('verification.notice');
        }

        return $next($request);
    }
}
