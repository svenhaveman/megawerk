<?php

namespace App\Support\Drive;

/**
 * What a thumbnail of a document, spreadsheet or presentation shows, cut from its content: the start
 * of the first page, the first slide, or the top-left of the first sheet. Small enough to fetch for
 * every card in a grid; the browser draws it (components/drive/file-preview.tsx).
 */
class Preview
{
    /** About as much text as fits on the top of a page in a thumbnail. */
    private const DOC_CHARACTERS = 2500;

    private const DOC_BLOCKS = 60;

    private const TABLE_ROWS = 15;

    /** The part of the first sheet a thumbnail shows, in cells and in pixels at 100%. */
    public const SHEET_ROWS = 40;

    public const SHEET_COLS = 15;

    public const SHEET_WIDTH = 1000;

    public const SHEET_HEIGHT = 700;

    private const DEFAULT_COL_WIDTH = 100;

    private const DEFAULT_ROW_HEIGHT = 21;

    /** Cell styles a thumbnail draws. */
    private const SHEET_STYLES = ['b', 'i', 's', 'u', 'color', 'bg', 'align', 'font', 'size'];

    /** @param  array<string, mixed>  $content */
    public static function of(array $content): ?array
    {
        return match ($content['type'] ?? null) {
            'doc' => self::document($content),
            'spreadsheet' => self::spreadsheet($content),
            'presentation' => self::presentation($content),
            default => null,
        };
    }

    /** The blocks at the top of the first page, with the page setup. */
    private static function document(array $content): array
    {
        $blocks = [];
        $characters = 0;

        foreach ($content['content'] ?? [] as $block) {
            if (! is_array($block) || ($block['type'] ?? null) === 'pageBreak' || $characters >= self::DOC_CHARACTERS || count($blocks) >= self::DOC_BLOCKS) {
                break;
            }
            if (($block['type'] ?? null) === 'table' && is_array($block['content'] ?? null)) {
                $block['content'] = array_slice($block['content'], 0, self::TABLE_ROWS);
            }
            $blocks[] = $block;
            $characters += self::weight($block);
        }

        return self::thumbnailImages([
            'type' => 'doc',
            'content' => $blocks ?: [['type' => 'paragraph']],
            ...(is_array($content['page'] ?? null) ? ['page' => $content['page']] : []),
        ]);
    }

    /** Characters of text in a block, with an image counting as a few lines. */
    private static function weight(array $node): int
    {
        if (($node['type'] ?? null) === 'text') {
            return mb_strlen((string) ($node['text'] ?? ''));
        }
        if (($node['type'] ?? null) === 'image') {
            return 400;
        }

        return 80 + array_sum(array_map(fn ($child) => is_array($child) ? self::weight($child) : 0, $node['content'] ?? []));
    }

    /** The first slide shown in a slideshow, with the theme and its number. */
    private static function presentation(array $content): ?array
    {
        $slides = array_values(array_filter($content['slides'] ?? [], 'is_array'));
        $index = 0;
        foreach ($slides as $position => $slide) {
            if (! ($slide['hidden'] ?? false)) {
                $index = $position;
                break;
            }
        }
        $slide = $slides[$index] ?? null;
        if (! $slide) {
            return null;
        }
        unset($slide['notes']);
        $numbers = $content['slideNumbers'] ?? null;
        $numbered = is_array($numbers) && ($numbers['on'] ?? false) && ! (($numbers['skipTitle'] ?? false) && ($slide['layout'] ?? null) === 'title');

        return self::thumbnailImages([
            'type' => 'presentation',
            'theme' => (string) ($content['theme'] ?? 'paper'),
            'slide' => $slide,
            'number' => $numbered ? $index + 1 : null,
        ]);
    }

    /**
     * The top-left of the first visible sheet, with what people typed. Formulas are left empty: only the
     * spreadsheet's formula engine works out their values, so the editor and the collaboration server send
     * a preview with them filled in (lib/sheets/preview.ts), which then takes this one's place.
     */
    private static function spreadsheet(array $content): ?array
    {
        $sheets = array_values(array_filter($content['sheets'] ?? [], 'is_array'));
        $sheet = collect($sheets)->first(fn (array $sheet) => ! ($sheet['hidden'] ?? false)) ?? ($sheets[0] ?? null);
        if (! $sheet) {
            return null;
        }

        [$cols, $rows] = [self::sizes($sheet['cols'] ?? [], self::DEFAULT_COL_WIDTH, self::SHEET_COLS, self::SHEET_WIDTH), self::sizes($sheet['rows'] ?? [], self::DEFAULT_ROW_HEIGHT, self::SHEET_ROWS, self::SHEET_HEIGHT)];
        $cells = [];

        foreach ($sheet['cells'] ?? [] as $key => $cell) {
            [$row, $col] = array_map('intval', explode(':', (string) $key) + [1 => -1]);
            if ($row < 0 || $col < 0 || $row >= count($rows) || $col >= count($cols) || ! is_array($cell)) {
                continue;
            }
            $value = (string) ($cell['v'] ?? '');
            $style = array_intersect_key(is_array($cell['st'] ?? null) ? $cell['st'] : [], array_flip(self::SHEET_STYLES));
            $text = str_starts_with($value, '=') ? '' : mb_substr($value, 0, 200);
            if ($text === '' && ! $style) {
                continue;
            }
            $cells[$key] = array_filter([
                't' => $text,
                'st' => $style ?: null,
                'a' => is_numeric($text) ? 'right' : null,
            ], fn ($value) => $value !== null);
        }

        return [
            'type' => 'spreadsheet',
            'cols' => $cols,
            'rows' => $rows,
            'cells' => (object) $cells,
            'merges' => array_values(array_filter($sheet['merges'] ?? [], 'is_string')),
            'computed' => false,
        ];
    }

    /**
     * A spreadsheet preview from the editor or the collaboration server, with the formulas worked out,
     * kept to the shape and size this class makes, or null when it isn't one.
     */
    public static function fromSpreadsheetEditor(mixed $preview): ?array
    {
        if (! is_array($preview) || ($preview['type'] ?? null) !== 'spreadsheet' || ! is_array($preview['cells'] ?? null)) {
            return null;
        }
        $sizes = fn (mixed $sizes, int $most) => array_map(fn ($size) => max(0, min((int) $size, 2000)), array_slice(array_values(array_filter(is_array($sizes) ? $sizes : [], 'is_numeric')), 0, $most));
        [$cols, $rows] = [$sizes($preview['cols'] ?? [], self::SHEET_COLS), $sizes($preview['rows'] ?? [], self::SHEET_ROWS)];
        $cells = [];

        foreach ($preview['cells'] as $key => $cell) {
            if (! is_array($cell) || ! preg_match('/^(\d+):(\d+)$/', (string) $key, $at) || (int) $at[1] >= count($rows) || (int) $at[2] >= count($cols)) {
                continue;
            }
            $style = array_filter(array_intersect_key(is_array($cell['st'] ?? null) ? $cell['st'] : [], array_flip(self::SHEET_STYLES)), 'is_scalar');
            $cells[$key] = array_filter([
                't' => mb_substr((string) (is_scalar($cell['t'] ?? null) ? $cell['t'] : ''), 0, 200),
                'st' => $style ?: null,
                'a' => in_array($cell['a'] ?? null, ['left', 'center', 'right'], true) ? $cell['a'] : null,
                'c' => is_string($cell['c'] ?? null) ? mb_substr($cell['c'], 0, 40) : null,
                'e' => ($cell['e'] ?? false) === true ? true : null,
            ], fn ($value) => $value !== null);
        }

        return [
            'type' => 'spreadsheet',
            'cols' => $cols,
            'rows' => $rows,
            'cells' => (object) $cells,
            'merges' => array_slice(array_values(array_filter($preview['merges'] ?? [], fn ($merge) => is_string($merge) && strlen($merge) <= 20)), 0, 200),
            'computed' => true,
        ];
    }

    /**
     * Widths of the first columns (or heights of the first rows) that fit in the space.
     *
     * @param  array<string, mixed>  $set  sizes set by hand, by index
     * @return list<int>
     */
    private static function sizes(mixed $set, int $default, int $most, int $space): array
    {
        $sizes = [];
        for ($index = 0, $total = 0; $index < $most && $total < $space; $index++) {
            $size = is_array($set) && is_numeric($set[$index] ?? null) ? (int) $set[$index] : $default;
            $sizes[] = max(0, min($size, 2000));
            $total += $sizes[$index];
        }

        return $sizes;
    }

    /** Pictures in a thumbnail come at thumbnail size too, instead of downloading every image whole. */
    private static function thumbnailImages(array $preview): array
    {
        $json = preg_replace_callback(
            '#(?:https?:\\\\?/\\\\?/[^"\\\\]+)?\\\\?/drive\\\\?/items\\\\?/([0-9a-z]{26})\\\\?/download(?:\?inline=1)?#i',
            fn (array $match) => route('drive.items.thumbnail', strtolower($match[1]), false),
            json_encode($preview, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        );

        return json_decode($json, true);
    }
}
