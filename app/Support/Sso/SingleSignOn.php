<?php

namespace App\Support\Sso;

use App\Enums\OrganizationRole;
use App\Models\MailDomain;
use App\Models\Organization;
use App\Models\SsoConnection;
use App\Models\User;
use App\Support\Mail\SafeFetch;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Cookie;
use Illuminate\Support\Str;
use OneLogin\Saml2\AuthnRequest;
use OneLogin\Saml2\Response as SamlResponse;
use OneLogin\Saml2\Settings as SamlSettings;
use OneLogin\Saml2\Utils as SamlUtils;
use RuntimeException;
use Throwable;

/**
 * Single sign-on: people prove who they are to their organization's identity provider instead of typing a
 * MegaWerk password. OpenID Connect (authorization code flow; the ID token comes straight from the token
 * endpoint over TLS, which OpenID Connect Core 3.1.3.7 accepts in place of checking its signature) and SAML 2.0
 * (signed responses only, checked by php-saml). Only existing members sign in this way.
 */
class SingleSignOn
{
    /** How long a sign-in may take at the identity provider. */
    private const PENDING_SECONDS = 600;

    /** The SAML request this browser started. */
    public const SAML_COOKIE = 'sso_saml';

    public function __construct(private SafeFetch $fetch) {}

    /** The connection that signs this address in: its member's organization first, then a verified mail domain. */
    public static function for(string $email): ?SsoConnection
    {
        $email = Str::lower(trim($email));
        $user = User::whereRaw('lower(email) = ?', [$email])->first();
        $organizations = $user ? $user->organizations()->pluck('organizations.id')->sortBy(fn ($id) => $id === $user->current_organization_id ? 0 : 1)->values()->all() : [];
        $domain = Str::after($email, '@');
        $byDomain = MailDomain::where('domain', $domain)->whereNotNull('verified_at')->value('organization_id');
        foreach ([...$organizations, $byDomain] as $organization) {
            $connection = $organization ? SsoConnection::where('organization_id', $organization)->usable()->first() : null;
            if ($connection) {
                return $connection;
            }
        }

        return null;
    }

    /** Whether this person must sign in through their organization's identity provider: members, when it's required. */
    public static function required(User $user): ?Organization
    {
        foreach ($user->organizations as $organization) {
            $connection = SsoConnection::where('organization_id', $organization->id)->usable()->where('enforced', true)->exists();
            if ($connection && $organization->pivot->role !== OrganizationRole::Owner->value) {
                return $organization;
            }
        }

        return null;
    }

    /** Where to send the browser to sign in. */
    public function start(SsoConnection $connection, string $email): string
    {
        return $connection->protocol === SsoConnection::SAML ? $this->samlStart($connection, $email) : $this->oidcStart($connection, $email);
    }

    /** OpenID Connect: send the browser to the provider with a fresh state and nonce. */
    private function oidcStart(SsoConnection $connection, string $email): string
    {
        $provider = $this->provider($connection);
        $state = Str::random(40);
        $nonce = Str::random(40);
        // PKCE (RFC 7636): the code only works together with this verifier, which stays here.
        $verifier = Str::random(64);
        session()->put('sso.oidc', ['connection' => $connection->id, 'state' => $state, 'nonce' => $nonce, 'verifier' => $verifier, 'at' => now()->getTimestamp()]);
        $query = http_build_query(array_filter([
            'response_type' => 'code',
            'client_id' => $connection->oidc_client_id,
            'redirect_uri' => route('sso.oidc.callback'),
            'scope' => 'openid email profile',
            'state' => $state,
            'nonce' => $nonce,
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
            'code_challenge_method' => 'S256',
            'login_hint' => $email,
        ]));

        return $provider['authorization_endpoint'].(str_contains($provider['authorization_endpoint'], '?') ? '&' : '?').$query;
    }

    /**
     * OpenID Connect: the provider sent the browser back with a code; trade it for an ID token and check it.
     *
     * @param  array<string, mixed>  $query
     */
    public function oidcFinish(array $query): User
    {
        $pending = session()->pull('sso.oidc');
        if (! $pending || now()->getTimestamp() - $pending['at'] > self::PENDING_SECONDS || ! is_string($query['state'] ?? null) || ! hash_equals($pending['state'], $query['state'])) {
            throw new RuntimeException('That sign-in link has expired. Try again.');
        }
        if (isset($query['error'])) {
            throw new RuntimeException('Your identity provider didn’t sign you in: '.Str::limit((string) ($query['error_description'] ?? $query['error']), 200));
        }
        $connection = SsoConnection::usable()->where('protocol', SsoConnection::OIDC)->findOrFail($pending['connection']);
        $provider = $this->provider($connection);
        $tokens = $this->fetch->postForm($provider['token_endpoint'], [
            'grant_type' => 'authorization_code',
            'code' => (string) ($query['code'] ?? ''),
            'redirect_uri' => route('sso.oidc.callback'),
            'code_verifier' => $pending['verifier'],
        ], ['Authorization' => 'Basic '.base64_encode(rawurlencode($connection->oidc_client_id).':'.rawurlencode((string) $connection->oidc_client_secret))]);
        $claims = $this->claims((string) ($tokens['id_token'] ?? ''));
        $audience = (array) ($claims['aud'] ?? []);
        $valid = $claims
            && ($claims['iss'] ?? null) === $provider['issuer']
            && in_array($connection->oidc_client_id, $audience, true)
            && (count($audience) === 1 || ($claims['azp'] ?? null) === $connection->oidc_client_id)
            && (int) ($claims['exp'] ?? 0) > now()->getTimestamp() - 60
            && is_string($claims['nonce'] ?? null) && hash_equals($pending['nonce'], $claims['nonce']);
        if (! $valid) {
            throw new RuntimeException('Your identity provider’s answer couldn’t be checked. Ask your administrator to look at the single sign-on settings.');
        }
        if (! is_string($claims['email'] ?? null) || ($claims['email_verified'] ?? true) === false) {
            throw new RuntimeException('Your identity provider didn’t share a verified email address.');
        }

        return $this->signIn($connection, $claims['email']);
    }

    /** SAML: an AuthnRequest by redirect; its ID is kept (not in the session, which the provider's POST back won't carry) to match the answer. */
    private function samlStart(SsoConnection $connection, string $email): string
    {
        $settings = new SamlSettings($this->samlSettings($connection));
        $request = new AuthnRequest($settings);
        Cache::put("sso.saml.{$request->getId()}", $connection->id, self::PENDING_SECONDS);
        // The browser that started is the one that must come back. The provider's POST is from another site: SameSite=None.
        Cookie::queue(Cookie::make(self::SAML_COOKIE, $request->getId(), self::PENDING_SECONDS / 60, secure: true, sameSite: 'none'));
        $query = http_build_query(array_filter(['SAMLRequest' => $request->getRequest(), 'login_hint' => $email]));

        return $connection->saml_sso_url.(str_contains($connection->saml_sso_url, '?') ? '&' : '?').$query;
    }

    /** SAML: the provider posted a response to the organization's ACS; it must be signed and answer a request of ours. */
    public function samlFinish(SsoConnection $connection, string $encoded): User
    {
        $settings = new SamlSettings($this->samlSettings($connection));
        $xml = base64_decode($encoded, true);
        $requestId = $xml !== false && preg_match('/<(?:\w+:)?Response\b[^>]*\bInResponseTo="([^"]+)"/', $xml, $match) ? $match[1] : null;
        // One use only, for this organization.
        if (! $requestId || request()->cookie(self::SAML_COOKIE) !== $requestId || Cache::pull("sso.saml.{$requestId}") !== $connection->id) {
            throw new RuntimeException('That sign-in has expired. Try again from MegaWerk.');
        }
        try {
            $response = $this->atAcs($connection, fn () => tap(new SamlResponse($settings, $encoded), function (SamlResponse $response) use ($requestId) {
                if (! $response->isValid($requestId)) {
                    throw new RuntimeException((string) $response->getError());
                }
            }));
        } catch (Throwable $failure) {
            report($failure);
            throw new RuntimeException('Your identity provider’s answer couldn’t be checked. Ask your administrator to look at the single sign-on settings.');
        }
        $attributes = $response->getAttributes();
        $email = collect(['email', 'mail', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress', 'urn:oid:0.9.2342.19200300.100.1.3'])
            ->map(fn ($name) => $attributes[$name][0] ?? null)->first(fn ($value) => is_string($value) && str_contains($value, '@'))
            ?? (filter_var($response->getNameId(), FILTER_VALIDATE_EMAIL) ? $response->getNameId() : null);
        if (! $email) {
            throw new RuntimeException('Your identity provider didn’t share an email address.');
        }

        return $this->signIn($connection, $email);
    }

    /** The service provider's metadata, for the identity provider's setup. */
    public function samlMetadata(SsoConnection $connection): string
    {
        return (new SamlSettings($this->samlSettings($connection), true))->getSPMetadata();
    }

    /** Sign in the member with this address; nobody else, and nobody suspended there. */
    private function signIn(SsoConnection $connection, string $email): User
    {
        $organization = $connection->organization;
        $user = $organization->members()->whereRaw('lower(users.email) = ?', [Str::lower(trim($email))])->first();
        if (! $user) {
            throw new RuntimeException("{$email} isn’t a member of {$organization->name} on MegaWerk. Ask an admin there to invite you.");
        }
        if ($organization->suspends($user)) {
            throw new RuntimeException("Your account in {$organization->name} is suspended. Ask an admin there.");
        }
        // The organization's identity provider speaks for addresses on its own verified domains, and for accounts that
        // belong to no other organization; never for someone whose account (and Drive) is also somewhere else.
        $ownDomain = MailDomain::where('organization_id', $organization->id)->where('domain', Str::lower(Str::after(trim($email), '@')))->whereNotNull('verified_at')->exists();
        if (! $ownDomain && $user->organizations()->whereKeyNot($organization->id)->exists()) {
            throw new RuntimeException("{$email} also belongs to another organization, so it can't sign in through {$organization->name}'s identity provider. Sign in with your password.");
        }
        $user->forceFill(['current_organization_id' => $organization->id])->save();
        Auth::login($user);
        session()->regenerate();
        // The identity provider did the checking (its own 2-step verification included).
        session()->put('auth.sso', $organization->id);

        return $user;
    }

    /**
     * The OpenID Connect provider's endpoints, from its discovery document.
     *
     * @return array{issuer: string, authorization_endpoint: string, token_endpoint: string}
     */
    public function provider(SsoConnection $connection): array
    {
        $issuer = rtrim((string) $connection->oidc_issuer, '/');
        $document = Cache::remember('sso.oidc.discovery.'.sha1($issuer), 3600, fn () => $this->fetch->json("{$issuer}/.well-known/openid-configuration") ?? false);
        $https = fn ($url) => is_string($url) && str_starts_with(strtolower($url), 'https://');
        if (! is_array($document) || rtrim((string) ($document['issuer'] ?? ''), '/') !== $issuer || ! $https($document['authorization_endpoint'] ?? null) || ! $https($document['token_endpoint'] ?? null)) {
            Cache::forget('sso.oidc.discovery.'.sha1($issuer));
            throw new RuntimeException('Your organization’s identity provider can’t be reached. Ask your administrator to look at the single sign-on settings.');
        }

        return ['issuer' => $document['issuer'], 'authorization_endpoint' => $document['authorization_endpoint'], 'token_endpoint' => $document['token_endpoint']];
    }

    /** The claims of an ID token, unverified: it came straight from the token endpoint over TLS. */
    private function claims(string $token): ?array
    {
        $parts = explode('.', $token);
        $claims = count($parts) === 3 ? json_decode((string) base64_decode(strtr($parts[1], '-_', '+/'), true), true) : null;

        return is_array($claims) ? $claims : null;
    }

    private function samlSettings(SsoConnection $connection): array
    {
        return [
            'strict' => true,
            'sp' => [
                'entityId' => route('sso.saml.metadata', $connection->organization_id),
                'assertionConsumerService' => ['url' => route('sso.saml.acs', $connection->organization_id), 'binding' => 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST'],
                'NameIDFormat' => 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
            ],
            'idp' => [
                'entityId' => (string) $connection->saml_entity_id,
                'singleSignOnService' => ['url' => (string) $connection->saml_sso_url, 'binding' => 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect'],
                'x509cert' => (string) $connection->saml_certificate,
            ],
            'security' => [
                'requestedAuthnContext' => false,
                'rejectUnsolicitedResponsesWithInResponseTo' => true,
                'wantXMLValidation' => true,
            ],
        ];
    }

    /**
     * php-saml compares the response's Destination and Recipient with the current URL, which it reads from
     * $_SERVER; behind the TLS proxy (and in tests) that isn't the address the provider knows. Check against the
     * organization's ACS address instead, and put things back afterwards.
     *
     * @template T
     *
     * @param  callable(): T  $check
     * @return T
     */
    private function atAcs(SsoConnection $connection, callable $check): mixed
    {
        $acs = parse_url(route('sso.saml.acs', $connection->organization_id));
        $saved = [$_SERVER['REQUEST_URI'] ?? null, $_SERVER['QUERY_STRING'] ?? null];
        SamlUtils::setSelfProtocol($acs['scheme']);
        SamlUtils::setSelfHost($acs['host']);
        SamlUtils::setSelfPort((string) ($acs['port'] ?? ($acs['scheme'] === 'https' ? 443 : 80)));
        $_SERVER['REQUEST_URI'] = $acs['path'];
        unset($_SERVER['QUERY_STRING']);
        try {
            return $check();
        } finally {
            [$_SERVER['REQUEST_URI'], $_SERVER['QUERY_STRING']] = $saved;
            SamlUtils::setSelfProtocol(null);
            SamlUtils::setSelfHost(null);
            SamlUtils::setSelfPort(null);
        }
    }
}
