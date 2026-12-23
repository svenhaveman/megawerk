<?php

namespace App\Http\Controllers\Mcp;

use App\Models\Organization;
use App\Models\User;
use App\Support\Mcp\Access;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Laravel\Passport\Client;

/**
 * The consent page Passport shows (Passport::authorizationView): which app, what it may do, for which of the
 * person's organizations, and why not when none of them allows AI assistants.
 */
class ConsentPage
{
    /** @param  array{client: Client, user: User, scopes: array, request: Request, authToken: string}  $parameters */
    public function __invoke(array $parameters): Response
    {
        $client = $parameters['client'];
        $user = $parameters['user'];
        $organizations = $user->organizations()->withPivot('suspended_at')->orderBy('name')->get()
            ->map(fn (Organization $organization) => [
                'id' => $organization->id,
                'name' => $organization->name,
                'refusal' => $organization->pivot->suspended_at ? 'Your account there is suspended.' : Access::refusal($organization),
            ]);
        $redirect = (string) $parameters['request']->query('redirect_uri', $client->redirect_uris[0] ?? '');

        return Inertia::render('oauth/authorize', [
            'app' => [
                'name' => $client->name,
                // Where the app says it lives, and where the person is sent back to: names an app gives itself can't be checked.
                'site' => $client->metadata_url ? parse_url($client->metadata_url, PHP_URL_HOST) : ($client->client_uri ? parse_url($client->client_uri, PHP_URL_HOST) : null),
                'returnsTo' => parse_url($redirect, PHP_URL_HOST) ?: (parse_url($redirect, PHP_URL_SCHEME).':'),
                'verified' => (bool) $client->metadata_url,
            ],
            'organizations' => $organizations->values(),
            'current' => $user->current_organization_id,
            'authToken' => $parameters['authToken'],
            'csrfToken' => csrf_token(),
        ]);
    }
}
