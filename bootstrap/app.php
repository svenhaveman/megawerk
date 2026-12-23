<?php

use App\Http\Controllers\Drive\RequestAccessPage;
use App\Http\Middleware\EnforceSessionLength;
use App\Http\Middleware\EnsureDemoAddressConfirmed;
use App\Http\Middleware\EnsureNotSuspended;
use App\Http\Middleware\EnsurePlatformOperator;
use App\Http\Middleware\EnsureTwoFactor;
use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\RedirectWwwToAppHost;
use App\Http\Middleware\RestrictAdminNetwork;
use App\Http\Middleware\SecurityHeaders;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        then: function () {
            require __DIR__.'/../routes/internal.php';
            require __DIR__.'/../routes/mcp.php';
        },
    )
    ->withMiddleware(function (Middleware $middleware) {
        // Behind a proxy that terminates TLS, URLs (and signed upload URLs) stay https. Which proxies: config/trustedproxy.php.
        // Never the host: a client could name any host in X-Forwarded-Host and have it put into links.
        $middleware->trustProxies(headers: Request::HEADER_X_FORWARDED_FOR | Request::HEADER_X_FORWARDED_PROTO);
        $middleware->prepend(RedirectWwwToAppHost::class);
        $middleware->append(SecurityHeaders::class);
        // The Admin console, only from the networks the organization allows.
        $middleware->group('admin', [RestrictAdminNetwork::class]);
        // The platform console, for the people who run an install with several organizations (MEGAWERK_PLATFORM_ADMINS).
        $middleware->alias(['platform' => EnsurePlatformOperator::class]);

        // Document content is saved exactly as written: spaces at the edges of a run of text ("has " before
        // a bold word) and empty strings are part of it. Comment anchors quote document text exactly too.
        $savesContent = fn (Request $request) => $request->is('docs/*/content', 'sheets/*/content', 'slides/*/content', 'docs/*/versions', 'sheets/*/versions', 'slides/*/versions', 'internal/collab/documents/*');
        $middleware->trimStrings(except: ['anchor.exact', 'anchor.prefix', 'anchor.suffix', $savesContent]);
        $middleware->convertEmptyStringsToNull(except: [$savesContent]);

        $middleware->web(append: [
            EnsureNotSuspended::class,
            EnforceSessionLength::class,
            HandleInertiaRequests::class,
            // A page has many small scripts; more than this makes headers too big for some proxies.
            AddLinkHeadersForPreloadedAssets::using(20),
            EnsureDemoAddressConfirmed::class,
            EnsureTwoFactor::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions) {
        // Opening a file, folder, document, spreadsheet or presentation you can't: "You need access", with a way to ask.
        $exceptions->render(fn (AccessDeniedHttpException $denied, Request $request) => RequestAccessPage::for($request));
    })->create();
