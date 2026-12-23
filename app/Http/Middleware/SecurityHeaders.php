<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Vite;
use Symfony\Component\HttpFoundation\Response;

/** Browser protections on every response: only our own scripts run, and other sites can't put MegaWerk in a frame. */
class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $nonce = Vite::useCspNonce();
        $response = $next($request);
        $headers = $response->headers;
        // Files and mail set a stricter policy of their own.
        if (! $headers->has('Content-Security-Policy')) {
            // Vite's development server serves scripts from its own port. WebAssembly and blob workers: Meet's backgrounds.
            $scripts = Vite::isRunningHot() ? '' : "script-src 'self' 'nonce-{$nonce}' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; ";
            $headers->set('Content-Security-Policy', $scripts."object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
        }
        $headers->set('X-Content-Type-Options', 'nosniff');
        $headers->set('X-Frame-Options', 'SAMEORIGIN');
        if (! $headers->has('Referrer-Policy')) {
            $headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        }
        if ($request->isSecure()) {
            $headers->set('Strict-Transport-Security', 'max-age=31536000');
        }

        return $response;
    }
}
