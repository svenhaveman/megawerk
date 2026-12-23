import { chartData, parseChartRange, shiftRangeText, suggestChartType } from '@/lib/sheets/charts';
import { FormulaEngine } from '@/lib/sheets/engine';
import { type Cell, chartsOf, fromJSON, sheetsOf } from '@/lib/sheets/model';
import { changeStructure } from '@/lib/sheets/operations';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

function reader(rows: string[][]) {
    const cells: Record<string, Cell> = {};
    rows.forEach((values, row) => values.forEach((v, col) => (cells[`${row}:${col}`] = { v })));
    const doc = new Y.Doc();
    fromJSON(doc, { type: 'spreadsheet', sheets: [{ id: 's1', name: 'Sheet1', cells, cols: {} }] });
    engine = new FormulaEngine(doc);
    const read = (row: number, col: number) => ({ text: engine!.display('s1', row, col, undefined).text, value: engine!.value('s1', row, col) });
    return { doc, read };
}

describe('chart data', () => {
    it('uses a text first column as labels, the header row as series names and formula results as values', () => {
        const { read } = reader([
            ['Month', 'North', 'South'],
            ['Jan', '10', '=1+2'],
            ['Feb', '12', ''],
        ]);

        expect(chartData(parseChartRange('A1:C3')!, true, read)).toEqual({
            labels: ['Jan', 'Feb'],
            series: [
                { name: 'North', values: [10, 12] },
                { name: 'South', values: [3, null] },
            ],
        });
    });

    it('charts a numeric first column too, skips text columns and leaves out filtered rows', () => {
        const { read } = reader([
            ['1', 'a', '5'],
            ['2', 'b', '7'],
            ['3', 'c', '9'],
        ]);

        const data = chartData(parseChartRange('A1:C3')!, false, read, new Set([1]));
        expect(data.labels).toEqual(['1', '2']);
        expect(data.series).toEqual([
            { name: 'A', values: [1, 3] },
            { name: 'C', values: [5, 9] },
        ]);
    });

    it('suggests a line for long runs of points', () => {
        const long = { labels: Array.from({ length: 20 }, String), series: [] };
        expect(suggestChartType(long)).toBe('line');
        expect(suggestChartType({ ...long, labels: ['a', 'b'] })).toBe('column');
    });
});

describe('chart ranges', () => {
    const change = (axis: 'row' | 'col', index: number, count: number) => ({ sheet: 'Sheet1', axis, index, count });

    it('grow, shrink and move with the rows and columns around them', () => {
        expect(shiftRangeText('A1:C5', 'Sheet1', change('row', 2, 2))).toBe('A1:C7');
        expect(shiftRangeText('B2:C5', 'Sheet1', change('col', 0, 1))).toBe('C2:D5');
        expect(shiftRangeText('A1:C5', 'Sheet1', change('row', 1, -2))).toBe('A1:C3');
        expect(shiftRangeText('A2:C3', 'Sheet1', change('row', 0, -5))).toBeNull();
    });

    it('follow inserted rows, and a chart whose data is deleted goes with it', () => {
        const { doc } = reader([['a', '1']]);
        const sheet = sheetsOf(doc).get(0);
        const chart = { type: 'column' as const, title: '', headers: false, x: 0, y: 0, w: 480, h: 300 };
        chartsOf(sheet).set('c1', { ...chart, id: 'c1', range: 'A2:B4' });
        chartsOf(sheet).set('c2', { ...chart, id: 'c2', range: 'D1:D3' });

        changeStructure(doc, sheet, 'row', 0, 1);
        expect(chartsOf(sheet).get('c1')!.range).toBe('A3:B5');

        changeStructure(doc, sheet, 'col', 3, -1);
        expect(chartsOf(sheet).has('c2')).toBe(false);
    });
});
