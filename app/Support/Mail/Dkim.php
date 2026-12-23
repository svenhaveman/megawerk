<?php

namespace App\Support\Mail;

use Throwable;

/**
 * Verifies DKIM signatures (RFC 6376, with Ed25519 from RFC 8463): the
 * body hash, the signed headers chosen bottom-up, and the signature against
 * the key the signing domain publishes in DNS.
 */
class Dkim
{
    private const MAX_SIGNATURES = 5;

    public function __construct(private Dns $dns) {}

    /** @return array{result: string, domains: array<int, string>} "pass" with the domains that signed, or "fail", "none", "temperror" */
    public function verify(string $raw): array
    {
        $raw = preg_replace("/\r?\n/", "\r\n", $raw);
        [$head, $body] = str_contains($raw, "\r\n\r\n") ? explode("\r\n\r\n", $raw, 2) : [$raw, ''];
        $headers = $this->headers($head);
        $signatures = array_values(array_filter($headers, fn ($header) => $header['name'] === 'dkim-signature'));
        if ($signatures === []) {
            return ['result' => 'none', 'domains' => []];
        }

        $passed = [];
        $temporary = false;
        foreach (array_slice($signatures, 0, self::MAX_SIGNATURES) as $signature) {
            $outcome = $this->check($signature['raw'], $headers, $body);
            if ($outcome === 'temperror') {
                $temporary = true;
            } elseif ($outcome !== 'fail') {
                $passed[] = $outcome;
            }
        }

        return $passed
            ? ['result' => 'pass', 'domains' => array_values(array_unique($passed))]
            : ['result' => $temporary ? 'temperror' : 'fail', 'domains' => []];
    }

    /** @return string the signing domain when it verifies, else "fail" or "temperror" */
    private function check(string $signature, array $headers, string $body): string
    {
        $tags = $this->tags(substr($signature, strpos($signature, ':') + 1));
        foreach (['v', 'a', 'b', 'bh', 'd', 'h', 's'] as $required) {
            if (! isset($tags[$required])) {
                return 'fail';
            }
        }
        $domain = strtolower($tags['d']);
        $signed = array_map(fn ($name) => strtolower(trim($name)), explode(':', $tags['h']));
        [$headerMode, $bodyMode] = array_pad(explode('/', strtolower($tags['c'] ?? 'simple/simple')), 2, 'simple');
        if ($tags['v'] !== '1' || ! in_array('from', $signed, true) || ! in_array($tags['a'], ['rsa-sha256', 'ed25519-sha256'], true)
            || ! in_array($headerMode, ['simple', 'relaxed'], true) || ! in_array($bodyMode, ['simple', 'relaxed'], true)
            || (isset($tags['i']) && ! str_ends_with(strtolower(substr((string) strrchr($tags['i'], '@'), 1)), $domain))
            || (isset($tags['x']) && (int) $tags['x'] < time())) {
            return 'fail';
        }

        $canonicalBody = $this->body($body, $bodyMode);
        if (isset($tags['l'])) {
            $canonicalBody = substr($canonicalBody, 0, (int) $tags['l']);
        }
        if (! hash_equals(base64_encode(hash('sha256', $canonicalBody, true)), preg_replace('/\s+/', '', $tags['bh']))) {
            return 'fail';
        }

        // Each name in h= takes the next instance of that header from the bottom up.
        $used = [];
        $data = '';
        foreach ($signed as $name) {
            for ($i = count($headers) - 1; $i >= 0; $i--) {
                if ($headers[$i]['name'] === $name && ! isset($used[$i]) && $headers[$i]['raw'] !== $signature) {
                    $used[$i] = true;
                    $data .= $this->header($headers[$i]['raw'], $headerMode)."\r\n";
                    break;
                }
            }
        }
        // The signature header itself, with its b= value left out and no line end.
        $data .= $this->header(preg_replace('/(\bb\s*=)[^;]*/', '$1', $signature, 1), $headerMode);

        $key = $this->key($tags['s'], $domain);
        if ($key === null) {
            return 'temperror';
        }
        $sig = base64_decode(preg_replace('/\s+/', '', $tags['b']), true);
        try {
            $valid = $tags['a'] === 'ed25519-sha256'
                ? ($key['k'] === 'ed25519' && strlen($key['p']) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES && sodium_crypto_sign_verify_detached((string) $sig, hash('sha256', $data, true), $key['p']))
                : ($key['k'] === 'rsa' && openssl_verify($data, (string) $sig, "-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode($key['p']), 64, "\n")."-----END PUBLIC KEY-----\n", OPENSSL_ALGO_SHA256) === 1);
        } catch (Throwable) {
            $valid = false;
        }

        return $valid ? $domain : 'fail';
    }

    /** @return array{k: string, p: string}|null the key, or null when DNS has none (a revoked key has an empty p) */
    private function key(string $selector, string $domain): ?array
    {
        foreach ($this->dns->getTXTRecords(strtolower(trim($selector)).'._domainkey.'.$domain) as $record) {
            $tags = $this->tags($record);
            if (isset($tags['p']) && (! isset($tags['v']) || $tags['v'] === 'DKIM1')) {
                return ['k' => strtolower($tags['k'] ?? 'rsa'), 'p' => (string) base64_decode(preg_replace('/\s+/', '', $tags['p']), true)];
            }
        }

        return null;
    }

    /** @return array<string, string> */
    private function tags(string $list): array
    {
        $tags = [];
        foreach (explode(';', $list) as $pair) {
            if (str_contains($pair, '=')) {
                [$name, $value] = explode('=', $pair, 2);
                $tags[trim($name)] = trim(preg_replace('/\r\n[ \t]+/', ' ', $value));
            }
        }

        return $tags;
    }

    /** @return array<int, array{name: string, raw: string}> */
    private function headers(string $head): array
    {
        $headers = [];
        foreach (preg_split('/\r\n(?![ \t])/', $head) as $line) {
            if (str_contains($line, ':')) {
                $headers[] = ['name' => strtolower(trim(substr($line, 0, strpos($line, ':')))), 'raw' => $line];
            }
        }

        return $headers;
    }

    private function header(string $raw, string $mode): string
    {
        if ($mode === 'simple') {
            return $raw;
        }
        [$name, $value] = explode(':', $raw, 2);

        return strtolower(trim($name)).':'.trim(preg_replace('/[ \t]+/', ' ', preg_replace('/\r\n(?=[ \t])/', '', $value)));
    }

    private function body(string $body, string $mode): string
    {
        if ($mode === 'relaxed') {
            $body = implode("\r\n", array_map(fn ($line) => rtrim(preg_replace('/[ \t]+/', ' ', $line), " \t"), explode("\r\n", $body)));
        }
        $body = rtrim($body, "\r\n");

        // An empty body is CRLF in simple mode and nothing in relaxed mode.
        return $body === '' ? ($mode === 'simple' ? "\r\n" : '') : $body."\r\n";
    }
}
