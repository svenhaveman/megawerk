import { FormulaEngine } from '@/lib/sheets/engine';
import { type Cell, cellsOf, fromJSON, type PivotSpec, sheetsOf } from '@/lib/sheets/model';
import { computePivot, parseSource, pivotArea, readSource, writePivot } from '@/lib/sheets/pivot';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

const SALES = [
    ['Region', 'Product', 'Amount'],
    ['North', 'Tea', '10'],
    ['South', 'Tea', '5'],
    ['North', 'Coffee', '7'],
    ['North', 'Tea', '3'],
];

function book() {
    const cells: Record<string, Cell> = {};
    SALES.forEach((row, r) => row.forEach((v, c) => (cells[`${r}:${c}`] = { v })));
    const doc = new Y.Doc();
    fromJSON(doc, {
        type: 'spreadsheet',
        sheets: [
            { id: 's1', name: 'Sales data', cells, cols: {} },
            { id: 's2', name: 'Pivot', cells: {}, cols: {} },
        ],
    });
    engine = new FormulaEngine(doc);
    return doc;
}

const spec = (extra: Partial<PivotSpec>): PivotSpec => ({
    id: 'p1',
    source: "'Sales data'!A1:C5",
    row: 0,
    col: 0,
    rows: [{ field: 0, ascending: true }],
    columns: [],
    values: [{ field: 2, summary: 'SUM' }],
    totals: true,
    ...extra,
});

describe('pivot tables', () => {
    it('read their source from another sheet', () => {
        expect(parseSource("'Sales data'!A1:C5")).toEqual({ sheet: 'Sales data', range: { top: 0, left: 0, bottom: 4, right: 2 } });
        const data = readSource(book(), engine!, spec({}), 's2')!;
        expect(data.headers).toEqual(['Region', 'Product', 'Amount']);
        expect(data.rows[0]).toEqual(['North', 'Tea', 10]);
    });

    it('group rows and summarise values, with a grand total', () => {
        const data = readSource(book(), engine!, spec({}), 's2')!;
        expect(computePivot(spec({}), data).grid).toEqual([
            ['Region', 'SUM of Amount'],
            ['North', 20],
            ['South', 5],
            ['Grand Total', 25],
        ]);
    });

    it('spread a field across columns, with a total column', () => {
        const data = readSource(book(), engine!, spec({}), 's2')!;
        const { grid, headerRows } = computePivot(
            spec({ columns: [{ field: 1, ascending: true }], values: [{ field: 2, summary: 'COUNTA' }] }),
            data,
        );
        expect(headerRows).toBe(2);
        expect(grid).toEqual([
            ['Product', 'Coffee', 'Tea', 'Grand Total'],
            ['Region', 'COUNTA of Amount', 'COUNTA of Amount', 'COUNTA of Amount'],
            ['North', 1, 2, 3],
            ['South', null, 1, 1],
            ['Grand Total', 1, 3, 4],
        ]);
    });

    it('write their cells, and clean up the ones they no longer cover', () => {
        const doc = book();
        const target = sheetsOf(doc).get(1);
        const data = readSource(doc, engine!, spec({}), 's2')!;
        expect(writePivot(target, spec({}), computePivot(spec({}), data))).toBe(true);
        expect(cellsOf(target).get('1:1')).toEqual({ v: '20', pv: 'p1' });
        expect(writePivot(target, spec({}), computePivot(spec({}), data))).toBe(false);

        const smaller = spec({ totals: false });
        writePivot(target, smaller, computePivot(smaller, data));
        expect(cellsOf(target).has('3:0')).toBe(false);
        expect(pivotArea(target, 'p1')).toEqual({ top: 0, left: 0, bottom: 2, right: 1 });
    });
});
