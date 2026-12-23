<?php

namespace App\Support\Search;

/** The words in a document, spreadsheet or presentation, for searching what's inside it. */
class PlainText
{
    private const LIMIT = 200_000;

    public static function of(?array $content): string
    {
        if (! $content) {
            return '';
        }
        $words = [];
        if (($content['type'] ?? null) === 'spreadsheet') {
            foreach ($content['sheets'] ?? [] as $sheet) {
                $words[] = (string) ($sheet['name'] ?? '');
                foreach ($sheet['cells'] ?? [] as $cell) {
                    $value = $cell['v'] ?? null;
                    // Values people typed, not formulas.
                    if ((is_string($value) || is_numeric($value)) && ! str_starts_with((string) $value, '=')) {
                        $words[] = (string) $value;
                    }
                }
            }
        } else {
            $text = '';
            self::collect($content, $text);
            $words[] = $text;
        }

        return mb_substr(trim(preg_replace('/\s+/u', ' ', implode(' ', $words))), 0, self::LIMIT);
    }

    /** Text nodes, wherever they are: a document's paragraphs, or the text boxes and notes of slides. Runs join up; blocks are apart. */
    private static function collect(array $node, string &$text): void
    {
        if (($node['type'] ?? null) === 'text' && is_string($node['text'] ?? null)) {
            $text .= $node['text'];

            return;
        }
        // A footnote's note is found too.
        if (($node['type'] ?? null) === 'footnote' && is_string($node['attrs']['text'] ?? null)) {
            $text .= ' '.$node['attrs']['text'].' ';

            return;
        }
        foreach ($node as $child) {
            if (is_array($child)) {
                self::collect($child, $text);
            }
        }
        if (isset($node['type'])) {
            $text .= ' ';
        }
    }
}
