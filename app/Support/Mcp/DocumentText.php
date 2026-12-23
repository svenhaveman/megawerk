<?php

namespace App\Support\Mcp;

use App\Support\Sheets\SpreadsheetFile;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use Throwable;

/**
 * What's in a document, spreadsheet or presentation as text an AI assistant reads well: a document as Markdown,
 * each sheet as a Markdown table or CSV (formulas worked out), and each slide's text with its speaker notes.
 */
class DocumentText
{
    /** The most of a sheet that is turned into a table; beyond it, the sheet says it was cut. */
    private const SHEET_ROWS = 2000;

    private const SHEET_COLS = 52;

    /** How long working out formulas may take, in seconds; formulas left after that show as written. */
    private const FORMULA_SECONDS = 5;

    /** @var list<string> footnotes of the document being converted, in order */
    private array $footnotes = [];

    public static function document(array $doc): string
    {
        $converter = new self;
        $markdown = trim($converter->blocks($doc['content'] ?? []));
        $notes = array_map(fn (int $number, string $text) => '[^'.($number + 1).']: '.$text, array_keys($converter->footnotes), $converter->footnotes);

        return trim($markdown.($notes ? "\n\n".implode("\n", $notes) : ''))."\n";
    }

    /**
     * Each sheet as a heading and a table (or CSV), formulas as their values.
     *
     * @param  ?string  $only  one sheet, by name
     */
    public static function spreadsheet(array $content, string $format = 'markdown', ?string $only = null): string
    {
        $values = self::values($content);
        $parts = [];
        foreach (array_values(array_filter($content['sheets'] ?? [], 'is_array')) as $index => $sheet) {
            $name = (string) ($sheet['name'] ?? 'Sheet '.($index + 1));
            if ($only !== null && mb_strtolower($name) !== mb_strtolower($only)) {
                continue;
            }
            $grid = $values[$index] ?? [];
            [$grid, $cut] = [array_slice($grid, 0, self::SHEET_ROWS), count($grid) > self::SHEET_ROWS];
            $part = '## '.$name.(! empty($sheet['hidden']) ? ' (hidden sheet)' : '')."\n\n";
            $part .= $grid === [] ? "(empty)\n" : ($format === 'csv' ? self::csv($grid) : self::tableOf($grid)."\n");
            if ($cut) {
                $part .= "\n(Only the first ".self::SHEET_ROWS." rows are shown.)\n";
            }
            $parts[] = $part;
        }

        return $parts ? implode("\n", $parts) : ($only !== null ? "There's no sheet named “{$only}”.\n" : "(no sheets)\n");
    }

    /** The sheets' names, in order. */
    public static function sheetNames(array $content): array
    {
        return array_values(array_map(fn ($sheet) => (string) ($sheet['name'] ?? ''), array_filter($content['sheets'] ?? [], 'is_array')));
    }

    /** Each slide's text, top to bottom, with its speaker notes. */
    public static function presentation(array $content): string
    {
        $parts = [];
        foreach (array_values(array_filter($content['slides'] ?? [], 'is_array')) as $index => $slide) {
            $elements = array_filter($slide['elements'] ?? [], 'is_array');
            // Reading order: the title first, then top to bottom, left to right.
            usort($elements, fn ($a, $b) => [($a['role'] ?? null) === 'title' ? 0 : 1, round($a['y'] ?? 0), $a['x'] ?? 0]
                <=> [($b['role'] ?? null) === 'title' ? 0 : 1, round($b['y'] ?? 0), $b['x'] ?? 0]);
            $lines = [];
            foreach ($elements as $element) {
                if (is_array($element['doc'] ?? null) && ($text = trim(self::document($element['doc']))) !== '') {
                    $lines[] = $text;
                } elseif (($element['kind'] ?? null) === 'image') {
                    $lines[] = '[Image'.(($alt = trim((string) ($element['alt'] ?? ''))) !== '' ? ": {$alt}" : '').']';
                }
            }
            $part = '## Slide '.($index + 1).(! empty($slide['hidden']) ? ' (hidden)' : '')."\n\n".($lines ? implode("\n\n", $lines) : '(no text)')."\n";
            if (is_array($slide['notes'] ?? null) && ($notes = trim(self::document($slide['notes']))) !== '') {
                $part .= "\nSpeaker notes:\n\n{$notes}\n";
            }
            $parts[] = $part;
        }

        return $parts ? implode("\n", $parts) : "(no slides)\n";
    }

    private function blocks(array $nodes, string $separator = "\n\n"): string
    {
        $out = [];
        foreach ($nodes as $node) {
            if (is_array($node) && ($block = $this->block($node)) !== null) {
                $out[] = $block;
            }
        }

        return implode($separator, $out);
    }

    private function block(array $node): ?string
    {
        $attrs = $node['attrs'] ?? [];

        return match ($node['type'] ?? '') {
            'paragraph' => match ($attrs['paragraphStyle'] ?? null) {
                'title' => '# '.$this->inline($node['content'] ?? []),
                'subtitle' => '_'.$this->inline($node['content'] ?? []).'_',
                default => $this->inline($node['content'] ?? []),
            },
            'heading' => str_repeat('#', max(1, min(6, (int) ($attrs['level'] ?? 1)))).' '.$this->inline($node['content'] ?? []),
            'blockquote' => preg_replace('/^/m', '> ', $this->blocks($node['content'] ?? [])),
            'bulletList', 'taskList' => $this->items($node['content'] ?? [], fn () => '- '),
            'orderedList' => $this->items($node['content'] ?? [], fn (int $n) => (((int) ($attrs['start'] ?? 1)) + $n).'. '),
            'codeBlock' => '```'.preg_replace('/[^\w+-]/', '', (string) ($attrs['language'] ?? ''))."\n".$this->plain($node)."\n```",
            'horizontalRule' => '---',
            'blockMath' => "$$\n".($attrs['latex'] ?? '')."\n$$",
            'table' => $this->table($node),
            'image' => $this->image($attrs),
            'pageBreak', 'tableOfContents' => null,
            default => isset($node['content']) ? $this->blocks($node['content']) : null,
        };
    }

    /** List items, with what's nested inside indented under them. */
    private function items(array $items, callable $marker): string
    {
        $lines = [];
        foreach (array_values(array_filter($items, 'is_array')) as $n => $item) {
            $prefix = $marker($n).(($item['type'] ?? '') === 'taskItem' ? (($item['attrs']['checked'] ?? false) ? '[x] ' : '[ ] ') : '');
            $body = $this->blocks($item['content'] ?? [], "\n");
            $lines[] = $prefix.preg_replace('/\n/', "\n".str_repeat(' ', strlen($prefix)), $body);
        }

        return implode("\n", $lines);
    }

    private function table(array $node): string
    {
        $rows = [];
        foreach ($node['content'] ?? [] as $row) {
            $rows[] = array_map(fn ($cell) => str_replace("\n", '<br>', $this->blocks(is_array($cell) ? ($cell['content'] ?? []) : [], "\n")), $row['content'] ?? []);
        }

        return $rows ? self::tableOf($rows) : '';
    }

    private function image(array $attrs): string
    {
        $src = (string) ($attrs['src'] ?? '');
        $alt = str_replace(['[', ']'], '', (string) ($attrs['alt'] ?? ''));
        // Images pasted in are stored in the document itself; an address only when there is one to follow.
        if (str_starts_with($src, '/') && ! str_starts_with($src, '//')) {
            $src = Access::issuer().$src;
        }

        return preg_match('#^https?://#i', $src) ? "![{$alt}]({$src})" : '[Image'.($alt !== '' ? ": {$alt}" : '').']';
    }

    private function inline(array $nodes): string
    {
        $out = '';
        foreach ($nodes as $node) {
            if (! is_array($node)) {
                continue;
            }
            $attrs = $node['attrs'] ?? [];
            $out .= match ($node['type'] ?? '') {
                'text' => $this->marks((string) ($node['text'] ?? ''), $node['marks'] ?? []),
                'hardBreak' => "  \n",
                'inlineMath' => '$'.($attrs['latex'] ?? '').'$',
                'footnote' => '[^'.array_push($this->footnotes, (string) ($attrs['text'] ?? '')).']',
                'image' => $this->image($attrs),
                'mention' => '@'.($attrs['label'] ?? $attrs['id'] ?? ''),
                default => $this->inline($node['content'] ?? []),
            };
        }

        return $out;
    }

    private function marks(string $text, array $marks): string
    {
        $types = array_column(array_filter($marks, 'is_array'), 'type');
        if (in_array('code', $types, true)) {
            // A fence longer than any run of backticks inside, padded when the code starts or ends with one.
            preg_match_all('/`+/', $text, $runs);
            $fence = str_repeat('`', max([0, ...array_map('strlen', $runs[0])]) + 1);
            $pad = str_starts_with($text, '`') || str_ends_with($text, '`') ? ' ' : '';

            return $fence.$pad.$text.$pad.$fence;
        }
        $text = preg_replace('/([\\\\`*_\[\]])/', '\\\\$1', $text);
        // Emphasis can't start or end with a space in Markdown, so it goes around the words.
        preg_match('/^(\s*)(.*?)(\s*)$/su', $text, $parts);
        [$lead, $core, $trail] = [$parts[1], $parts[2], $parts[3]];
        if ($core === '') {
            return $text;
        }
        foreach ($marks as $mark) {
            $core = match ($mark['type'] ?? '') {
                'bold' => "**{$core}**",
                'italic' => "_{$core}_",
                'strike', 'deletion' => "~~{$core}~~",
                'link' => preg_match('#^(https?:|mailto:)#i', (string) ($mark['attrs']['href'] ?? '')) ? "[{$core}](".str_replace([' ', ')'], ['%20', '%29'], $mark['attrs']['href']).')' : $core,
                default => $core,
            };
        }

        return $lead.$core.$trail;
    }

    private function plain(array $node): string
    {
        return ($node['type'] ?? '') === 'text' ? (string) ($node['text'] ?? '') : implode('', array_map(fn ($child) => is_array($child) ? $this->plain($child) : '', $node['content'] ?? []));
    }

    /**
     * Each sheet's cells as rows of text, up to the last one with something in it. Formulas are worked out with
     * PhpSpreadsheet's engine (the editor's own isn't on the server); a formula it can't work out shows as written.
     *
     * @return list<list<list<string>>>
     */
    private static function values(array $content): array
    {
        $book = null;
        $hasFormulas = collect($content['sheets'] ?? [])->contains(fn ($sheet) => is_array($sheet) && collect($sheet['cells'] ?? [])
            ->contains(fn ($cell) => is_array($cell) && str_starts_with((string) ($cell['v'] ?? ''), '=')));
        try {
            $book = $hasFormulas ? SpreadsheetFile::book($content, valuesOnly: true) : null;
        } catch (Throwable) {
            // Without the engine, formulas show as written.
        }
        $deadline = microtime(true) + self::FORMULA_SECONDS;
        $values = [];
        foreach (array_values(array_filter($content['sheets'] ?? [], 'is_array')) as $index => $sheet) {
            $worksheet = $book?->getSheet($index);
            $grid = [];
            [$lastRow, $lastCol] = [-1, -1];
            foreach ($sheet['cells'] ?? [] as $key => $cell) {
                [$row, $col] = array_map('intval', explode(':', (string) $key) + [1 => -1]);
                $value = (string) ($cell['v'] ?? '');
                if ($row < 0 || $col < 0 || $row > self::SHEET_ROWS || $col >= self::SHEET_COLS || $value === '') {
                    continue;
                }
                if (str_starts_with($value, '=') && $worksheet && microtime(true) < $deadline) {
                    try {
                        $calculated = $worksheet->getCell(Coordinate::stringFromColumnIndex($col + 1).($row + 1))->getCalculatedValue();
                        $value = is_bool($calculated) ? ($calculated ? 'TRUE' : 'FALSE') : (is_scalar($calculated) ? (string) $calculated : $value);
                    } catch (Throwable) {
                        // Shown as written.
                    }
                }
                $grid[$row][$col] = $value;
                $lastRow = max($lastRow, $row);
                $lastCol = max($lastCol, $col);
            }
            $rows = [];
            for ($row = 0; $row <= $lastRow; $row++) {
                $rows[] = array_map(fn (int $col) => $grid[$row][$col] ?? '', range(0, $lastCol));
            }
            $values[$index] = $rows;
        }
        $book?->disconnectWorksheets();

        return $values;
    }

    /** @param  list<list<string>>  $rows  the first row is the header */
    private static function tableOf(array $rows): string
    {
        $width = max(array_map('count', $rows));
        $cell = fn (string $value) => str_replace(['|', "\r\n", "\n"], ['\\|', ' ', ' '], $value);
        $line = fn (array $row) => '| '.implode(' | ', array_map($cell, array_pad($row, $width, ''))).' |';

        return implode("\n", [$line($rows[0]), '|'.str_repeat(' --- |', $width), ...array_map($line, array_slice($rows, 1))]);
    }

    /** @param  list<list<string>>  $rows */
    private static function csv(array $rows): string
    {
        $stream = fopen('php://temp', 'r+');
        foreach ($rows as $row) {
            fputcsv($stream, $row, escape: '');
        }
        rewind($stream);

        return (string) stream_get_contents($stream);
    }
}
