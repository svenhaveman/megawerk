import { chartRangeName, parseChartRange, shiftRangeText } from '@/lib/sheets/charts';
import { shiftCommentCells } from '@/lib/sheets/comments';
import { type FormulaEngine } from '@/lib/sheets/engine';
import { filterOf, shiftFilter, viewsOf } from '@/lib/sheets/filter';
import {
    type Border,
    type Cell,
    cellKey,
    cellsOf,
    type CellStyle,
    chartsOf,
    COLS,
    colsOf,
    createSheet,
    parseKey,
    ROWS,
    rowsOf,
    sheetJSON,
    sheetsOf,
    sizeOf,
} from '@/lib/sheets/model';
import { adjustForStructure, type Axis, renameSheetInFormula, shiftFormula } from '@/lib/sheets/references';
import { type Pos, type Range } from '@/lib/sheets/selection';
import type * as Y from 'yjs';

/** Origin of this person's own changes; the undo manager tracks only these. */
export const LOCAL = Symbol('local');

const inRange = ({ row, col }: Pos, range: Range) => row >= range.top && row <= range.bottom && col >= range.left && col <= range.right;

/** Drop empty style keys so cells don't keep `{ b: false }` around. */
function cleanStyle(style: CellStyle): CellStyle | undefined {
    const kept = Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined && value !== false && value !== null));
    return Object.keys(kept).length ? (kept as CellStyle) : undefined;
}

function put(cells: Y.Map<Cell>, key: string, value: string, style: CellStyle | undefined): void {
    const st = style && cleanStyle(style);
    if (value === '' && !st) cells.delete(key);
    else cells.set(key, st ? { v: value, st } : { v: value });
}

export function setRaw(sheet: Y.Map<unknown>, { row, col }: Pos, value: string): void {
    const cells = cellsOf(sheet);
    const key = cellKey(row, col);
    put(cells, key, value, cells.get(key)?.st);
}

export function clearRange(sheet: Y.Map<unknown>, range: Range): void {
    const cells = cellsOf(sheet);
    for (const [key, cell] of [...cells.entries()]) {
        if (inRange(parseKey(key), range)) put(cells, key, '', cell.st);
    }
}

export function applyStyle(sheet: Y.Map<unknown>, range: Range, patch: Partial<CellStyle>): void {
    const cells = cellsOf(sheet);
    for (let row = range.top; row <= range.bottom; row++) {
        for (let col = range.left; col <= range.right; col++) {
            const key = cellKey(row, col);
            const cell = cells.get(key);
            put(cells, key, cell?.v ?? '', { ...cell?.st, ...patch });
        }
    }
}

/** Copy as tab-separated values (for other apps) plus the raw cells (to keep formulas and formatting within MegaWerk). */
export function copyRange(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine, range: Range): { text: string; cells: string } {
    const cells = cellsOf(sheet);
    const rows: string[] = [];
    const raw: (Cell | null)[][] = [];
    const values: string[][] = [];

    for (let row = range.top; row <= range.bottom; row++) {
        const texts: string[] = [];
        const rowCells: (Cell | null)[] = [];
        const rowValues: string[] = [];
        for (let col = range.left; col <= range.right; col++) {
            const cell = cells.get(cellKey(row, col));
            texts.push(cell ? engine.display(sheetId, row, col, cell.st).text : '');
            rowCells.push(cell ?? null);
            // What a formula currently shows, for pasting values only.
            const value = cell ? engine.value(sheetId, row, col) : null;
            rowValues.push(
                typeof value === 'number'
                    ? String(value)
                    : typeof value === 'boolean'
                      ? value
                          ? 'TRUE'
                          : 'FALSE'
                      : typeof value === 'string'
                        ? value
                        : '',
            );
        }
        rows.push(texts.join('\t'));
        raw.push(rowCells);
        values.push(rowValues);
    }

    return { text: rows.join('\n'), cells: JSON.stringify({ origin: { row: range.top, col: range.left }, cells: raw, values }) };
}

export type PasteMode = 'all' | 'values' | 'formats';

/** The last copy made in this tab, so Edit → Paste special can paste with formulas and formatting. */
export const lastCopy = { text: '', cells: '' };

/** Paste everything, values only (formulas become their results, formatting stays) or formats only. */
export function paste(sheet: Y.Map<unknown>, at: Pos, text: string, json: string | null, mode: PasteMode = 'all'): void {
    const cells = cellsOf(sheet);
    let grid: (Cell | null)[][] = [];
    let values: string[][] | null = null;
    let origin: Pos = at;

    try {
        const copied = json ? JSON.parse(json) : null;
        if (copied?.cells) [grid, origin, values] = [copied.cells, copied.origin, copied.values ?? null];
    } catch {
        // Not our format: fall back to the plain text.
    }
    if (!grid.length) {
        grid = text
            .replace(/\r/g, '')
            .replace(/\n$/, '')
            .split('\n')
            .map((line) => line.split('\t').map((value) => ({ v: value })));
    }

    grid.forEach((rowCells, dr) =>
        rowCells.forEach((cell, dc) => {
            const row = at.row + dr;
            const col = at.col + dc;
            if (row >= ROWS || col >= COLS) return;
            const key = cellKey(row, col);
            const existing = cells.get(key);
            if (mode === 'formats') return put(cells, key, existing?.v ?? '', cell?.st);
            if (mode === 'values') return put(cells, key, values?.[dr]?.[dc] ?? cell?.v ?? '', existing?.st);
            // Formulas keep pointing at the same relative cells.
            const value = cell?.v.startsWith('=') ? shiftFormula(cell.v, at.row - origin.row, at.col - origin.col) : (cell?.v ?? '');
            put(cells, key, value, cell?.st);
        }),
    );
}

/** Characters HyperFormula doesn't allow in sheet names. */
const INVALID_NAME = /[[\]*?:/\\']/;

export function sheetNameError(doc: Y.Doc, name: string, exceptId?: string): string | null {
    const trimmed = name.trim();
    if (!trimmed) return 'A sheet needs a name.';
    if (trimmed.length > 100) return 'Use at most 100 characters.';
    if (INVALID_NAME.test(trimmed)) return "Sheet names can't contain [ ] * ? : / \\ or '.";
    const taken = sheetsOf(doc)
        .toArray()
        .some((sheet) => sheet.get('id') !== exceptId && (sheet.get('name') as string).toLowerCase() === trimmed.toLowerCase());
    return taken ? 'Another sheet already has this name.' : null;
}

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function freeName(doc: Y.Doc, base: string): string {
    for (let n = 1; ; n++) {
        const name = n === 1 && base !== 'Sheet' ? base : `${base}${base === 'Sheet' ? n : ` ${n}`}`;
        if (!sheetNameError(doc, name)) return name;
    }
}

export function addSheet(doc: Y.Doc, cells: Record<string, Cell> = {}, base = 'Sheet'): string {
    const id = newId();
    sheetsOf(doc).push([createSheet({ id, name: freeName(doc, base), cells })]);
    return id;
}

export function duplicateSheet(doc: Y.Doc, sheet: Y.Map<unknown>): string {
    const id = newId();
    const index = sheetsOf(doc).toArray().indexOf(sheet);
    sheetsOf(doc).insert(index + 1, [createSheet({ ...sheetJSON(sheet), id, name: freeName(doc, `Copy of ${sheet.get('name')}`) })]);
    return id;
}

export function deleteSheet(doc: Y.Doc, sheet: Y.Map<unknown>): void {
    const index = sheetsOf(doc).toArray().indexOf(sheet);
    if (index >= 0 && sheetsOf(doc).length > 1) sheetsOf(doc).delete(index, 1);
}

/** Current sheet's values as CSV (RFC 4180), up to the last row and column that hold anything. */
/** The sheet as comma-separated (or, with a tab, tab-separated) values, as cells show them. */
export function toCsv(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine, separator: ',' | '\t' = ','): string {
    let lastRow = -1;
    let lastCol = -1;
    cellsOf(sheet).forEach((_cell, key) => {
        const { row, col } = parseKey(key);
        lastRow = Math.max(lastRow, row);
        lastCol = Math.max(lastCol, col);
    });

    const quote = (value: string) => (/[",\n\r\t]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
    const lines: string[] = [];
    for (let row = 0; row <= lastRow; row++) {
        const values: string[] = [];
        for (let col = 0; col <= lastCol; col++) {
            const cell = cellsOf(sheet).get(cellKey(row, col));
            const value = engine.value(sheetId, row, col);
            values.push(
                quote(
                    cell
                        ? typeof value === 'number' || typeof value === 'boolean'
                            ? String(value).toUpperCase()
                            : engine.display(sheetId, row, col, cell.st).text
                        : '',
                ),
            );
        }
        lines.push(values.join(separator));
    }
    return lines.join('\r\n');
}

/** Parse CSV (quoted fields, embedded commas, quotes and newlines) into cells. */
export function fromCsv(text: string): Record<string, Cell> {
    const cells: Record<string, Cell> = {};
    let row = 0;
    let col = 0;
    let value = '';
    let quoted = false;

    const flush = () => {
        if (value !== '' && row < ROWS && col < COLS) cells[cellKey(row, col)] = { v: value };
        value = '';
    };

    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (quoted) {
            if (char === '"' && text[i + 1] === '"') {
                value += '"';
                i++;
            } else if (char === '"') quoted = false;
            else value += char;
        } else if (char === '"') quoted = true;
        else if (char === ',') {
            flush();
            col++;
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[i + 1] === '\n') i++;
            flush();
            row++;
            col = 0;
        } else value += char;
    }
    flush();

    return cells;
}

/**
 * Insert (count > 0) or delete (count < 0) rows or columns at `index`, moving
 * cells and column widths and rewriting formulas on every sheet. Returns an
 * error message instead of pushing data off the end of the sheet.
 */
export function changeStructure(doc: Y.Doc, sheet: Y.Map<unknown>, axis: Axis, index: number, count: number): string | null {
    const cells = cellsOf(sheet);
    const limit = axis === 'row' ? ROWS : COLS;
    const entries = [...cells.entries()];

    if (count > 0 && entries.some(([key]) => parseKey(key)[axis] >= limit - count)) {
        return `There's no room: the last ${count === 1 ? axis : `${count} ${axis}s`} of the sheet aren't empty.`;
    }

    // The sheet grows with inserted rows or columns and shrinks with deleted ones.
    const size = sizeOf(sheet);
    const countKey = axis === 'row' ? 'rowCount' : 'colCount';
    const current = axis === 'row' ? size.rows : size.cols;
    sheet.set(countKey, Math.max(1, Math.min(limit, current + count)));

    const moved: [string, Cell][] = [];
    for (const [key, cell] of entries) {
        const position = parseKey(key);
        const at = position[axis];
        if (at < index) continue;
        cells.delete(key);
        if (count < 0 && at < index - count) continue; // In the deleted block.
        const next = { ...position, [axis]: at + count };
        moved.push([cellKey(next.row, next.col), cell]);
    }
    moved.forEach(([key, cell]) => cells.set(key, cell));

    // Column widths and hand-set row heights move with their columns and rows.
    const sizes = axis === 'col' ? colsOf(sheet) : rowsOf(sheet);
    if (sizes) {
        const shifted = [...sizes.entries()].map(([at, size]) => [Number(at), size] as const);
        sizes.clear();
        for (const [at, size] of shifted) {
            if (at < index) sizes.set(String(at), size);
            else if (count > 0 || at >= index - count) sizes.set(String(at + count), size);
        }
    }

    const filter = filterOf(sheet);
    if (filter) sheet.set('filter', shiftFilter(filter, axis, index, count));
    // Filter views follow the data too; one whose header row goes, goes.
    const views = viewsOf(sheet);
    if (views.length)
        sheet.set(
            'filterViews',
            views.flatMap((view) => {
                const shifted = shiftFilter(view, axis, index, count);
                return shifted ? [{ ...view, ...shifted }] : [];
            }),
        );

    const change = { sheet: sheet.get('name') as string, axis, index, count };
    shiftCommentCells(doc, sheet.get('id') as string, axis, index, count);
    const merges = (sheet.get('merges') as string[] | undefined) ?? [];
    if (merges.length) {
        const shifted = merges.flatMap((merge) => shiftRangeText(merge, change.sheet, change) ?? []);
        if (JSON.stringify(shifted) !== JSON.stringify(merges)) sheet.set('merges', shifted);
    }
    for (const key of ['cf', 'bands', 'dv', 'protected'] as const) {
        const list = sheet.get(key) as { range: string | null }[] | undefined;
        if (!list?.length) continue;
        const shifted = list.flatMap((entry) => {
            // A whole-sheet protection has no range to move.
            if (entry.range === null) return [entry];
            const next = shiftRangeText(entry.range, change.sheet, change);
            return next === null ? [] : [{ ...entry, range: next }];
        });
        if (JSON.stringify(shifted) !== JSON.stringify(list)) sheet.set(key, shifted);
    }
    const charts = chartsOf(sheet);
    for (const [id, chart] of [...(charts?.entries() ?? [])]) {
        const shifted = shiftRangeText(chart.range, change.sheet, change);
        if (shifted === null) charts.delete(id);
        else if (shifted !== chart.range) charts.set(id, { ...chart, range: shifted });
    }

    for (const each of sheetsOf(doc).toArray()) {
        const name = each.get('name') as string;
        // Formulas in conditional formats and validation rules, and dropdowns from a range, follow too.
        for (const key of ['cf', 'dv'] as const) {
            const list = each.get(key) as { type?: string; values?: string[] }[] | undefined;
            if (!list?.length) continue;
            const adjusted = list.map((entry) => ({
                ...entry,
                values: entry.values?.map((value) =>
                    value.startsWith('=')
                        ? adjustForStructure(value, name, change)
                        : entry.type === 'listRange'
                          ? adjustForStructure(`=${value}`, name, change).slice(1)
                          : value,
                ),
            }));
            if (JSON.stringify(adjusted) !== JSON.stringify(list)) each.set(key, adjusted);
        }
        const eachCells = cellsOf(each);
        for (const [key, cell] of [...eachCells.entries()]) {
            if (!cell.v.startsWith('=')) continue;
            const formula = adjustForStructure(cell.v, name, change);
            if (formula !== cell.v) eachCells.set(key, { ...cell, v: formula });
        }
    }

    return null;
}

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/** Write a name the way the source was written: "MON", "mon", "Mon", "Monday". */
function styled(name: string, like: string): string {
    const text = like.length <= 3 ? name.slice(0, 3) : name;
    if (like === like.toUpperCase()) return text.toUpperCase();
    if (like === like.toLowerCase()) return text;
    return text[0].toUpperCase() + text.slice(1);
}

/**
 * Series that continue on: dates by the step between
 * the first two (one day otherwise), and month and weekday names.
 * Returns how to make the value `offset` places from the first, or null.
 */
export function seriesOf(values: string[]): ((offset: number) => string) | null {
    if (!values.length || values.some((value) => value === '')) return null;

    const iso = values.map((value) => value.match(/^(\d{4})-(\d{2})-(\d{2})$/));
    const european = values.map((value) => value.match(/^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/));
    if (iso.every(Boolean) || european.every(Boolean)) {
        const dates = values.map((_, index) => {
            const parts = iso[index]
                ? [Number(iso[index]![1]), Number(iso[index]![2]), Number(iso[index]![3])]
                : [Number(european[index]![4]), Number(european[index]![3]), Number(european[index]![1])];
            return Date.UTC(parts[0], parts[1] - 1, parts[2]);
        });
        const step = dates.length > 1 ? dates[1] - dates[0] : 86_400_000;
        const separator = european[0]?.[2] ?? '-';
        return (offset) => {
            const date = new Date(dates[0] + step * offset);
            const [y, m, d] = [date.getUTCFullYear(), String(date.getUTCMonth() + 1).padStart(2, '0'), String(date.getUTCDate()).padStart(2, '0')];
            return iso[0] ? `${y}-${m}-${d}` : `${d}${separator}${m}${separator}${y}`;
        };
    }

    for (const names of [MONTH_NAMES, DAY_NAMES]) {
        const positions = values.map((value) =>
            names.findIndex((name) => name === value.toLowerCase() || (value.length === 3 && name.startsWith(value.toLowerCase()))),
        );
        if (positions.every((position) => position >= 0)) {
            const step = positions.length > 1 ? positions[1] - positions[0] : 1;
            return (offset) => styled(names[(((positions[0] + step * offset) % names.length) + names.length) % names.length], values[0]);
        }
    }
    return null;
}

/** Rename a sheet and every reference to it: formulas on all sheets, rule formulas and dropdown ranges. */
export function renameSheet(doc: Y.Doc, sheet: Y.Map<unknown>, name: string): void {
    const from = sheet.get('name') as string;
    sheet.set('name', name);
    for (const each of sheetsOf(doc).toArray()) {
        const eachCells = cellsOf(each);
        for (const [key, cell] of [...eachCells.entries()]) {
            if (!cell.v.startsWith('=')) continue;
            const formula = renameSheetInFormula(cell.v, from, name);
            if (formula !== cell.v) eachCells.set(key, { ...cell, v: formula });
        }
        for (const key of ['cf', 'dv'] as const) {
            const list = each.get(key) as { type?: string; values?: string[] }[] | undefined;
            if (!list?.length) continue;
            const renamed = list.map((entry) => ({
                ...entry,
                values: entry.values?.map((value) =>
                    value.startsWith('=')
                        ? renameSheetInFormula(value, from, name)
                        : entry.type === 'listRange'
                          ? renameSheetInFormula(`=${value}`, from, name).slice(1)
                          : value,
                ),
            }));
            if (JSON.stringify(renamed) !== JSON.stringify(list)) each.set(key, renamed);
        }
    }
}

/** Move a sheet to another place among the tabs (a copy replaces it: shared types can't be moved). */
export function moveSheet(doc: Y.Doc, sheet: Y.Map<unknown>, to: number): void {
    const list = sheetsOf(doc);
    const from = list.toArray().indexOf(sheet);
    const target = Math.max(0, Math.min(list.length - 1, to));
    if (from < 0 || from === target) return;
    const copy = createSheet(sheetJSON(sheet));
    list.delete(from, 1);
    list.insert(target, [copy]);
}

/** A tab colour (null removes it) and whether the sheet is hidden. */
export function setSheetLook(sheet: Y.Map<unknown>, look: { color?: string | null; hidden?: boolean }): void {
    if (look.color !== undefined) sheet.set('color', look.color);
    if (look.hidden !== undefined) sheet.set('hidden', look.hidden);
}

/**
 * Fill from `source` into the rest of `target` (which contains it), along the
 * direction it was extended: numbers continue as a series, "Item 1" counts on,
 * formulas move their relative references, anything else repeats.
 */
export function fill(sheet: Y.Map<unknown>, source: Range, target: Range): void {
    const cells = cellsOf(sheet);
    const vertical = target.top < source.top || target.bottom > source.bottom;
    const lanes = vertical ? [source.left, source.right] : [source.top, source.bottom];
    const [start, end] = vertical ? [source.top, source.bottom] : [source.left, source.right];
    const [from, to] = vertical ? [target.top, target.bottom] : [target.left, target.right];
    const length = end - start + 1;
    const isNumber = (value: string | undefined) => value !== undefined && value.trim() !== '' && Number.isFinite(Number(value));

    for (let lane = lanes[0]; lane <= lanes[1]; lane++) {
        const at = (offset: number) => (vertical ? cellKey(start + offset, lane) : cellKey(lane, start + offset));
        const sequence = Array.from({ length }, (_, offset) => cells.get(at(offset)));
        const numbers = length > 1 && sequence.every((cell) => isNumber(cell?.v));
        const step = numbers ? (Number(sequence[length - 1]!.v) - Number(sequence[0]!.v)) / (length - 1) : 0;
        const counter = length === 1 ? sequence[0]?.v.match(/^(.*?)(\d+)$/) : null;
        const series = seriesOf(sequence.map((cell) => cell?.v ?? ''));

        for (let position = from; position <= to; position++) {
            if (position >= start && position <= end) continue;
            const offset = position - start;
            const index = ((offset % length) + length) % length;
            const base = sequence[index];
            let value = base?.v ?? '';

            if (series) value = series(offset);
            else if (numbers) value = String(Number((Number(sequence[0]!.v) + step * offset).toFixed(10)));
            else if (counter && !value.startsWith('=') && !isNumber(value)) value = `${counter[1]}${Math.max(0, Number(counter[2]) + offset)}`;
            else if (value.startsWith('=')) value = vertical ? shiftFormula(value, offset - index, 0) : shiftFormula(value, 0, offset - index);

            put(cells, vertical ? cellKey(position, lane) : cellKey(lane, position), value, base?.st);
        }
    }
}

/** The last row and column that hold anything, or -1 for an empty sheet. */
export function usedExtent(sheet: Y.Map<unknown>): { row: number; col: number } {
    let row = -1;
    let col = -1;
    cellsOf(sheet).forEach((_cell, key) => {
        const position = parseKey(key);
        row = Math.max(row, position.row);
        col = Math.max(col, position.col);
    });
    return { row, col };
}

/**
 * Sort the rows of `range` by the computed values in column `by`. Stable;
 * empty cells always go last; numbers before text before TRUE/FALSE. Formulas
 * move with their row, so references within the row keep working.
 */
export interface SortKey {
    col: number;
    ascending: boolean;
}

type RowCells = { row: number; cells: Map<number, Cell> };

function readRows(cells: Y.Map<Cell>, range: Range): RowCells[] {
    return Array.from({ length: range.bottom - range.top + 1 }, (_, offset) => {
        const row = range.top + offset;
        const rowCells = new Map<number, Cell>();
        for (let col = range.left; col <= range.right; col++) {
            const cell = cells.get(cellKey(row, col));
            if (cell) rowCells.set(col, cell);
        }
        return { row, cells: rowCells };
    });
}

/** Write rows back into the range from its top, in the given order; rows left over are emptied. Formulas move with their row. */
function placeRows(cells: Y.Map<Cell>, range: Range, rows: RowCells[]): void {
    for (let offset = 0; offset <= range.bottom - range.top; offset++) {
        const row = range.top + offset;
        const source = rows[offset];
        for (let col = range.left; col <= range.right; col++) {
            const cell = source?.cells.get(col);
            const key = cellKey(row, col);
            if (!cell) cells.delete(key);
            else cells.set(key, cell.v.startsWith('=') ? { ...cell, v: shiftFormula(cell.v, row - source.row, 0) } : cell);
        }
    }
}

/** Sort a range by one or more columns, each A → Z or Z → A; empty cells go last. */
export function sortRange(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine, range: Range, keys: SortKey[]): void {
    const cells = cellsOf(sheet);
    const rank = (value: unknown) => (typeof value === 'number' ? 0 : typeof value === 'string' ? 1 : typeof value === 'boolean' ? 2 : 3);
    const valueAt = (row: number, col: number) => {
        const value = engine.value(sheetId, row, col);
        return value === '' || value === undefined ? null : value;
    };
    const compare = (a: unknown, b: unknown) => {
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        return typeof a === 'string' ? a.localeCompare(b as string, undefined, { numeric: true, sensitivity: 'base' }) : Number(a) - Number(b);
    };

    const rows = readRows(cells, range).map((row) => ({ ...row, values: keys.map((key) => valueAt(row.row, key.col)) }));
    rows.sort((a, b) => {
        for (let index = 0; index < keys.length; index++) {
            const [x, y] = [a.values[index], b.values[index]];
            if (x === null || y === null) {
                if (x === y) continue;
                return x === null ? 1 : -1;
            }
            const order = compare(x, y);
            if (order !== 0) return keys[index].ascending ? order : -order;
        }
        return a.row - b.row;
    });
    placeRows(cells, range, rows);
}

export function sortRows(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine, range: Range, by: number, ascending: boolean): void {
    sortRange(sheet, sheetId, engine, range, [{ col: by, ascending }]);
}

/** Data → Data clean-up → Remove duplicates: keep the first row of each combination of values in the chosen columns. Returns how many rows went. */
export function removeDuplicates(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine, range: Range, columns: number[]): number {
    const cells = cellsOf(sheet);
    const rows = readRows(cells, range);
    const seen = new Set<string>();
    const kept = rows.filter((row) => {
        const key = JSON.stringify(columns.map((col) => engine.display(sheetId, row.row, col, row.cells.get(col)?.st).text));
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    placeRows(cells, range, kept);
    return rows.length - kept.length;
}

const SEPARATORS = [',', ';', '.', ' '];

/** Split each cell in the range's first column into the columns to its right. "auto" picks the commonest of comma, semicolon, full stop and space. */
export function splitText(sheet: Y.Map<unknown>, range: Range, separator: string): number {
    const cells = cellsOf(sheet);
    const texts = Array.from({ length: range.bottom - range.top + 1 }, (_, offset) => cells.get(cellKey(range.top + offset, range.left)));
    const plain = texts.filter((cell): cell is Cell => !!cell && cell.v !== '' && !cell.v.startsWith('='));
    const chosen =
        separator !== 'auto'
            ? separator
            : (SEPARATORS.map((each) => ({ each, count: plain.filter((cell) => cell.v.includes(each)).length }))
                  .filter(({ count }) => count > 0)
                  .sort((a, b) => b.count - a.count)[0]?.each ?? ',');
    let split = 0;
    texts.forEach((cell, offset) => {
        if (!cell || cell.v === '' || cell.v.startsWith('=') || !cell.v.includes(chosen)) return;
        const parts = cell.v.split(chosen).map((part) => part.trim());
        parts.forEach((part, index) => {
            const col = range.left + index;
            if (col < COLS)
                put(cells, cellKey(range.top + offset, col), part, index === 0 ? cell.st : cells.get(cellKey(range.top + offset, col))?.st);
        });
        split++;
    });
    return split;
}

/** Data → Data clean-up → Trim whitespace: spaces at either end go and runs of spaces become one. Returns how many cells changed. */
export function trimWhitespace(sheet: Y.Map<unknown>, range: Range): number {
    const cells = cellsOf(sheet);
    let changed = 0;
    for (const [key, cell] of [...cells.entries()]) {
        if (cell.v.startsWith('=') || !inRange(parseKey(key), range)) continue;
        const trimmed = cell.v.replace(/[ \t\u00a0]+/g, ' ').trim();
        if (trimmed !== cell.v) {
            put(cells, key, trimmed, cell.st);
            changed++;
        }
    }
    return changed;
}

/** Remove all formatting from a range, keeping the values (Format → Clear formatting, ⌘\). */
export function clearFormat(sheet: Y.Map<unknown>, range: Range): void {
    const cells = cellsOf(sheet);
    for (const [key, cell] of [...cells.entries()]) {
        if (cell.st && inRange(parseKey(key), range)) put(cells, key, cell.v, undefined);
    }
}

export type BorderKind = 'all' | 'inner' | 'horizontal' | 'vertical' | 'outer' | 'left' | 'top' | 'right' | 'bottom' | 'clear';
type Side = 't' | 'r' | 'b' | 'l';

/**
 * Borders, for the border menu. Each edge between two cells is
 * stored once: on the cell above or left of it for edges inside the range,
 * and the neighbour's facing side is cleared so the two never disagree.
 */
export function applyBorders(sheet: Y.Map<unknown>, range: Range, kind: BorderKind, border: Border): void {
    const cells = cellsOf(sheet);
    const setSide = (row: number, col: number, side: Side, value: Border | undefined) => {
        if (row < 0 || col < 0 || row >= ROWS || col >= COLS) return;
        const key = cellKey(row, col);
        const cell = cells.get(key);
        const bd = { ...cell?.st?.bd, [side]: value };
        if (!value) delete bd[side];
        const current = JSON.stringify(cell?.st?.bd ?? {});
        if (current === JSON.stringify(bd)) return;
        put(cells, key, cell?.v ?? '', { ...cell?.st, bd: Object.keys(bd).length ? bd : undefined });
    };
    /** The edge below (row, col) or right of it, owned by that cell; the other cell's facing side is cleared. */
    const edge = (row: number, col: number, side: 'b' | 'r', value: Border | undefined) => {
        setSide(row, col, side, value);
        if (side === 'b') setSide(row + 1, col, 't', undefined);
        else setSide(row, col + 1, 'l', undefined);
    };
    const top = (col: number, value: Border | undefined) => (range.top === 0 ? setSide(0, col, 't', value) : edge(range.top - 1, col, 'b', value));
    const left = (row: number, value: Border | undefined) => (range.left === 0 ? setSide(row, 0, 'l', value) : edge(row, range.left - 1, 'r', value));

    const outer = ['all', 'outer', 'clear'].includes(kind);
    const inner = kind === 'all' || kind === 'inner' || kind === 'clear';
    const value = kind === 'clear' ? undefined : border;

    for (let col = range.left; col <= range.right; col++) {
        if (outer || kind === 'top') top(col, value);
        if (outer || kind === 'bottom') edge(range.bottom, col, 'b', value);
    }
    for (let row = range.top; row <= range.bottom; row++) {
        if (outer || kind === 'left') left(row, value);
        if (outer || kind === 'right') edge(row, range.right, 'r', value);
    }
    for (let row = range.top; row <= range.bottom; row++) {
        for (let col = range.left; col <= range.right; col++) {
            if ((inner || kind === 'horizontal') && row < range.bottom) edge(row, col, 'b', value);
            if ((inner || kind === 'vertical') && col < range.right) edge(row, col, 'r', value);
            if (kind === 'clear') (['t', 'l'] as const).forEach((side) => setSide(row, col, side, undefined));
        }
    }
}

export type MergeKind = 'all' | 'horizontal' | 'vertical';

export const mergesOf = (sheet: Y.Map<unknown>): Range[] =>
    ((sheet.get('merges') as string[] | undefined) ?? []).flatMap((merge) => {
        const range = parseChartRange(merge);
        return range ? [range] : [];
    });

const overlaps = (a: Range, b: Range) => a.top <= b.bottom && b.top <= a.bottom && a.left <= b.right && b.left <= a.right;

/**
 * Merge a range (all of it, each row, or each column), replacing merges it
 * overlaps. Only each merge's top-left value is kept.
 */
export function mergeCells(sheet: Y.Map<unknown>, range: Range, kind: MergeKind): void {
    const parts: Range[] =
        kind === 'all'
            ? [range]
            : kind === 'horizontal'
              ? Array.from({ length: range.bottom - range.top + 1 }, (_, index) => ({ ...range, top: range.top + index, bottom: range.top + index }))
              : Array.from({ length: range.right - range.left + 1 }, (_, index) => ({
                    ...range,
                    left: range.left + index,
                    right: range.left + index,
                }));
    const merges = parts.filter((part) => part.top !== part.bottom || part.left !== part.right);
    if (!merges.length) return;

    const cells = cellsOf(sheet);
    for (const merge of merges) {
        for (const [key, cell] of [...cells.entries()]) {
            const { row, col } = parseKey(key);
            if (overlaps(merge, { top: row, left: col, bottom: row, right: col }) && (row !== merge.top || col !== merge.left))
                put(cells, key, '', cell.st);
        }
    }
    const kept = mergesOf(sheet).filter((existing) => !overlaps(existing, range));
    sheet.set('merges', [...kept, ...merges].map(chartRangeName));
}

/** Undo merges that overlap the range. */
export function unmergeCells(sheet: Y.Map<unknown>, range: Range): void {
    const kept = mergesOf(sheet).filter((existing) => !overlaps(existing, range));
    sheet.set('merges', kept.map(chartRangeName));
}
