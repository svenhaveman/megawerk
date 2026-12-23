<?php

namespace App\Support\Mcp;

use Closure;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Laravel\Passport\Client;
use Laravel\Passport\ClientRepository;
use Laravel\Passport\Passport;
use RuntimeException;
use Throwable;

/**
 * OAuth Client ID Metadata Documents (draft-ietf-oauth-client-id-metadata-document, the MCP spec's preferred way
 * for apps to register): an app's client_id is the https address of a JSON document describing it. MegaWerk fetches
 * that document, checks it, and keeps a Passport client for it, fetched again once it's older than the cache time.
 *
 * Fetching addresses an app names is a server-side request to anywhere, so only to public addresses on port 443,
 * pinned to the address that was checked (no DNS rebinding), without redirects, and small and quick.
 */
class ClientMetadataDocuments
{
    /** For tests: how host names resolve (instead of DNS). */
    private static ?Closure $resolver = null;

    public function __construct(private ClientRepository $clients) {}

    /** Whether a client_id is a metadata document's address: https, with a path, nothing that hides where it points. */
    public static function isDocumentUrl(string $clientId): bool
    {
        $parts = parse_url($clientId);

        return $parts !== false && strtolower($parts['scheme'] ?? '') === 'https' && ($parts['host'] ?? '') !== ''
            && ($parts['path'] ?? '/') !== '/' && ! isset($parts['user']) && ! isset($parts['pass'])
            && ! isset($parts['fragment']) && ! isset($parts['port']) && strlen($clientId) <= 2048
            && ! preg_match('#/\.\.?(/|$)#', $parts['path'] ?? '');
    }

    /** The client for a metadata document's address, fetched when it's new or stale; null when it doesn't check out. */
    public function resolve(string $url): ?Client
    {
        $client = Passport::client()->newQuery()->where('metadata_url', $url)->first();
        if ($client?->revoked) {
            return null;
        }
        if ($client?->metadata_fetched_at && Date::parse($client->metadata_fetched_at)->gt(now()->subMinutes(config('mcp.client_metadata.cache_minutes')))) {
            return $client;
        }

        $document = $this->fetch($url);
        if ($document === null) {
            return null;
        }

        $client ??= $this->clients->createAuthorizationCodeGrantClient(
            name: $document['client_name'],
            redirectUris: $document['redirect_uris'],
            confidential: false,
            enableDeviceFlow: false,
        );
        $client->forceFill([
            'name' => $document['client_name'],
            'redirect_uris' => $document['redirect_uris'],
            'metadata_url' => $url,
            'metadata_fetched_at' => now(),
            'client_uri' => $document['client_uri'],
        ])->save();

        return $client;
    }

    /** @return array{client_name: string, redirect_uris: list<string>, client_uri: ?string}|null */
    private function fetch(string $url): ?array
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        $address = $this->publicAddress($host);
        if ($address === null) {
            return null;
        }

        try {
            $max = config('mcp.client_metadata.max_bytes');
            $response = Http::withOptions([
                'allow_redirects' => false,
                // Stop reading anything bigger than a metadata document, announced or not.
                'curl' => [CURLOPT_RESOLVE => ["{$host}:443:{$address}"], CURLOPT_MAXFILESIZE => $max],
                'on_headers' => function ($response) use ($max) {
                    if ((int) $response->getHeaderLine('Content-Length') > $max) {
                        throw new RuntimeException('Metadata document too large.');
                    }
                },
            ])->accept('application/json')->timeout(config('mcp.client_metadata.timeout_seconds'))
                ->withUserAgent('MegaWerk OAuth (+'.Access::issuer().')')->get($url);
        } catch (Throwable $exception) {
            Log::info('MCP client metadata document could not be fetched', ['url' => $url, 'error' => $exception->getMessage()]);

            return null;
        }
        $body = $response->body();
        if (! $response->ok() || strlen($body) > $max) {
            return null;
        }

        return $this->check($url, json_decode($body, true));
    }

    /** @return array{client_name: string, redirect_uris: list<string>, client_uri: ?string}|null */
    private function check(string $url, mixed $document): ?array
    {
        if (! is_array($document) || ($document['client_id'] ?? null) !== $url || ! RedirectUris::allValid($document['redirect_uris'] ?? null)) {
            return null;
        }
        // Public clients only (PKCE): MegaWerk keeps no keys for apps.
        if (($document['token_endpoint_auth_method'] ?? 'none') !== 'none') {
            return null;
        }
        if (isset($document['grant_types']) && (! is_array($document['grant_types']) || ! in_array('authorization_code', $document['grant_types'], true))) {
            return null;
        }
        $name = is_string($document['client_name'] ?? null) ? trim(mb_substr($document['client_name'], 0, 120)) : '';
        $home = $document['client_uri'] ?? null;

        return [
            'client_name' => $name !== '' ? $name : (string) parse_url($url, PHP_URL_HOST),
            'redirect_uris' => array_values($document['redirect_uris']),
            'client_uri' => is_string($home) && str_starts_with($home, 'https://') && strlen($home) <= 2048 ? $home : null,
        ];
    }

    /** One public address the host name points at; null if it points anywhere private (or nowhere). */
    private function publicAddress(string $host): ?string
    {
        $addresses = self::$resolver ? (self::$resolver)($host) : $this->lookup($host);
        if ($addresses === []) {
            return null;
        }
        foreach ($addresses as $address) {
            if (filter_var(trim($address, '[]'), FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
                return null;
            }
        }

        return $addresses[0];
    }

    /** @return list<string> */
    private function lookup(string $host): array
    {
        if (filter_var($host, FILTER_VALIDATE_IP)) {
            return [$host];
        }
        $records = @dns_get_record($host, DNS_A | DNS_AAAA) ?: [];

        return array_values(array_filter(array_map(fn (array $record) => $record['ip'] ?? (isset($record['ipv6']) ? '['.$record['ipv6'].']' : null), $records)));
    }

    /** @param  (Closure(string): list<string>)|null  $resolver */
    public static function resolveHostsUsing(?Closure $resolver): void
    {
        self::$resolver = $resolver;
    }
}
