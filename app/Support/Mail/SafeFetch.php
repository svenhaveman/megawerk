<?php

namespace App\Support\Mail;

use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Fetches a remote image for the image proxy without letting a message
 * reach anything it shouldn't: only http(s) on standard ports, only public
 * addresses (resolved once and pinned, so DNS can't switch mid-request),
 * redirects checked hop by hop, images only, and a size cap.
 */
class SafeFetch
{
    public const MAX_BYTES = 10 * 1024 * 1024;

    private const MAX_REDIRECTS = 3;

    /** @return array{body: string, type: string}|null */
    public function image(string $url): ?array
    {
        return $this->fetch($url, fn (string $type) => str_starts_with($type, 'image/'), 'image/*', 'MegaWerk image proxy', self::MAX_BYTES);
    }

    /** A calendar feed (iCalendar), with the same care: some servers call it text/plain or octet-stream. */
    public function calendar(string $url): ?array
    {
        $url = preg_replace('#^webcals?://#i', 'https://', $url);

        return $this->fetch($url, fn (string $type) => in_array($type, ['text/calendar', 'text/plain', 'application/octet-stream', 'application/ics', ''], true), 'text/calendar, */*', 'MegaWerk Calendar', self::MAX_BYTES);
    }

    /** Unsubscribe with one click (RFC 8058): a POST to the list's https address, no redirects followed. */
    public function oneClickUnsubscribe(string $url): bool
    {
        $target = str_starts_with(strtolower($url), 'https://') ? $this->target($url) : null;
        if (! $target) {
            return false;
        }
        try {
            return Http::withOptions(['allow_redirects' => false, 'curl' => [CURLOPT_RESOLVE => ["{$target['host']}:{$target['port']}:{$target['ip']}"]]])
                ->withUserAgent('MegaWerk Mail')->timeout(8)->connectTimeout(4)->asForm()->post($url, ['List-Unsubscribe' => 'One-Click'])->successful();
        } catch (Throwable) {
            return false;
        }
    }

    /** JSON from a server elsewhere (an identity provider's discovery document), with the same care. */
    public function json(string $url): ?array
    {
        $fetched = str_starts_with(strtolower($url), 'https://')
            ? $this->fetch($url, fn (string $type) => in_array($type, ['application/json', 'application/jwk-set+json', ''], true) || str_ends_with($type, '+json'), 'application/json', 'MegaWerk', 1024 * 1024)
            : null;
        $data = $fetched ? json_decode($fetched['body'], true) : null;

        return is_array($data) ? $data : null;
    }

    /**
     * A form POST to https on a public address, no redirects followed, answered with JSON (an OAuth token endpoint).
     *
     * @param  array<string, string>  $form
     * @param  array<string, string>  $headers
     */
    public function postForm(string $url, array $form, array $headers = []): ?array
    {
        $target = str_starts_with(strtolower($url), 'https://') ? $this->target($url) : null;
        if (! $target) {
            return null;
        }
        try {
            $response = Http::withOptions(['allow_redirects' => false, 'curl' => [CURLOPT_RESOLVE => ["{$target['host']}:{$target['port']}:{$target['ip']}"]]])
                ->withUserAgent('MegaWerk')->withHeaders($headers)->acceptJson()->timeout(8)->connectTimeout(4)->asForm()->post($url, $form);
        } catch (Throwable) {
            return null;
        }
        $data = strlen($response->body()) <= 1024 * 1024 ? json_decode($response->body(), true) : null;

        return $response->successful() && is_array($data) ? $data : null;
    }

    /**
     * @param  callable(string): bool  $allowed  content types to accept
     * @return array{body: string, type: string}|null
     */
    private function fetch(string $url, callable $allowed, string $accept, string $agent, int $max): ?array
    {
        for ($hop = 0; $hop <= self::MAX_REDIRECTS; $hop++) {
            $target = $this->target($url);
            if (! $target) {
                return null;
            }
            try {
                $response = Http::withOptions([
                    'allow_redirects' => false,
                    'curl' => [CURLOPT_RESOLVE => ["{$target['host']}:{$target['port']}:{$target['ip']}"]],
                    // Stop as soon as it's clearly too big.
                    'on_headers' => function ($response) use ($max) {
                        if ((int) $response->getHeaderLine('Content-Length') > $max) {
                            throw new \RuntimeException('Too large');
                        }
                    },
                    'progress' => function ($total, $downloaded) use ($max) {
                        if ($downloaded > $max) {
                            throw new \RuntimeException('Too large');
                        }
                    },
                ])->withUserAgent($agent)->timeout(8)->connectTimeout(4)->accept($accept)->get($url);
            } catch (Throwable) {
                return null;
            }

            if ($response->redirect() && $response->header('Location')) {
                $url = (string) UriResolver::resolve(new Uri($url), new Uri($response->header('Location')));

                continue;
            }
            $type = strtolower(trim(explode(';', $response->header('Content-Type'))[0]));
            if (! $response->successful() || ! $allowed($type) || strlen($response->body()) > $max) {
                return null;
            }

            return ['body' => $response->body(), 'type' => $type];
        }

        return null;
    }

    /** @return array{host: string, port: int, ip: string}|null */
    private function target(string $url): ?array
    {
        $parts = parse_url($url);
        $scheme = strtolower($parts['scheme'] ?? '');
        $host = strtolower(trim($parts['host'] ?? '', '[]'));
        $port = (int) ($parts['port'] ?? ($scheme === 'https' ? 443 : 80));
        if (! in_array($scheme, ['http', 'https'], true) || $host === '' || ! in_array($port, [80, 443], true) || isset($parts['user'])) {
            return null;
        }
        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : $this->resolve($host);
        $public = array_values(array_filter($ips, fn ($ip) => filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)));
        // Every address must be public, or a host could mix in an internal one.
        if ($ips === [] || count($public) !== count($ips)) {
            return null;
        }

        return ['host' => $host, 'port' => $port, 'ip' => $public[0]];
    }

    /** @return array<int, string> */
    protected function resolve(string $host): array
    {
        $records = @dns_get_record($host, DNS_A | DNS_AAAA) ?: [];

        return array_values(array_filter(array_map(fn ($record) => $record['ip'] ?? $record['ipv6'] ?? null, $records)));
    }
}
