<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\SsoConnection;
use App\Support\Domains\AppDomains;
use App\Support\Sso\SingleSignOn;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

/** Signing in through the organization's identity provider: the address, off to the provider, and back. */
class SsoController extends Controller
{
    public function create(): Response
    {
        return Inertia::render('auth/sso');
    }

    public function store(Request $request, SingleSignOn $sso): SymfonyResponse
    {
        // On an organization's own web address, its identity provider; elsewhere the address says which.
        $site = app(AppDomains::class)->organizationFor($request->getHost());
        $siteConnection = $site ? SsoConnection::where('organization_id', $site->id)->usable()->first() : null;
        $email = (string) $request->validate(['email' => [$siteConnection ? 'nullable' : 'required', 'email', 'max:255']])['email'];
        $connection = $siteConnection ?? SingleSignOn::for($email);
        if (! $connection) {
            throw ValidationException::withMessages(['email' => 'Single sign-on isn’t set up for this address. Sign in with your password instead.']);
        }
        try {
            return Inertia::location($sso->start($connection, $email));
        } catch (RuntimeException $failure) {
            throw ValidationException::withMessages(['email' => $failure->getMessage()]);
        }
    }

    public function oidc(Request $request, SingleSignOn $sso): RedirectResponse
    {
        return $this->finish(fn () => $sso->oidcFinish($request->query()));
    }

    /** The provider posts here from its own site, so this is the one sign-in step without a CSRF token: the signed response is the proof. */
    public function acs(Request $request, Organization $organization, SingleSignOn $sso): RedirectResponse
    {
        $connection = SsoConnection::where('organization_id', $organization->id)->where('protocol', SsoConnection::SAML)->usable()->firstOrFail();

        return $this->finish(fn () => $sso->samlFinish($connection, (string) $request->input('SAMLResponse')));
    }

    /** Nothing secret in it, so it's there before SAML is set up: identity providers often start from it. */
    public function metadata(Organization $organization, SingleSignOn $sso): HttpResponse
    {
        $connection = new SsoConnection(['protocol' => SsoConnection::SAML]);
        $connection->organization_id = $organization->id;

        return response($sso->samlMetadata($connection), 200, ['Content-Type' => 'application/samlmetadata+xml']);
    }

    private function finish(callable $signIn): RedirectResponse
    {
        try {
            $signIn();
        } catch (RuntimeException $failure) {
            return redirect()->route('sso.create')->withErrors(['email' => $failure->getMessage()]);
        }

        return redirect()->intended(route('dashboard', absolute: false));
    }
}
