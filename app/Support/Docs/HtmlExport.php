<?php

namespace App\Support\Docs;

/**
 * A document (the editor's JSON) as a standalone HTML page, for downloads made on the server such as
 * a zip of a folder. Text is escaped and only known nodes, marks and safe values come through.
 */
class HtmlExport
{
    private const BLOCKS = [
        'paragraph' => 'p', 'blockquote' => 'blockquote', 'bulletList' => 'ul', 'orderedList' => 'ol', 'listItem' => 'li',
        'taskList' => 'ul', 'taskItem' => 'li', 'table' => 'table', 'tableRow' => 'tr', 'tableCell' => 'td', 'tableHeader' => 'th',
    ];

    /** @var list<array{level: int, text: string}> the document's headings, for a table of contents */
    private static array $headings = [];

    /** @var list<string> footnotes in the order they appear */
    private static array $footnotes = [];

    public static function page(string $title, array $doc): string
    {
        self::$footnotes = [];
        self::$headings = collect($doc['content'] ?? [])->filter(fn ($node) => ($node['type'] ?? '') === 'heading')
            ->map(fn ($node) => ['level' => (int) ($node['attrs']['level'] ?? 1), 'text' => self::text($node)])->filter(fn ($heading) => trim($heading['text']) !== '')->values()->all();

        return '<!doctype html><html><head><meta charset="utf-8"><title>'.e($title).'</title>'
            .'<style>body{font:11pt/1.5 Arial,sans-serif;max-width:48rem;margin:2rem auto;padding:0 1rem}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 6px}img{max-width:100%}</style>'
            .'</head><body>'.self::node($doc).self::footnoteList().'</body></html>';
    }

    private static function node(array $node): string
    {
        $type = $node['type'] ?? '';
        $children = implode('', array_map(fn ($child) => is_array($child) ? self::node($child) : '', $node['content'] ?? []));
        $attrs = $node['attrs'] ?? [];
        // Alignment, and space before and after (in points), on paragraphs and headings.
        $styles = array_filter([
            in_array($attrs['textAlign'] ?? null, ['left', 'center', 'right', 'justify'], true) ? 'text-align:'.$attrs['textAlign'] : null,
            is_numeric($attrs['spaceBefore'] ?? null) ? 'margin-top:'.(float) $attrs['spaceBefore'].'pt' : null,
            is_numeric($attrs['spaceAfter'] ?? null) ? 'margin-bottom:'.(float) $attrs['spaceAfter'].'pt' : null,
        ]);
        $align = $styles ? ' style="'.implode(';', $styles).'"' : '';
        $paragraphStyle = match ($attrs['paragraphStyle'] ?? null) {
            'title' => ' style="font-size:26pt'.($styles ? ';'.implode(';', $styles) : '').'"',
            'subtitle' => ' style="font-size:15pt;color:#666'.($styles ? ';'.implode(';', $styles) : '').'"',
            default => $align,
        };

        return match ($type) {
            'doc' => $children,
            'text' => self::marks(e($node['text'] ?? ''), $node['marks'] ?? []),
            'heading' => '<h'.($level = max(1, min(6, (int) ($attrs['level'] ?? 1)))).self::id($attrs).$align.'>'.$children.'</h'.$level.'>',
            'bookmark' => '<span'.self::id($attrs).'></span>',
            'paragraph' => '<p'.$paragraphStyle.'>'.$children.'</p>',
            'hardBreak' => '<br>',
            'footnote' => '<sup>'.(array_push(self::$footnotes, (string) ($attrs['text'] ?? ''))).'</sup>',
            'pageBreak' => '<div style="break-after: page"></div>',
            'inlineMath' => '<code>'.e($attrs['latex'] ?? '').'</code>',
            'blockMath' => '<pre>'.e($attrs['latex'] ?? '').'</pre>',
            'tableOfContents' => '<nav><ul>'.implode('', array_map(fn ($heading) => '<li style="margin-left:'.(($heading['level'] - 1) * 1.25).'rem">'.e($heading['text']).'</li>', self::$headings)).'</ul></nav>',
            'horizontalRule' => '<hr>',
            'codeBlock' => '<pre><code>'.$children.'</code></pre>',
            'image' => self::safeUrl($attrs['src'] ?? '') ? '<img src="'.e($attrs['src']).'" alt="'.e($attrs['alt'] ?? '').'"'.self::imageStyle($attrs).'>' : '',
            'taskItem' => '<li><input type="checkbox" disabled'.(($attrs['checked'] ?? false) ? ' checked' : '').'> '.$children.'</li>',
            default => isset(self::BLOCKS[$type]) ? '<'.self::BLOCKS[$type].'>'.$children.'</'.self::BLOCKS[$type].'>' : $children,
        };
    }

    private static function footnoteList(): string
    {
        return self::$footnotes ? '<hr><ol style="font-size:9pt">'.implode('', array_map(fn ($text) => '<li>'.e($text).'</li>', self::$footnotes)).'</ol>' : '';
    }

    /** A resized image's width and its border (Format → Image options). */
    private static function imageStyle(array $attrs): string
    {
        $styles = array_filter([
            is_numeric($attrs['width'] ?? null) ? 'width:'.(int) $attrs['width'].'px' : null,
            is_numeric($attrs['borderWidth'] ?? null) && (int) $attrs['borderWidth'] > 0
                ? 'border:'.min(20, (int) $attrs['borderWidth']).'px solid '.(preg_match('/^#[0-9a-f]{3,8}$/i', (string) ($attrs['borderColor'] ?? '')) ? $attrs['borderColor'] : '#000')
                : null,
        ]);

        return $styles ? ' style="'.implode(';', $styles).'"' : '';
    }

    /** A heading's or bookmark's id, so links to it work in the exported page. */
    private static function id(array $attrs): string
    {
        return is_string($attrs['id'] ?? null) && preg_match('/^[\w-]{1,64}$/', $attrs['id']) ? ' id="'.$attrs['id'].'"' : '';
    }

    private static function text(array $node): string
    {
        return ($node['type'] ?? '') === 'text' ? (string) ($node['text'] ?? '') : implode('', array_map(fn ($child) => is_array($child) ? self::text($child) : '', $node['content'] ?? []));
    }

    private static function marks(string $html, array $marks): string
    {
        foreach ($marks as $mark) {
            $attrs = $mark['attrs'] ?? [];
            $html = match ($mark['type'] ?? '') {
                'bold' => "<strong>{$html}</strong>",
                'italic' => "<em>{$html}</em>",
                'underline' => "<u>{$html}</u>",
                'strike', 'deletion' => "<s>{$html}</s>",
                'code' => "<code>{$html}</code>",
                'subscript' => "<sub>{$html}</sub>",
                'superscript' => "<sup>{$html}</sup>",
                'highlight' => '<mark'.(self::color($attrs['color'] ?? null) ? ' style="background:'.$attrs['color'].'"' : '').">{$html}</mark>",
                'link' => self::safeUrl($attrs['href'] ?? '') ? '<a href="'.e($attrs['href']).'">'.$html.'</a>' : $html,
                'textStyle' => ($style = self::style($attrs)) ? '<span style="'.$style.'">'.$html.'</span>' : $html,
                default => $html,
            };
        }

        return $html;
    }

    private static function style(array $attrs): string
    {
        $rules = [];
        if (self::color($attrs['color'] ?? null)) {
            $rules[] = 'color:'.$attrs['color'];
        }
        if (self::color($attrs['backgroundColor'] ?? null)) {
            $rules[] = 'background:'.$attrs['backgroundColor'];
        }
        if (preg_match('/^[\d.]+(pt|px)$/', (string) ($attrs['fontSize'] ?? ''))) {
            $rules[] = 'font-size:'.$attrs['fontSize'];
        }
        if (preg_match('/^[\pL\pN ,\-]+$/u', (string) ($attrs['fontFamily'] ?? ''))) {
            $rules[] = 'font-family:'.$attrs['fontFamily'];
        }

        return implode(';', $rules);
    }

    private static function color(?string $value): bool
    {
        return (bool) preg_match('/^#[0-9a-f]{3,8}$/i', (string) $value);
    }

    private static function safeUrl(string $url): bool
    {
        // Web links, or a heading or bookmark in the page.
        return ((bool) preg_match('#^(https?:|mailto:|/)#i', $url) && ! str_starts_with($url, '//')) || (bool) preg_match('/^#[\w-]{1,64}$/', $url);
    }
}
