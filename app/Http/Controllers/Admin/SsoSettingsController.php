<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\SsoConnection;
use App\Support\Audit;
use App\Support\Sso\SingleSignOn;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use RuntimeException;

/** Admin console → Single sign-on: the organization's identity provider, by OpenID Connect or SAML. */
class SsoSettingsController extends Controller
{
    public function edit(Request $request): Response
    {
        $organization = $this->managed($request);
        $connection = SsoConnection::where('organization_id', $organization->id)->first();

        return Inertia::render('settings/sso', [
            'connection' => $connection ? [
                ...$connection->only('protocol', 'enabled', 'enforced', 'oidc_issuer', 'oidc_client_id', 'saml_entity_id', 'saml_sso_url', 'saml_certificate'),
                'has_secret' => filled($connection->oidc_client_secret),
            ] : null,
            // What the identity provider needs to know about MegaWerk.
            'urls' => [
                'oidc_redirect' => route('sso.oidc.callback'),
                'saml_entity_id' => route('sso.saml.metadata', $organization),
                'saml_acs' => route('sso.saml.acs', $organization),
            ],
            'signInUrl' => route('sso.create'),
        ]);
    }

    public function update(Request $request, SingleSignOn $sso): RedirectResponse
    {
        $organization = $this->managed($request);
        $connection = SsoConnection::firstOrNew(['organization_id' => $organization->id]);
        $data = $request->validate([
            'protocol' => ['required', Rule::in([SsoConnection::OIDC, SsoConnection::SAML])],
            'enabled' => ['required', 'boolean'],
            'enforced' => ['required', 'boolean'],
            'oidc_issuer' => ['nullable', 'required_if:protocol,oidc', 'url:https', 'max:255'],
            'oidc_client_id' => ['nullable', 'required_if:protocol,oidc', 'string', 'max:255'],
            'oidc_client_secret' => ['nullable', Rule::requiredIf($request->input('protocol') === SsoConnection::OIDC && blank($connection->oidc_client_secret)), 'string', 'max:2000'],
            'saml_entity_id' => ['nullable', 'required_if:protocol,saml', 'string', 'max:255'],
            'saml_sso_url' => ['nullable', 'required_if:protocol,saml', 'url:https', 'max:255'],
            'saml_certificate' => ['nullable', 'required_if:protocol,saml', 'string', 'max:20000'],
        ]);
        if ($data['protocol'] === SsoConnection::SAML) {
            $data['saml_certificate'] = $this->certificate((string) $data['saml_certificate']);
        }
        if (blank($data['oidc_client_secret'] ?? null)) {
            unset($data['oidc_client_secret']);
        }
        $data['enforced'] = $data['enabled'] && $data['enforced'];
        $connection->organization_id = $organization->id;
        $connection->fill($data);
        // Check that the provider answers before anyone depends on it.
        if ($connection->enabled && $connection->protocol === SsoConnection::OIDC) {
            try {
                $sso->provider($connection);
            } catch (RuntimeException) {
                throw ValidationException::withMessages(['oidc_issuer' => 'No OpenID Connect provider answers at this address (it should serve /.well-known/openid-configuration over https).']);
            }
        }
        $connection->save();
        Audit::record($organization, 'security.sso_changed', $connection->only('protocol', 'enabled', 'enforced'));

        return back()->with('notice', 'Single sign-on saved.');
    }

    /** The provider's signing certificate, as base64 without PEM armour; refused when it isn't one. */
    private function certificate(string $pem): string
    {
        $body = preg_replace('/-----(BEGIN|END) CERTIFICATE-----|\s+/', '', $pem);
        $armoured = "-----BEGIN CERTIFICATE-----\n".chunk_split((string) $body, 64, "\n").'-----END CERTIFICATE-----';
        if (! $body || ! @openssl_x509_read($armoured)) {
            throw ValidationException::withMessages(['saml_certificate' => 'This isn’t an X.509 certificate. Paste the signing certificate from your identity provider (PEM or base64).']);
        }

        return $body;
    }

    private function managed(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user())?->canManageMembers(), 403);

        return $organization;
    }
}
