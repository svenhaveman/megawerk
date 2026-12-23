<?php

namespace App\Http\Middleware;

use App\Models\SsoConnection;
use App\Support\Demo;
use App\Support\Domains\AppDomains;
use App\Support\Edition;
use App\Support\Platform\Operators;
use Illuminate\Foundation\Inspiring;
use Illuminate\Http\Request;
use Inertia\Middleware;

class HandleInertiaRequests extends Middleware
{
    /**
     * The root template that's loaded on the first page visit.
     *
     * @see https://inertiajs.com/server-side-setup#root-template
     *
     * @var string
     */
    protected $rootView = 'app';

    /**
     * Determines the current asset version.
     *
     * @see https://inertiajs.com/asset-versioning
     */
    public function version(Request $request): ?string
    {
        return parent::version($request);
    }

    /**
     * Define the props that are shared by default.
     *
     * @see https://inertiajs.com/shared-data
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        [$message, $author] = str(Inspiring::quotes()->random())->explode('-');

        return array_merge(parent::share($request), [
            ...parent::share($request),
            'name' => config('app.name'),
            'quote' => ['message' => trim($message), 'author' => trim($author)],
            'auth' => [
                // Only what the pages show: never the organization's settings along with it.
                'user' => $request->user()?->only('id', 'name', 'email', 'email_verified_at', 'created_at', 'updated_at'),
                'organization' => $request->user()?->currentOrganization ? [
                    ...$request->user()->currentOrganization->only('id', 'name'),
                    // Owners and admins see the admin pages.
                    'admin' => (bool) $request->user()->currentOrganization->roleOf($request->user())?->canManageMembers(),
                ] : null,
                // The install's operators see the platform console.
                'platform' => Operators::includes($request->user()),
            ],
            'notice' => fn () => $request->session()->get('notice'),
            // For the bell in the top bar.
            'unreadNotifications' => fn () => $request->user()?->unreadNotifications()->count() ?? 0,
            'edition' => config('megawerk.edition'),
            // On an organization's own web address: its name for the sign-in page, and whether it signs in with SSO.
            'site' => fn () => ($organization = app(AppDomains::class)->organizationFor($request->getHost())) ? [
                'name' => $organization->name,
                'sso' => SsoConnection::where('organization_id', $organization->id)->usable()->exists(),
            ] : null,
            'sourceUrl' => config('megawerk.source_url'),
            'registrationOpen' => fn () => Edition::registrationOpen(),
            // On the demo: its limits, and when this team is deleted.
            'demo' => fn () => Demo::summary($request->user()?->currentOrganization),
        ]);
    }
}
