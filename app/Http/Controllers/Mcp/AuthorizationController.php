<?php

namespace App\Http\Controllers\Mcp;

use Illuminate\Contracts\Auth\Authenticatable;
use Laravel\Passport\Client;
use Laravel\Passport\Http\Controllers\AuthorizationController as PassportAuthorizationController;

/**
 * Signing an AI assistant in (GET /oauth/authorize): Passport's, after MegaWerk's sign-in (with 2-step verification
 * or single sign-on, as always), except that people always see the consent page: it's where they pick the
 * organization, and an app that was connected before doesn't get back in without them seeing it.
 */
class AuthorizationController extends PassportAuthorizationController
{
    protected function hasGrantedScopes(Authenticatable $user, Client $client, array $scopes): bool
    {
        return false;
    }
}
