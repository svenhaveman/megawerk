<?php

namespace App\Support\Sheets;

use PhpOffice\PhpSpreadsheet\Cell\Cell;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Cell\DataValidation;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\RichText\RichText;
use PhpOffice\PhpSpreadsheet\Shared\Date;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border as ExcelBorder;
use PhpOffice\PhpSpreadsheet\Style\Conditional;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Style\Font;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use PhpOffice\PhpSpreadsheet\Writer\Ods;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use RuntimeException;

/**
 * Converts between Excel-compatible files (.xlsx, .xls, .ods, .csv) and the
 * MegaWerk spreadsheet JSON: values, formulas, basic formatting, column
 * widths and frozen panes. What MegaWerk has no equivalent for (merged
 * cells, borders, conditional formatting, macros) is left out.
 */
class SpreadsheetFile
{
    /** Keep in step with ROWS, COLS in resources/js/lib/sheets/model.ts. */
    public const ROWS = 5000;

    public const COLS = 52;

    public const MAX_SHEETS = 200;

    private const READERS = ['xlsx' => 'Xlsx', 'xlsm' => 'Xlsx', 'xls' => 'Xls', 'ods' => 'Ods', 'csv' => 'Csv'];

    private const DEFAULT_COL_WIDTH = 100;

    /** Keep in step with FONTS in resources/js/lib/sheets/layout.ts. */
    private const FONTS = ['Arial', 'Courier New', 'Georgia', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

    private const CURRENCIES = ['€' => 'EUR', '$' => 'USD', '£' => 'GBP', '¥' => 'JPY', 'CHF' => 'CHF'];

    /** Excel's validation operators and MegaWerk's conditions. */
    private const OPERATORS = [
        DataValidation::OPERATOR_BETWEEN => 'between',
        DataValidation::OPERATOR_NOTBETWEEN => 'notBetween',
        DataValidation::OPERATOR_EQUAL => 'eq',
        DataValidation::OPERATOR_NOTEQUAL => 'neq',
        DataValidation::OPERATOR_GREATERTHAN => 'gt',
        DataValidation::OPERATOR_GREATERTHANOREQUAL => 'gte',
        DataValidation::OPERATOR_LESSTHAN => 'lt',
        DataValidation::OPERATOR_LESSTHANOREQUAL => 'lte',
    ];

    /** Number conditions as their date names. */
    private const DATE_CONDITIONS = ['gt' => 'after', 'gte' => 'onOrAfter', 'lt' => 'before', 'lte' => 'onOrBefore'];

    private const BORDER_STYLES = [
        'thin' => ExcelBorder::BORDER_THIN,
        'medium' => ExcelBorder::BORDER_MEDIUM,
        'thick' => ExcelBorder::BORDER_THICK,
        'dashed' => ExcelBorder::BORDER_DASHED,
        'dotted' => ExcelBorder::BORDER_DOTTED,
        'double' => ExcelBorder::BORDER_DOUBLE,
    ];

    /** Excel measures columns in characters; this is how wide one is in pixels. */
    private const PIXELS_PER_CHAR = 7;

    public static function canImport(string $name): bool
    {
        return array_key_exists(strtolower(pathinfo($name, PATHINFO_EXTENSION)), self::READERS);
    }

    /**
     * @return array{content: array<string, mixed>, truncated: bool}
     */
    public static function import(string $path): array
    {
        $reader = IOFactory::createReader(self::READERS[strtolower(pathinfo($path, PATHINFO_EXTENSION))] ?? 'Csv');
        // Read only what the extension promises, never a sniffed guess.
        if (! $reader->canRead($path)) {
            throw new RuntimeException('Not a readable spreadsheet.');
        }
        $book = $reader->load($path);
        $truncated = $book->getSheetCount() > self::MAX_SHEETS;
        $sheets = [];

        foreach (array_slice($book->getAllSheets(), 0, self::MAX_SHEETS) as $index => $worksheet) {
            [$sheet, $cut] = self::readSheet($worksheet, 's'.($index + 1));
            $sheets[] = $sheet;
            $truncated = $truncated || $cut;
        }

        $book->disconnectWorksheets();

        return ['content' => ['type' => 'spreadsheet', 'sheets' => $sheets], 'truncated' => $truncated];
    }

    /** @param array<string, mixed> $content */
    public static function export(array $content, string $path, string $format = 'xlsx'): void
    {
        $book = self::book($content);

        if ($book->getSheetCount() === 0) {
            $book->createSheet();
        }
        // Excel opens on a visible sheet, and needs at least one.
        $visible = 0;
        foreach ($book->getAllSheets() as $index => $worksheet) {
            if ($worksheet->getSheetState() === Worksheet::SHEETSTATE_VISIBLE) {
                $visible = $index;
                break;
            }
        }
        $book->getSheet($visible)->setSheetState(Worksheet::SHEETSTATE_VISIBLE);
        $book->setActiveSheetIndex($visible);

        $writer = $format === 'ods' ? new Ods($book) : new Xlsx($book);
        // MegaWerk recalculates on open, and so do Excel and LibreOffice; don't evaluate here.
        $writer->setPreCalculateFormulas(false);
        $writer->save($path);
        $book->disconnectWorksheets();
    }

    /** @return array{0: array<string, mixed>, 1: bool} */
    private static function readSheet(Worksheet $worksheet, string $id): array
    {
        $cells = [];
        $truncated = false;

        foreach ($worksheet->getCoordinates() as $coordinate) {
            [$colLetters, $rowNumber] = Coordinate::coordinateFromString($coordinate);
            $row = (int) $rowNumber - 1;
            $col = Coordinate::columnIndexFromString($colLetters) - 1;
            $cell = $worksheet->getCell($coordinate);

            if ($row >= self::ROWS || $col >= self::COLS) {
                $truncated = $truncated || $cell->getValue() !== null;

                continue;
            }

            $converted = self::readCell($cell);
            if ($converted !== null) {
                $cells["{$row}:{$col}"] = $converted;
            }
        }

        $cols = [];
        foreach ($worksheet->getColumnDimensions() as $letters => $dimension) {
            $col = Coordinate::columnIndexFromString($letters) - 1;
            $width = $dimension->getWidth();
            if ($col < self::COLS && $width > 0) {
                $pixels = (int) round($width * self::PIXELS_PER_CHAR + 5);
                if ($pixels !== self::DEFAULT_COL_WIDTH) {
                    $cols[(string) $col] = max(20, min(1000, $pixels));
                }
            }
        }

        $rows = [];
        foreach ($worksheet->getRowDimensions() as $number => $dimension) {
            // -1 means the default height.
            if ($number <= self::ROWS && $dimension->getRowHeight() > 0) {
                $rows[(string) ($number - 1)] = max(8, min(1000, (int) round($dimension->getRowHeight() * 4 / 3)));
            }
        }

        [$frozenRows, $frozenCols] = [0, 0];
        if ($pane = $worksheet->getFreezePane()) {
            [$paneCol, $paneRow] = Coordinate::coordinateFromString($pane);
            $frozenRows = min(10, (int) $paneRow - 1);
            $frozenCols = min(10, Coordinate::columnIndexFromString($paneCol) - 1);
        }

        return [[
            'id' => $id,
            'name' => mb_substr($worksheet->getTitle(), 0, 100),
            'cells' => (object) $cells,
            'cols' => (object) $cols,
            'rows' => (object) $rows,
            'dv' => self::readValidation($worksheet),
            'cf' => self::readConditional($worksheet),
            'color' => $worksheet->isTabColorSet() ? self::hex($worksheet->getTabColor()->getRGB()) : null,
            'hidden' => $worksheet->getSheetState() !== Worksheet::SHEETSTATE_VISIBLE,
            'merges' => array_values(array_filter(
                array_keys($worksheet->getMergeCells()),
                fn (string $range) => self::withinGrid($range),
            )),
            'frozenRows' => $frozenRows,
            'frozenCols' => $frozenCols,
        ], $truncated];
    }

    /** @return array{v: string, st?: array<string, mixed>}|null */
    private static function readCell(Cell $cell): ?array
    {
        $raw = $cell->getValue();
        $style = $cell->getStyle();
        $format = $style->getNumberFormat()->getFormatCode();
        $st = [];

        $font = $style->getFont();
        if ($font->getBold()) {
            $st['b'] = true;
        }
        if ($font->getItalic()) {
            $st['i'] = true;
        }
        if ($font->getStrikethrough()) {
            $st['s'] = true;
        }
        $color = self::hex($font->getColor()->getRGB());
        if ($color !== null && $color !== '#000000') {
            $st['color'] = $color;
        }
        if ($style->getFill()->getFillType() === Fill::FILL_SOLID) {
            $bg = self::hex($style->getFill()->getStartColor()->getRGB());
            if ($bg !== null && $bg !== '#ffffff') {
                $st['bg'] = $bg;
            }
        }
        if ($font->getUnderline() !== Font::UNDERLINE_NONE && $font->getUnderline() !== null) {
            $st['u'] = true;
        }
        // Excel's default is Calibri 11; MegaWerk's is Arial 10, so only other fonts and sizes carry over.
        if (in_array($font->getName(), self::FONTS, true) && $font->getName() !== 'Arial') {
            $st['font'] = $font->getName();
        }
        $size = (int) round((float) $font->getSize());
        if ($size > 0 && ! in_array($size, [10, 11], true)) {
            $st['size'] = $size;
        }
        $alignment = $style->getAlignment();
        $align = $alignment->getHorizontal();
        if (in_array($align, [Alignment::HORIZONTAL_LEFT, Alignment::HORIZONTAL_CENTER, Alignment::HORIZONTAL_RIGHT], true)) {
            $st['align'] = $align;
        }
        $valign = match ($alignment->getVertical()) {
            Alignment::VERTICAL_TOP => 'top',
            Alignment::VERTICAL_CENTER => 'middle',
            default => null,
        };
        if ($valign) {
            $st['valign'] = $valign;
        }
        if ($alignment->getWrapText()) {
            $st['wrap'] = 'wrap';
        }
        $rotation = (int) $alignment->getTextRotation();
        if ($rotation === Alignment::TEXTROTATION_STACK_PHPSPREADSHEET) {
            $st['rot'] = 'stack';
        } elseif ($rotation !== 0 && abs($rotation) <= 90) {
            $st['rot'] = $rotation;
        }
        $borders = $style->getBorders();
        $bd = array_filter([
            't' => self::readBorder($borders->getTop()),
            'r' => self::readBorder($borders->getRight()),
            'b' => self::readBorder($borders->getBottom()),
            'l' => self::readBorder($borders->getLeft()),
        ]);
        if ($bd) {
            $st['bd'] = $bd;
        }

        if ($raw instanceof RichText) {
            $raw = $raw->getPlainText();
        }

        if (is_string($raw) && str_starts_with($raw, '=') && $cell->getDataType() === DataType::TYPE_FORMULA) {
            // Excel prefixes functions added after 2007; MegaWerk knows them by their plain names.
            $value = preg_replace('/_xl(?:fn|ws)\./i', '', $raw);
            self::numberStyle($format, $st);
        } elseif (is_bool($raw)) {
            $value = $raw ? 'TRUE' : 'FALSE';
        } elseif (is_int($raw) || is_float($raw)) {
            $value = self::readNumber($raw, $format, $st);
        } else {
            $value = (string) $raw;
            if ($format === NumberFormat::FORMAT_TEXT && $value !== '') {
                $st['fmt'] = 'text';
            }
        }

        if ($value === '' && $st === []) {
            return null;
        }

        return $st === [] ? ['v' => $value] : ['v' => $value, 'st' => $st];
    }

    /** @param array<string, mixed> $st */
    private static function readNumber(int|float $number, string $format, array &$st): string
    {
        if (Date::isDateTimeFormatCode($format)) {
            // Excel's built-in short date follows the reader's locale; any other date format is kept as a pattern.
            if ($format !== NumberFormat::FORMAT_DATE_XLSX14) {
                $st['fmt'] = 'custom';
                $st['pat'] = self::pattern($format);
            }
            $date = Date::excelToDateTimeObject($number);
            $hasTime = fmod((float) $number, 1.0) !== 0.0;

            return $number < 1 ? $date->format('H:i:s') : $date->format($hasTime ? 'Y-m-d H:i' : 'Y-m-d');
        }

        self::numberStyle($format, $st);

        // Numbers are stored as typed text; avoid "1.0E-5" and float noise.
        return is_int($number) ? (string) $number : rtrim(rtrim(sprintf('%.15F', $number), '0'), '.');
    }

    /** Map an Excel number format onto MegaWerk's few formats. @param array<string, mixed> $st */
    private static function numberStyle(string $format, array &$st): void
    {
        if ($format === NumberFormat::FORMAT_GENERAL || $format === '' || Date::isDateTimeFormatCode($format)) {
            return;
        }

        $section = explode(';', $format)[0];
        preg_match('/\.(0+)/', $section, $decimals);
        $dp = isset($decimals[1]) ? strlen($decimals[1]) : 0;

        if ($format === NumberFormat::FORMAT_TEXT) {
            $st['fmt'] = 'text';
        } elseif (str_contains($format, ';') || preg_match('/\[(?!\$)/', $format)) {
            // Separate negative or zero sections, or colours: only a pattern keeps those.
            $st['fmt'] = 'custom';
            $st['pat'] = self::pattern($format);
        } elseif (str_contains($section, '%')) {
            $st['fmt'] = 'percent';
            $st['dp'] = $dp;
        } elseif (preg_match('/^[^0#]*([€$£¥]|CHF)[^0#]*[#,0.]+$|^[#,0.]+[^0#]*([€$£¥]|CHF)[^0#]*$/u', self::pattern($section), $symbol)) {
            $st['fmt'] = 'currency';
            $st['cur'] = self::CURRENCIES[$symbol[1] ?: $symbol[2]] ?? 'EUR';
            $st['dp'] = $dp;
        } elseif (preg_match('/^[#,0.]+$/', $section)) {
            $st['fmt'] = str_contains($section, ',') ? 'number' : 'auto';
            $st['dp'] = $dp;
        } else {
            $st['fmt'] = 'custom';
            $st['pat'] = self::pattern($format);
        }
    }

    /** Excel writes currency and locale as [$€-2] or [$-409]; MegaWerk's patterns quote the symbol instead. */
    private static function pattern(string $format): string
    {
        return mb_substr(preg_replace_callback('/\[\$([^\]-]*)(?:-[^\]]*)?\]/u', fn ($match) => $match[1] === '' ? '' : '"'.$match[1].'"', $format), 0, 200);
    }

    /** @return array{s: string, c: string}|null */
    private static function readBorder(ExcelBorder $border): ?array
    {
        $style = match ($border->getBorderStyle()) {
            ExcelBorder::BORDER_THIN, ExcelBorder::BORDER_HAIR => 'thin',
            ExcelBorder::BORDER_MEDIUM => 'medium',
            ExcelBorder::BORDER_THICK => 'thick',
            ExcelBorder::BORDER_DOTTED => 'dotted',
            ExcelBorder::BORDER_DOUBLE => 'double',
            ExcelBorder::BORDER_NONE, ExcelBorder::BORDER_OMIT => null,
            default => 'dashed',
        };

        return $style ? ['s' => $style, 'c' => self::hex($border->getColor()->getRGB()) ?? '#000000'] : null;
    }

    /**
     * Excel's data validation as MegaWerk rules: lists become dropdowns, whole
     * and decimal numbers number rules, dates date rules, custom formulas stay.
     *
     * @return array<int, array<string, mixed>>
     */
    private static function readValidation(Worksheet $worksheet): array
    {
        $rules = [];
        foreach ($worksheet->getDataValidationCollection() as $ranges => $validation) {
            $type = $validation->getType();
            $condition = self::OPERATORS[$validation->getOperator() ?: DataValidation::OPERATOR_BETWEEN] ?? 'between';
            $values = array_values(array_filter([$validation->getFormula1(), $validation->getFormula2()], fn ($value) => $value !== ''));
            $asValue = fn (string $value) => is_numeric($value) ? $value : '='.$value;

            $rule = match ($type) {
                DataValidation::TYPE_LIST => str_starts_with($values[0] ?? '', '"')
                    ? ['type' => 'list', 'values' => array_map('trim', explode(',', trim($values[0], '"')))]
                    : ['type' => 'listRange', 'values' => [str_replace('$', '', $values[0] ?? '')]],
                DataValidation::TYPE_WHOLE, DataValidation::TYPE_DECIMAL => ['type' => 'number', 'condition' => $condition, 'values' => array_map($asValue, $values)],
                DataValidation::TYPE_DATE => ['type' => 'date', 'condition' => self::DATE_CONDITIONS[$condition] ?? $condition, 'values' => array_map(
                    fn ($value) => is_numeric($value) ? Date::excelToDateTimeObject((float) $value)->format('Y-m-d') : '='.$value,
                    $values,
                )],
                DataValidation::TYPE_CUSTOM => ['type' => 'formula', 'values' => ['='.($values[0] ?? 'TRUE')]],
                default => null,
            };
            if ($rule === null) {
                continue;
            }

            $help = $validation->getShowInputMessage() ? trim($validation->getPrompt()) : '';
            foreach (explode(' ', (string) $ranges) as $range) {
                [$start, $end] = array_pad(explode(':', $range), 2, null);
                [$startCol, $startRow] = Coordinate::coordinateFromString($start);
                if ((int) $startRow > self::ROWS || Coordinate::columnIndexFromString($startCol) > self::COLS) {
                    continue;
                }
                $end ??= $start;
                [$endCol, $endRow] = Coordinate::coordinateFromString($end);
                $endCol = Coordinate::stringFromColumnIndex(min(self::COLS, Coordinate::columnIndexFromString($endCol)));
                $rules[] = [
                    'id' => 'dv'.(count($rules) + 1),
                    'range' => "{$start}:{$endCol}".min(self::ROWS, (int) $endRow),
                    ...$rule,
                    'strict' => $validation->getShowErrorMessage() && $validation->getErrorStyle() === DataValidation::STYLE_STOP,
                    ...($help !== '' ? ['help' => mb_substr($help, 0, 500)] : []),
                ];
            }
        }

        return $rules;
    }

    /** MegaWerk's number conditions and Excel's cellIs operators. */
    private const CELL_IS = [
        'gt' => Conditional::OPERATOR_GREATERTHAN,
        'gte' => Conditional::OPERATOR_GREATERTHANOREQUAL,
        'lt' => Conditional::OPERATOR_LESSTHAN,
        'lte' => Conditional::OPERATOR_LESSTHANOREQUAL,
        'eq' => Conditional::OPERATOR_EQUAL,
        'neq' => Conditional::OPERATOR_NOTEQUAL,
        'between' => Conditional::OPERATOR_BETWEEN,
        'notBetween' => Conditional::OPERATOR_NOTBETWEEN,
    ];

    /** Text conditions and Excel's condition types. */
    private const TEXT_CONDITIONS = [
        'textContains' => [Conditional::CONDITION_CONTAINSTEXT, Conditional::OPERATOR_CONTAINSTEXT],
        'textNotContains' => [Conditional::CONDITION_NOTCONTAINSTEXT, Conditional::OPERATOR_NOTCONTAINS],
        'textStarts' => [Conditional::CONDITION_BEGINSWITH, Conditional::OPERATOR_BEGINSWITH],
        'textEnds' => [Conditional::CONDITION_ENDSWITH, Conditional::OPERATOR_ENDSWITH],
    ];

    /**
     * Excel's single-colour conditional formats as MegaWerk rules; colour
     * scales, data bars and icon sets are left out.
     *
     * @return array<int, array<string, mixed>>
     */
    private static function readConditional(Worksheet $worksheet): array
    {
        $rules = [];
        foreach ($worksheet->getConditionalStylesCollection() as $ranges => $conditionals) {
            foreach ($conditionals as $conditional) {
                $type = $conditional->getConditionType();
                $values = array_map(fn ($value) => trim((string) $value, '"'), $conditional->getConditions());
                $condition = match (true) {
                    $type === Conditional::CONDITION_CELLIS => array_search($conditional->getOperatorType(), self::CELL_IS, true) ?: null,
                    $type === Conditional::CONDITION_CONTAINSBLANKS => 'empty',
                    $type === Conditional::CONDITION_NOTCONTAINSBLANKS => 'notEmpty',
                    $type === Conditional::CONDITION_EXPRESSION => 'formula',
                    default => collect(self::TEXT_CONDITIONS)->search(fn ($pair) => $pair[0] === $type) ?: null,
                };
                if ($condition === null) {
                    continue;
                }
                if (isset(self::TEXT_CONDITIONS[$condition])) {
                    $values = [$conditional->getText()];
                } elseif ($condition === 'formula') {
                    $values = ['='.($values[0] ?? 'TRUE')];
                } elseif (in_array($condition, ['empty', 'notEmpty'], true)) {
                    $values = [];
                }

                $style = $conditional->getStyle();
                $look = array_filter([
                    'b' => $style->getFont()->getBold() ?: null,
                    'i' => $style->getFont()->getItalic() ?: null,
                    's' => $style->getFont()->getStrikethrough() ?: null,
                    'u' => $style->getFont()->getUnderline() && $style->getFont()->getUnderline() !== Font::UNDERLINE_NONE ? true : null,
                    'color' => self::hex($style->getFont()->getColor()->getRGB()),
                    'bg' => $style->getFill()->getFillType() ? self::hex($style->getFill()->getEndColor()->getRGB() ?: $style->getFill()->getStartColor()->getRGB()) : null,
                ]);
                foreach (explode(' ', (string) $ranges) as $range) {
                    if (! self::withinGrid($range)) {
                        continue;
                    }
                    $rules[] = [
                        'id' => 'cf'.(count($rules) + 1),
                        'range' => str_contains($range, ':') ? $range : "{$range}:{$range}",
                        'kind' => 'single',
                        'condition' => $condition,
                        'values' => array_values($values),
                        'style' => (object) $look,
                    ];
                }
            }
        }

        return $rules;
    }

    /** @param array<int, mixed> $rules */
    private static function writeConditional(Worksheet $worksheet, array $rules): void
    {
        $byRange = [];
        foreach ($rules as $rule) {
            if (! is_array($rule) || ($rule['kind'] ?? null) !== 'single' || ! preg_match('/^[A-Z]{1,3}\d+(:[A-Z]{1,3}\d+)?$/', (string) ($rule['range'] ?? ''))) {
                continue;
            }
            $condition = (string) ($rule['condition'] ?? '');
            $values = array_values(array_map('strval', $rule['values'] ?? []));
            $literal = fn (string $value) => str_starts_with($value, '=') ? substr($value, 1) : (is_numeric($value) ? $value : '"'.str_replace('"', '""', $value).'"');
            $conditional = new Conditional;

            if (isset(self::CELL_IS[$condition])) {
                $conditional->setConditionType(Conditional::CONDITION_CELLIS)->setOperatorType(self::CELL_IS[$condition])
                    ->setConditions(array_map($literal, array_slice($values, 0, $condition === 'between' || $condition === 'notBetween' ? 2 : 1)));
            } elseif ($condition === 'textIs') {
                $conditional->setConditionType(Conditional::CONDITION_CELLIS)->setOperatorType(Conditional::OPERATOR_EQUAL)->setConditions([$literal($values[0] ?? '')]);
            } elseif (isset(self::TEXT_CONDITIONS[$condition])) {
                [$type, $operator] = self::TEXT_CONDITIONS[$condition];
                $conditional->setConditionType($type)->setOperatorType($operator)->setText($values[0] ?? '');
            } elseif ($condition === 'empty' || $condition === 'notEmpty') {
                $conditional->setConditionType($condition === 'empty' ? Conditional::CONDITION_CONTAINSBLANKS : Conditional::CONDITION_NOTCONTAINSBLANKS);
            } elseif ($condition === 'formula') {
                $conditional->setConditionType(Conditional::CONDITION_EXPRESSION)->setConditions([$literal($values[0] ?? 'TRUE')]);
            } else {
                continue;
            }

            $look = (array) ($rule['style'] ?? []);
            $font = $conditional->getStyle()->getFont();
            $font->setBold(! empty($look['b']))->setItalic(! empty($look['i']))->setStrikethrough(! empty($look['s']));
            if (! empty($look['u'])) {
                $font->setUnderline(Font::UNDERLINE_SINGLE);
            }
            if (isset($look['color']) && preg_match('/^#[0-9a-f]{6}$/i', $look['color'])) {
                $font->getColor()->setRGB(substr($look['color'], 1));
            }
            if (isset($look['bg']) && preg_match('/^#[0-9a-f]{6}$/i', $look['bg'])) {
                $conditional->getStyle()->getFill()->setFillType(Fill::FILL_SOLID)->getEndColor()->setRGB(substr($look['bg'], 1));
            }
            $byRange[$rule['range']][] = $conditional;
        }
        foreach ($byRange as $range => $conditionals) {
            $worksheet->setConditionalStyles($range, $conditionals);
        }
    }

    /** @param array<int, mixed> $rules */
    private static function writeValidation(Worksheet $worksheet, array $rules): void
    {
        foreach ($rules as $rule) {
            if (! is_array($rule) || ! preg_match('/^[A-Z]{1,3}\d+(:[A-Z]{1,3}\d+)?$/', (string) ($rule['range'] ?? ''))) {
                continue;
            }
            $values = array_values(array_map('strval', $rule['values'] ?? []));
            $formula = fn (?string $value) => $value === null || $value === '' ? '' : (str_starts_with($value, '=') ? substr($value, 1) : $value);
            $validation = new DataValidation;
            // Date conditions (after, before…) are Excel's number operators.
            $condition = (string) ($rule['condition'] ?? 'between');
            $condition = array_search($condition, self::DATE_CONDITIONS, true) ?: $condition;
            $operator = array_search($condition, self::OPERATORS, true) ?: DataValidation::OPERATOR_BETWEEN;

            switch ($rule['type'] ?? null) {
                case 'list':
                    $validation->setType(DataValidation::TYPE_LIST)->setFormula1('"'.str_replace('"', '', implode(',', $values)).'"');
                    break;
                case 'listRange':
                    $validation->setType(DataValidation::TYPE_LIST)->setFormula1($values[0] ?? '');
                    break;
                case 'checkbox':
                    // Excel has no checkbox here; a list of the two values keeps the data valid.
                    $validation->setType(DataValidation::TYPE_LIST)->setFormula1('"'.($values[0] ?? 'TRUE').','.($values[1] ?? 'FALSE').'"');
                    break;
                case 'number':
                    $validation->setType(DataValidation::TYPE_DECIMAL)->setOperator($operator)
                        ->setFormula1($formula($values[0] ?? ''))->setFormula2($formula($values[1] ?? ''));
                    break;
                case 'date':
                    $date = fn (?string $value) => $value !== null && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) ? (string) Date::stringToExcel($value) : $formula($value);
                    if ($condition === 'valid') {
                        $validation->setType(DataValidation::TYPE_DATE)->setOperator(DataValidation::OPERATOR_GREATERTHAN)->setFormula1('0');
                    } else {
                        $validation->setType(DataValidation::TYPE_DATE)->setOperator($operator)
                            ->setFormula1($date($values[0] ?? null))->setFormula2($date($values[1] ?? null));
                    }
                    break;
                case 'formula':
                    $validation->setType(DataValidation::TYPE_CUSTOM)->setFormula1($formula($values[0] ?? 'TRUE'));
                    break;
                default:
                    continue 2;
            }

            $validation->setAllowBlank(true)->setShowDropDown(in_array($rule['type'], ['list', 'listRange', 'checkbox'], true))
                ->setShowErrorMessage(true)
                ->setErrorStyle(! empty($rule['strict']) ? DataValidation::STYLE_STOP : DataValidation::STYLE_WARNING);
            if (! empty($rule['help'])) {
                $validation->setShowInputMessage(true)->setPrompt(mb_substr((string) $rule['help'], 0, 255));
            }
            $worksheet->setDataValidation($rule['range'], $validation);
        }
    }

    /**
     * The spreadsheet as a PhpSpreadsheet workbook, one worksheet per sheet in the same order: for exporting, and,
     * with values only (no formatting, which is slow to build), for working out formulas on the server (the AI
     * assistants' text, see Mcp\DocumentText).
     *
     * @param  array<string, mixed>  $content
     */
    public static function book(array $content, bool $valuesOnly = false): Spreadsheet
    {
        $book = new Spreadsheet;
        $book->removeSheetByIndex(0);

        foreach (array_filter($content['sheets'] ?? [], 'is_array') as $sheet) {
            $worksheet = new Worksheet($book, mb_substr($sheet['name'] ?? 'Sheet', 0, Worksheet::SHEET_TITLE_MAXIMUM_LENGTH));
            $book->addSheet($worksheet);
            $valuesOnly ? self::writeValues($worksheet, $sheet) : self::writeSheet($worksheet, $sheet);
        }

        return $book;
    }

    /** @param array<string, mixed> $sheet */
    private static function writeValues(Worksheet $worksheet, array $sheet): void
    {
        foreach ($sheet['cells'] ?? [] as $key => $cell) {
            [$row, $col] = array_map('intval', explode(':', (string) $key) + [1 => 0]);
            if ($row >= 0 && $col >= 0 && $row < self::ROWS && $col < self::COLS && is_array($cell)) {
                self::writeValue($worksheet->getCell(Coordinate::stringFromColumnIndex($col + 1).($row + 1)), (string) ($cell['v'] ?? ''), is_array($cell['st'] ?? null) ? $cell['st'] : []);
            }
        }
    }

    /** Whether a range such as "B2:D5" starts inside MegaWerk's grid. */
    private static function withinGrid(string $range): bool
    {
        [$col, $row] = Coordinate::coordinateFromString(explode(':', $range)[0]);

        return (int) $row <= self::ROWS && Coordinate::columnIndexFromString($col) <= self::COLS;
    }

    private static function hex(string $rgb): ?string
    {
        return preg_match('/^[0-9A-Fa-f]{6}$/', $rgb) ? '#'.strtolower($rgb) : null;
    }

    /** @param array<string, mixed> $sheet */
    private static function writeSheet(Worksheet $worksheet, array $sheet): void
    {
        foreach ($sheet['cells'] ?? [] as $key => $cell) {
            [$row, $col] = array_map('intval', explode(':', (string) $key) + [1 => 0]);
            if ($row < 0 || $col < 0 || $row >= self::ROWS || $col >= self::COLS) {
                continue;
            }

            $coordinate = Coordinate::stringFromColumnIndex($col + 1).($row + 1);
            $value = (string) ($cell['v'] ?? '');
            $st = $cell['st'] ?? [];
            self::writeValue($worksheet->getCell($coordinate), $value, $st);
            self::writeStyle($worksheet, $coordinate, $st, $value);
        }

        foreach ($sheet['cols'] ?? [] as $col => $width) {
            if ((int) $col < self::COLS && is_numeric($width)) {
                $worksheet->getColumnDimensionByColumn((int) $col + 1)->setWidth(max(1, ($width - 5) / self::PIXELS_PER_CHAR));
            }
        }

        foreach ($sheet['rows'] ?? [] as $row => $height) {
            if ((int) $row < self::ROWS && is_numeric($height)) {
                $worksheet->getRowDimension((int) $row + 1)->setRowHeight($height * 3 / 4);
            }
        }

        $frozenRows = (int) ($sheet['frozenRows'] ?? 0);
        $frozenCols = (int) ($sheet['frozenCols'] ?? 0);
        if ($frozenRows > 0 || $frozenCols > 0) {
            $worksheet->freezePane(Coordinate::stringFromColumnIndex($frozenCols + 1).($frozenRows + 1));
        }

        self::writeValidation($worksheet, $sheet['dv'] ?? []);
        self::writeConditional($worksheet, $sheet['cf'] ?? []);

        if (is_string($sheet['color'] ?? null) && preg_match('/^#[0-9a-f]{6}$/i', $sheet['color'])) {
            $worksheet->getTabColor()->setRGB(substr($sheet['color'], 1));
        }
        foreach ($sheet['merges'] ?? [] as $merge) {
            if (is_string($merge) && preg_match('/^[A-Z]{1,3}\d+:[A-Z]{1,3}\d+$/', $merge)) {
                $worksheet->mergeCells($merge);
            }
        }
        if (! empty($sheet['hidden'])) {
            $worksheet->setSheetState(Worksheet::SHEETSTATE_HIDDEN);
        }

        $filter = $sheet['filter'] ?? null;
        if (is_array($filter) && isset($filter['top'], $filter['left'], $filter['bottom'], $filter['right'])) {
            $worksheet->setAutoFilter(
                Coordinate::stringFromColumnIndex($filter['left'] + 1).($filter['top'] + 1).':'.
                Coordinate::stringFromColumnIndex($filter['right'] + 1).($filter['bottom'] + 1)
            );
        }
    }

    /** @param array<string, mixed> $st */
    private static function writeValue(Cell $cell, string $value, array $st): void
    {
        $text = ($st['fmt'] ?? null) === 'text';

        if ($value === '') {
            return;
        }
        if (! $text && str_starts_with($value, '=') && strlen($value) > 1) {
            $cell->setValueExplicit($value, DataType::TYPE_FORMULA);
        } elseif (! $text && is_numeric($value)) {
            $cell->setValueExplicit($value + 0, DataType::TYPE_NUMERIC);
        } elseif (! $text && in_array(strtoupper($value), ['TRUE', 'FALSE'], true)) {
            $cell->setValueExplicit(strtoupper($value) === 'TRUE', DataType::TYPE_BOOL);
        } elseif (! $text && preg_match('/^(\d{4})-(\d{2})-(\d{2})(?: (\d{1,2}):(\d{2}))?$/', $value, $date) && checkdate((int) $date[2], (int) $date[3], (int) $date[1])) {
            $cell->setValueExplicit(Date::stringToExcel($value), DataType::TYPE_NUMERIC);
        } else {
            $cell->setValueExplicit($value, DataType::TYPE_STRING);
        }
    }

    /** @param array<string, mixed> $st */
    private static function writeStyle(Worksheet $worksheet, string $coordinate, array $st, string $value): void
    {
        $style = $worksheet->getStyle($coordinate);
        $font = $style->getFont();

        if (! empty($st['b'])) {
            $font->setBold(true);
        }
        if (! empty($st['i'])) {
            $font->setItalic(true);
        }
        if (! empty($st['s'])) {
            $font->setStrikethrough(true);
        }
        if (isset($st['color']) && preg_match('/^#[0-9a-f]{6}$/i', $st['color'])) {
            $font->getColor()->setRGB(substr($st['color'], 1));
        }
        if (isset($st['bg']) && preg_match('/^#[0-9a-f]{6}$/i', $st['bg'])) {
            $style->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB(substr($st['bg'], 1));
        }
        if (in_array($st['align'] ?? null, ['left', 'center', 'right'], true)) {
            $style->getAlignment()->setHorizontal($st['align']);
        }
        if (! empty($st['u'])) {
            $font->setUnderline(Font::UNDERLINE_SINGLE);
        }
        if (in_array($st['font'] ?? null, self::FONTS, true)) {
            $font->setName($st['font']);
        }
        if (isset($st['size']) && is_numeric($st['size'])) {
            $font->setSize(max(1, min(400, (int) $st['size'])));
        }
        $style->getAlignment()->setVertical(match ($st['valign'] ?? null) {
            'top' => Alignment::VERTICAL_TOP,
            'middle' => Alignment::VERTICAL_CENTER,
            default => Alignment::VERTICAL_BOTTOM,
        });
        if (($st['wrap'] ?? null) === 'wrap') {
            $style->getAlignment()->setWrapText(true);
        }
        if (($st['rot'] ?? null) === 'stack') {
            $style->getAlignment()->setTextRotation(Alignment::TEXTROTATION_STACK_PHPSPREADSHEET);
        } elseif (is_numeric($st['rot'] ?? null)) {
            $style->getAlignment()->setTextRotation(max(-90, min(90, (int) $st['rot'])));
        }
        foreach (['t' => 'getTop', 'r' => 'getRight', 'b' => 'getBottom', 'l' => 'getLeft'] as $side => $getter) {
            $border = $st['bd'][$side] ?? null;
            if (is_array($border) && isset(self::BORDER_STYLES[$border['s'] ?? ''])) {
                $style->getBorders()->{$getter}()->setBorderStyle(self::BORDER_STYLES[$border['s']])
                    ->getColor()->setRGB(preg_match('/^#[0-9a-f]{6}$/i', $border['c'] ?? '') ? substr($border['c'], 1) : '000000');
            }
        }

        $dp = max(0, min(10, (int) ($st['dp'] ?? 2)));
        $decimals = $dp > 0 ? '.'.str_repeat('0', $dp) : '';
        $symbol = array_search($st['cur'] ?? 'EUR', self::CURRENCIES, true) ?: '€';
        $format = match ($st['fmt'] ?? null) {
            'number' => '#,##0'.$decimals,
            'currency' => '"'.$symbol.'"#,##0'.$decimals,
            'percent' => '0'.$decimals.'%',
            'scientific' => '0'.$decimals.'E+00',
            'date' => 'yyyy-mm-dd',
            'time' => 'h:mm:ss AM/PM',
            'datetime' => 'yyyy-mm-dd h:mm:ss',
            'duration' => '[h]:mm:ss',
            'custom' => is_string($st['pat'] ?? null) && $st['pat'] !== '' ? $st['pat'] : null,
            'text' => NumberFormat::FORMAT_TEXT,
            default => isset($st['dp']) ? '0'.$decimals : null,
        };

        if ($format === null && preg_match('/^\d{4}-\d{2}-\d{2}( \d{1,2}:\d{2})?$/', $value, $time)) {
            $format = isset($time[1]) ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd';
        }
        if ($format !== null) {
            $style->getNumberFormat()->setFormatCode($format);
        }
    }
}
