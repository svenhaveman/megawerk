import { FormulaEngine } from '@/lib/sheets/engine';
import { computeRowHeights, DEFAULT_ROW_HEIGHT, wrappedLines } from '@/lib/sheets/layout';
import { type Border, type Cell, cellsOf, fromJSON, rowsOf, sheetsOf } from '@/lib/sheets/model';
import { applyBorders, changeStructure, clearFormat } from '@/lib/sheets/operations';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

function sheetWith(cells: Record<string, Cell> = {}, rows: Record<string, number> = {}) {
    const doc = new Y.Doc();
    fromJSON(doc, { type: 'spreadsheet', sheets: [{ id: 's1', name: 'Sheet1', cells, cols: {}, rows }] });
    engine = new FormulaEngine(doc);
    return { doc, sheet: sheetsOf(doc).get(0) };
}

const thin: Border = { s: 'thin', c: '#000000' };
const bordersOf = (sheet: Y.Map<unknown>) =>
    Object.fromEntries(
        [...cellsOf(sheet).entries()].filter(([, cell]) => cell.st?.bd).map(([key, cell]) => [key, Object.keys(cell.st!.bd!).sort().join('')]),
    );

describe('borders', () => {
    it('store each edge once: inner edges on the cell above or left, outer edges on the range’s own cells', () => {
        const { sheet } = sheetWith();
        applyBorders(sheet, { top: 1, left: 1, bottom: 2, right: 2 }, 'all', thin);

        expect(bordersOf(sheet)).toEqual({
            '0:1': 'b',
            '0:2': 'b',
            '1:0': 'r',
            '2:0': 'r',
            '1:1': 'br',
            '1:2': 'br',
            '2:1': 'br',
            '2:2': 'br',
        });
    });

    it('can be added on one side and cleared again, keeping the values', () => {
        const { sheet } = sheetWith({ '0:0': { v: 'x' } });
        applyBorders(sheet, { top: 0, left: 0, bottom: 0, right: 0 }, 'top', thin);
        expect(cellsOf(sheet).get('0:0')).toEqual({ v: 'x', st: { bd: { t: thin } } });

        applyBorders(sheet, { top: 0, left: 0, bottom: 0, right: 0 }, 'clear', thin);
        expect(cellsOf(sheet).get('0:0')).toEqual({ v: 'x' });
    });

    it('clear formatting drops every style but keeps the values', () => {
        const { sheet } = sheetWith({ '0:0': { v: '1', st: { b: true, bg: '#ff0000', fmt: 'percent' } }, '0:1': { v: '', st: { b: true } } });
        clearFormat(sheet, { top: 0, left: 0, bottom: 0, right: 1 });
        expect(cellsOf(sheet).toJSON()).toEqual({ '0:0': { v: '1' } });
    });
});

describe('row heights', () => {
    it('fit larger fonts and wrapped text, unless set by hand', () => {
        const long = 'word '.repeat(40).trim();
        const { sheet } = sheetWith(
            {
                '0:0': { v: 'big', st: { size: 24 } },
                '1:0': { v: long, st: { wrap: 'wrap' } },
                '2:0': { v: 'plain' },
                '3:0': { v: 'big', st: { size: 24 } },
            },
            { '3': 40 },
        );
        const heights = computeRowHeights(sheet, 's1', engine!);

        expect(heights[0]).toBeGreaterThan(DEFAULT_ROW_HEIGHT);
        expect(heights[1]).toBe(wrappedLines(long, { wrap: 'wrap' }, 100) * 16 + 5);
        expect(heights[1]).toBeGreaterThan(DEFAULT_ROW_HEIGHT * 2);
        expect(heights[2]).toBe(DEFAULT_ROW_HEIGHT);
        expect(heights[3]).toBe(40);
    });

    it('move with inserted and deleted rows', () => {
        const { doc, sheet } = sheetWith({}, { '2': 50, '5': 60 });
        changeStructure(doc, sheet, 'row', 0, 1);
        changeStructure(doc, sheet, 'row', 3, -1);
        expect(rowsOf(sheet)!.toJSON()).toEqual({ '5': 60 });
    });
});
