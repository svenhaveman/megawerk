import { type FormulaEngine } from '@/lib/sheets/engine';
import { formatGeneral } from '@/lib/sheets/format';
import { type Cell, cellKey, cellsOf, type PivotSpec, type PivotSummary, sheetsOf } from '@/lib/sheets/model';
import { parseRangeName, type Range, rangeOf } from '@/lib/sheets/selection';
import type * as Y from 'yjs';

export const pivotsOf = (sheet: Y.Map<unknown>) => (sheet.get('pivots') as PivotSpec[] | undefined) ?? [];

export const SUMMARIES: { value: PivotSummary; label: string }[] = [
    { value: 'SUM', label: 'SUM' },
    { value: 'COUNTA', label: 'COUNTA' },
    { value: 'COUNT', label: 'COUNT' },
    { value: 'COUNTUNIQUE', label: 'COUNTUNIQUE' },
    { value: 'AVERAGE', label: 'AVERAGE' },
    { value: 'MAX', label: 'MAX' },
    { value: 'MIN', label: 'MIN' },
];

/** A pivot's source as a sheet and range; "A1:D9" means the pivot's own sheet. */
export function parseSource(source: string): { sheet: string | null; range: Range } | null {
    const match = source.match(/^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/);
    const sheet = match ? (match[1]?.replace(/''/g, "'") ?? match[2]) : null;
    const selection = parseRangeName(match ? match[3] : source);
    return selection ? { sheet, range: rangeOf(selection) } : null;
}

export interface SourceData {
    headers: string[];
    /** Values row by row: numbers as numbers, the rest as displayed text. */
    rows: (string | number | null)[][];
}

/** Read a pivot's data from the spreadsheet. */
export function readSource(doc: Y.Doc, engine: FormulaEngine, spec: PivotSpec, ownSheetId: string): SourceData | null {
    const parsed = parseSource(spec.source);
    if (!parsed) return null;
    const sheet = parsed.sheet
        ? sheetsOf(doc)
              .toArray()
              .find((each) => (each.get('name') as string).toLowerCase() === parsed.sheet!.toLowerCase())
        : sheetsOf(doc)
              .toArray()
              .find((each) => each.get('id') === ownSheetId);
    if (!sheet) return null;
    const id = sheet.get('id') as string;
    const { range } = parsed;
    const read = (row: number, col: number): string | number | null => {
        const value = engine.value(id, row, col);
        if (typeof value === 'number') return value;
        if (value === null || value === undefined || value === '') return null;
        return engine.display(id, row, col, cellsOf(sheet).get(cellKey(row, col))?.st).text;
    };
    const width = range.right - range.left + 1;
    const headers = Array.from({ length: width }, (_, index) => String(read(range.top, range.left + index) ?? `Column ${index + 1}`));
    const rows: (string | number | null)[][] = [];
    for (let row = range.top + 1; row <= Math.min(range.bottom, range.top + 50_000); row++) {
        const values = Array.from({ length: width }, (_, index) => read(row, range.left + index));
        if (values.some((value) => value !== null)) rows.push(values);
    }
    return { headers, rows };
}

function summarise(values: (string | number | null)[], summary: PivotSummary): number | null {
    const numbers = values.filter((value): value is number => typeof value === 'number');
    switch (summary) {
        case 'SUM':
            return numbers.reduce((total, value) => total + value, 0);
        case 'COUNT':
            return numbers.length;
        case 'COUNTA':
            return values.filter((value) => value !== null).length;
        case 'COUNTUNIQUE':
            return new Set(values.filter((value) => value !== null)).size;
        case 'AVERAGE':
            return numbers.length ? numbers.reduce((total, value) => total + value, 0) / numbers.length : null;
        case 'MAX':
            return numbers.length ? Math.max(...numbers) : null;
        case 'MIN':
            return numbers.length ? Math.min(...numbers) : null;
    }
}

const keyOf = (values: (string | number | null)[]) => JSON.stringify(values);
const compare = (a: string | number | null, b: string | number | null) => {
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
};

/** The pivot's cells, row by row (null for empty), plus how many header rows it has. */
export function computePivot(spec: PivotSpec, data: SourceData): { grid: (string | number | null)[][]; headerRows: number } {
    const label = (summary: PivotSummary, field: number) => `${summary} of ${data.headers[field] ?? ''}`;
    const groups = (fields: { field: number; ascending: boolean }[]) => {
        const seen = new Map<string, (string | number | null)[]>();
        for (const row of data.rows) {
            const tuple = fields.map(({ field }) => row[field] ?? null);
            seen.set(keyOf(tuple), tuple);
        }
        return [...seen.values()].sort((a, b) => {
            for (let i = 0; i < fields.length; i++) {
                const order = compare(a[i], b[i]);
                if (order) return fields[i].ascending ? order : -order;
            }
            return 0;
        });
    };
    const rowGroups = spec.rows.length ? groups(spec.rows) : [[]];
    const colGroups = spec.columns.length ? groups(spec.columns) : [[]];
    const values = spec.values.length ? spec.values : [{ field: -1, summary: 'COUNTA' as PivotSummary }];
    const matches = (row: (string | number | null)[], fields: { field: number }[], tuple: (string | number | null)[]) =>
        fields.every(({ field }, index) => (row[field] ?? null) === tuple[index]);
    const cell = (rowTuple: (string | number | null)[] | null, colTuple: (string | number | null)[] | null, value: (typeof values)[number]) => {
        const rows = data.rows.filter(
            (row) => (!rowTuple || matches(row, spec.rows, rowTuple)) && (!colTuple || matches(row, spec.columns, colTuple)),
        );
        if (!spec.values.length) return rows.length || null;
        return rows.length
            ? summarise(
                  rows.map((row) => row[value.field] ?? null),
                  value.summary,
              )
            : null;
    };

    const withTotals = spec.totals && spec.columns.length > 0;
    const columnKeys: { tuple: (string | number | null)[] | null; value: (typeof values)[number] }[] = [
        ...colGroups.flatMap((tuple) => values.map((value) => ({ tuple: spec.columns.length ? tuple : null, value }))),
        ...(withTotals ? values.map((value) => ({ tuple: null, value })) : []),
    ];

    const grid: (string | number | null)[][] = [];
    const rowLabels = spec.rows.map(({ field }) => data.headers[field] ?? '');
    const lead = Math.max(1, spec.rows.length);
    const pad = (cells: (string | number | null)[]) => [...cells, ...Array(Math.max(0, lead - cells.length)).fill(null)];

    if (spec.columns.length) {
        // A row naming the column groups (and Grand Total), then one naming the values.
        grid.push([
            ...pad([spec.columns.map(({ field }) => data.headers[field]).join(' · ')]),
            ...columnKeys.map(({ tuple }, index) =>
                index % values.length === 0 ? (tuple ? tuple.map((part) => (part === null ? '(blank)' : part)).join(' · ') : 'Grand Total') : null,
            ),
        ]);
    }
    grid.push([...pad(rowLabels), ...columnKeys.map(({ value }) => (spec.values.length ? label(value.summary, value.field) : 'COUNTA'))]);
    const headerRows = grid.length;

    for (const tuple of rowGroups) {
        grid.push([
            ...pad(tuple.map((part) => (part === null ? '(blank)' : part))),
            ...columnKeys.map(({ tuple: colTuple, value }) => cell(spec.rows.length ? tuple : null, colTuple, value)),
        ]);
    }
    if (spec.totals && spec.rows.length) {
        grid.push([...pad(['Grand Total']), ...columnKeys.map(({ tuple: colTuple, value }) => cell(null, colTuple, value))]);
    }
    return { grid, headerRows };
}

const asText = (value: string | number | null) => (value === null ? '' : typeof value === 'number' ? formatGeneral(value) : value);

/**
 * Write a pivot's cells, marking them as its own, and empty the ones it no
 * longer covers. Returns whether anything changed, so callers only write
 * when the data really moved.
 */
export function writePivot(sheet: Y.Map<unknown>, spec: PivotSpec, result: ReturnType<typeof computePivot>): boolean {
    const cells = cellsOf(sheet);
    const wanted = new Map<string, Cell>();
    result.grid.forEach((row, r) =>
        row.forEach((value, c) => {
            const header = r < result.headerRows || (spec.totals && spec.rows.length > 0 && r === result.grid.length - 1);
            const text = asText(value);
            if (text === '' && !header) return;
            // Values that look like formulas stay text.
            const v = text.startsWith('=') ? `'${text}` : text;
            wanted.set(cellKey(spec.row + r, spec.col + c), {
                v,
                pv: spec.id,
                ...(header ? { st: { b: true, bg: r < result.headerRows ? '#e8eaed' : '#f1f3f4' } } : {}),
            });
        }),
    );

    let changed = false;
    for (const [key, cell] of [...cells.entries()]) {
        if (cell.pv === spec.id && !wanted.has(key)) {
            cells.delete(key);
            changed = true;
        }
    }
    for (const [key, cell] of wanted) {
        if (JSON.stringify(cells.get(key)) !== JSON.stringify(cell)) {
            cells.set(key, cell);
            changed = true;
        }
    }
    return changed;
}

/** The range a pivot currently covers, from the cells it wrote. */
export function pivotArea(sheet: Y.Map<unknown>, id: string): Range | null {
    let area: Range | null = null;
    cellsOf(sheet).forEach((cell, key) => {
        if (cell.pv !== id) return;
        const [row, col] = key.split(':').map(Number);
        area = area
            ? { top: Math.min(area.top, row), left: Math.min(area.left, col), bottom: Math.max(area.bottom, row), right: Math.max(area.right, col) }
            : { top: row, left: col, bottom: row, right: col };
    });
    return area;
}
