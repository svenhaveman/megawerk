<?php

namespace App\Support\Mail;

/**
 * Remote images in mail go through MegaWerk's image proxy:
 * the sender never sees your address or when you opened their message,
 * and the message frame may load nothing from elsewhere. Links are signed,
 * so the proxy only fetches what a message actually contained.
 */
class RemoteImages
{
    /**
     * @return array{html: string, blocked: bool}
     */
    public static function proxy(string $html, bool $show = true): array
    {
        $blocked = false;
        $link = fn (string $url) => route('mail.image', ['u' => self::encode($url), 's' => self::sign($url)]);
        // Our own links (inline images) aren't remote.
        $own = fn (string $url) => str_starts_with($url, url('/').'/');

        // <img src="https://…">: proxied, or held back until asked for.
        $html = (string) preg_replace_callback(
            '#(<img\b[^>]*?\s)src=(["\'])(https?://[^"\']+)\2#i',
            function ($match) use ($show, $link, $own, &$blocked) {
                $url = html_entity_decode($match[3], ENT_QUOTES | ENT_HTML5);
                if ($own($url)) {
                    return $match[0];
                }
                if (! $show) {
                    $blocked = true;

                    return $match[1].'data-remote-src='.$match[2].e($link($url)).$match[2];
                }

                return $match[1].'src='.$match[2].e($link($url)).$match[2];
            },
            $html,
        );
        // Backgrounds in inline styles: url(https://…).
        $html = (string) preg_replace_callback(
            '#url\(\s*(&quot;|&\#039;|["\']?)(https?://[^)"\'&]+(?:&amp;[^)"\'&]+)*)\1\s*\)#i',
            function ($match) use ($show, $link, $own, &$blocked) {
                if ($own(html_entity_decode($match[2], ENT_QUOTES | ENT_HTML5))) {
                    return $match[0];
                }
                if (! $show) {
                    $blocked = true;

                    return 'none';
                }

                return 'url('.e($link(html_entity_decode($match[2], ENT_QUOTES | ENT_HTML5))).')';
            },
            $html,
        );

        return ['html' => $html, 'blocked' => $blocked];
    }

    /** Back to the original addresses, for HTML coming back from the editor (a reply quoting a message, a draft). */
    public static function restore(string $html): string
    {
        return (string) preg_replace_callback(
            '#(?:data-remote-src|src)=(["\'])(?:https?://[^"\'/]+)?/mail/image\?([^"\']+)\1#i',
            function ($match) {
                parse_str(html_entity_decode($match[2], ENT_QUOTES | ENT_HTML5), $query);
                $url = self::verify((string) ($query['u'] ?? ''), (string) ($query['s'] ?? ''));

                return $url ? 'src='.$match[1].e($url).$match[1] : $match[0];
            },
            $html,
        );
    }

    public static function verify(string $encoded, string $signature): ?string
    {
        $url = base64_decode(strtr($encoded, '-_', '+/'), true);

        return $url !== false && hash_equals(self::sign($url), $signature) ? $url : null;
    }

    private static function encode(string $url): string
    {
        return rtrim(strtr(base64_encode($url), '+/', '-_'), '=');
    }

    private static function sign(string $url): string
    {
        return substr(hash_hmac('sha256', 'mail-image|'.$url, (string) config('app.key')), 0, 32);
    }
}
