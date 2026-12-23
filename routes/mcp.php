<?php

use App\Http\Controllers\Mcp\ApproveAuthorizationController;
use App\Http\Controllers\Mcp\AuthorizationController;
use App\Http\Controllers\Mcp\ClientRegistrationController;
use App\Http\Controllers\Mcp\OAuthMetadataController;
use App\Http\Middleware\Mcp\AddIssuerToAuthorizationResponse;
use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Http\Middleware\Mcp\OnAppHost;
use App\Http\Middleware\Mcp\ValidateAuthorizationRequest;
use App\Http\Middleware\Mcp\ValidateOrigin;
use App\Http\Middleware\Mcp\ValidateResourceIndicator;
use App\Mcp\MegaWerkServer;
use Illuminate\Support\Facades\Route;
use Laravel\Mcp\Facades\Mcp;
use Laravel\Mcp\Server\Middleware\AddAuthorizationFramingHeaders;
use Laravel\Mcp\Server\Middleware\AddWwwAuthenticateHeader;
use Laravel\Passport\Http\Controllers\AccessTokenController;
use Laravel\Passport\Http\Controllers\DenyAuthorizationController;

/*
| AI assistants (MCP): the server at /mcp, and the OAuth 2.1 server they sign in with (Passport). All of it on
| MegaWerk's own address only. See config/mcp.php and SECURITY.md.
*/
Route::middleware(OnAppHost::class)->group(function () {
    // Discovery: how to sign in, from the server's address alone (RFC 9728, RFC 8414).
    Route::middleware('throttle:120,1')->group(function () {
        Route::get('.well-known/oauth-protected-resource/mcp', [OAuthMetadataController::class, 'resource'])->name('mcp.oauth.resource');
        Route::get('.well-known/oauth-protected-resource', [OAuthMetadataController::class, 'resource']);
        Route::get('.well-known/oauth-authorization-server', [OAuthMetadataController::class, 'server'])->name('mcp.oauth.server');
    });
    Route::post('oauth/register', ClientRegistrationController::class)->middleware('throttle:mcp-registrations')->name('mcp.oauth.register');
    Route::post('oauth/token', [AccessTokenController::class, 'issueToken'])->middleware(['throttle:60,1', ValidateResourceIndicator::class])->name('passport.token');

    // Signing in and agreeing, with MegaWerk's own session (and its 2-step verification or single sign-on).
    // The consent page can't be framed by another site (clickjacking).
    Route::middleware(['web', AddIssuerToAuthorizationResponse::class, AddAuthorizationFramingHeaders::class])->group(function () {
        Route::get('oauth/authorize', [AuthorizationController::class, 'authorize'])->middleware(ValidateAuthorizationRequest::class)->name('passport.authorizations.authorize');
        Route::middleware('auth')->group(function () {
            Route::post('oauth/authorize', ApproveAuthorizationController::class)->name('passport.authorizations.approve');
            Route::delete('oauth/authorize', [DenyAuthorizationController::class, 'deny'])->name('passport.authorizations.deny');
        });
    });

    // The MCP server (Streamable HTTP). Its 401s carry their own WWW-Authenticate (AuthenticateMcp).
    Mcp::web('mcp', MegaWerkServer::class)
        ->withoutMiddleware(AddWwwAuthenticateHeader::class)
        ->middleware([ValidateOrigin::class, 'throttle:600,1', AuthenticateMcp::class])
        ->name('mcp');
});
