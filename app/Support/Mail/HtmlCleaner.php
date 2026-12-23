<?php

namespace App\Support\Mail;

use Symfony\Component\HtmlSanitizer\HtmlSanitizer;
use Symfony\Component\HtmlSanitizer\HtmlSanitizerConfig;

/**
 * Email HTML is untrusted: keep formatting (tables, inline styles, images)
 * but drop scripts, forms, frames and event handlers. The webmail also shows
 * messages in a sandboxed frame without scripts, so this is the first of two walls.
 */
class HtmlCleaner
{
    private const CID_HOST = 'cid.megawerk.invalid';

    private static ?HtmlSanitizer $sanitizer = null;

    public static function clean(string $html): string
    {
        self::$sanitizer ??= new HtmlSanitizer(
            (new HtmlSanitizerConfig)
                ->allowSafeElements()
                ->allowElement('table', ['width', 'border', 'cellpadding', 'cellspacing', 'align', 'bgcolor'])
                ->allowElement('td', ['width', 'height', 'colspan', 'rowspan', 'align', 'valign', 'bgcolor'])
                ->allowElement('th', ['width', 'colspan', 'rowspan', 'align', 'valign', 'bgcolor'])
                ->allowElement('font', ['color', 'face', 'size'])
                ->allowElement('center')
                ->allowAttribute('style', '*')
                ->allowAttribute('class', '*')
                ->allowLinkSchemes(['https', 'http', 'mailto', 'tel'])
                ->allowMediaSchemes(['https', 'http', 'data', 'cid'])
                ->forceAttribute('a', 'target', '_blank')
                ->forceAttribute('a', 'rel', 'noopener noreferrer')
                ->withMaxInputLength(5_000_000)
        );

        // Inline images point at cid:<content-id>, which the sanitizer would drop
        // for lacking a host, so they pass through under a placeholder host.
        $html = preg_replace('/(\bsrc\s*=\s*["\']?)cid:/i', '$1https://'.self::CID_HOST.'/', $html);

        return (string) preg_replace_callback(
            '#src="https://'.preg_quote(self::CID_HOST, '#').'/([^"]*)"#',
            fn ($match) => 'src="cid:'.htmlspecialchars(rawurldecode(html_entity_decode($match[1], ENT_QUOTES | ENT_HTML5)), ENT_QUOTES).'"',
            self::$sanitizer->sanitize((string) $html),
        );
    }

    /** Plain text from HTML, for snippets and the text part of sent mail. */
    public static function text(string $html): string
    {
        $text = preg_replace(['/<(br|\/p|\/div|\/li|\/tr|\/h\d)[^>]*>/i', '/<style\b[^>]*>.*?<\/style>/is'], ["\n", ''], $html);

        return trim(html_entity_decode(strip_tags((string) $text), ENT_QUOTES | ENT_HTML5));
    }
}
