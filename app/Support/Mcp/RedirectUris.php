<?php

namespace App\Support\Mcp;

/**
 * Where an AI assistant may be sent back to after someone agrees (OAuth 2.1): https anywhere, http only on the
 * person's own computer (loopback, for desktop apps), or a desktop app's own scheme from config/mcp.php. Never
 * with a user name or password in it, and never with a fragment.
 */
class RedirectUris
{
    public static function valid(mixed $uri): bool
    {
        if (! is_string($uri) || strlen($uri) > 2048 || preg_match('/[\s\x00-\x1f]/', $uri)) {
            return false;
        }
        $parts = parse_url($uri);
        if ($parts === false || ! isset($parts['scheme']) || isset($parts['user']) || isset($parts['pass']) || isset($parts['fragment'])) {
            return false;
        }
        $scheme = strtolower($parts['scheme']);
        $host = strtolower($parts['host'] ?? '');

        return match (true) {
            $scheme === 'https' => $host !== '' && filter_var($uri, FILTER_VALIDATE_URL) !== false,
            $scheme === 'http' => in_array($host, ['localhost', '127.0.0.1', '[::1]'], true),
            default => in_array($scheme, config('mcp.custom_schemes', []), true),
        };
    }

    /** @param  mixed  $uris  as a client sent them */
    public static function allValid(mixed $uris): bool
    {
        return is_array($uris) && array_is_list($uris) && count($uris) >= 1 && count($uris) <= 10
            && collect($uris)->every(fn ($uri) => self::valid($uri));
    }
}
