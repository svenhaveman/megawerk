import { FormulaEngine } from '@/lib/sheets/engine';
import { type Cell, cellsOf, colsOf, fromJSON, ROWS, sheetsOf } from '@/lib/sheets/model';
import { changeStructure, copyRange, fill, paste, sortRows } from '@/lib/sheets/operations';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

function workbook(cells: Record<string, string>, other: Record<string, string> = {}) {
    const doc = new Y.Doc();
    const asCells = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([key, v]) => [key, { v } as Cell]));
    fromJSON(doc, {
        type: 'spreadsheet',
        sheets: [
            { id: 's1', name: 'Sheet1', cells: asCells(cells), cols: { '1': 150 } },
            { id: 's2', name: 'Other', cells: asCells(other), cols: {} },
        ],
    });
    engine = new FormulaEngine(doc);
    return { doc, sheet: sheetsOf(doc).get(0), other: sheetsOf(doc).get(1) };
}

const value = (sheet: Y.Map<unknown>, key: string) => cellsOf(sheet).get(key)?.v;

describe('inserting and deleting rows and columns', () => {
    it('moves cells down and keeps formulas on every sheet pointing at them', () => {
        const { doc, sheet, other } = workbook({ '0:0': '1', '1:0': '2', '2:0': '=SUM(A1:A2)' }, { '0:0': '=Sheet1!A2*10' });

        expect(changeStructure(doc, sheet, 'row', 1, 1)).toBeNull();

        expect(value(sheet, '2:0')).toBe('2');
        expect(value(sheet, '3:0')).toBe('=SUM(A1:A3)');
        expect(value(other, '0:0')).toBe('=Sheet1!A3*10');
        expect(engine!.value('s1', 3, 0)).toBe(3);
    });

    it('drops deleted cells and breaks formulas that pointed only at them', () => {
        const { doc, sheet } = workbook({ '0:0': '5', '1:0': '7', '2:0': '=A2', '3:0': '=A1+A3' });

        changeStructure(doc, sheet, 'row', 1, -1);

        expect(value(sheet, '1:0')).toBe('=#REF!');
        expect(value(sheet, '2:0')).toBe('=A1+A2');
    });

    it('shifts columns and their widths', () => {
        const { doc, sheet } = workbook({ '0:1': 'B', '0:2': '=B1' });

        changeStructure(doc, sheet, 'col', 1, 1);

        expect(value(sheet, '0:2')).toBe('B');
        expect(value(sheet, '0:3')).toBe('=C1');
        expect(colsOf(sheet).get('2')).toBe(150);
    });

    it('refuses an insert that would push data off the sheet', () => {
        const { doc, sheet } = workbook({ [`${ROWS - 1}:0`]: 'last row' });

        expect(changeStructure(doc, sheet, 'row', 0, 1)).toMatch(/no room/);
        expect(value(sheet, `${ROWS - 1}:0`)).toBe('last row');
    });
});

describe('fill', () => {
    it('continues a number series and repeats single values', () => {
        const { sheet } = workbook({ '0:0': '2', '1:0': '4', '0:1': 'x' });

        fill(sheet, { top: 0, left: 0, bottom: 1, right: 1 }, { top: 0, left: 0, bottom: 4, right: 1 });

        expect([2, 3, 4].map((row) => value(sheet, `${row}:0`))).toEqual(['6', '8', '10']);
        expect(value(sheet, '4:1')).toBe('x');
    });

    it('counts on from text ending in a number, and moves formulas', () => {
        const { sheet } = workbook({ '0:0': 'Item 1', '0:1': '=A1&"!"' });

        fill(sheet, { top: 0, left: 0, bottom: 0, right: 1 }, { top: 0, left: 0, bottom: 2, right: 1 });

        expect(value(sheet, '2:0')).toBe('Item 3');
        expect(value(sheet, '2:1')).toBe('=A3&"!"');
    });

    it('fills to the right and upwards too', () => {
        const { sheet } = workbook({ '5:0': '10', '5:1': '20' });

        fill(sheet, { top: 5, left: 0, bottom: 5, right: 1 }, { top: 5, left: 0, bottom: 5, right: 3 });
        fill(sheet, { top: 5, left: 0, bottom: 5, right: 0 }, { top: 3, left: 0, bottom: 5, right: 0 });

        expect(value(sheet, '5:3')).toBe('40');
        expect(value(sheet, '3:0')).toBe('10');
    });
});

describe('sorting', () => {
    it('orders numbers before text, keeps empty cells last and moves whole rows', () => {
        const { sheet } = workbook({
            '0:0': 'pear',
            '0:1': 'p',
            '1:0': '3',
            '1:1': 'three',
            '2:1': 'empty',
            '3:0': 'apple',
            '3:1': 'a',
            '4:0': '1',
            '4:1': 'one',
        });

        sortRows(sheet, 's1', engine!, { top: 0, left: 0, bottom: 4, right: 1 }, 0, true);

        expect([0, 1, 2, 3, 4].map((row) => value(sheet, `${row}:1`))).toEqual(['one', 'three', 'a', 'p', 'empty']);
    });

    it('sorts descending and keeps formulas pointing at their own row', () => {
        const { sheet } = workbook({ '0:0': '1', '0:1': '=A1*2', '1:0': '5', '1:1': '=A2*2' });

        sortRows(sheet, 's1', engine!, { top: 0, left: 0, bottom: 1, right: 1 }, 0, false);

        expect(value(sheet, '0:1')).toBe('=A1*2');
        expect(engine!.value('s1', 0, 1)).toBe(10);
    });
});

describe('copy and paste', () => {
    it('moves relative references to where the formula lands', () => {
        const { sheet } = workbook({ '0:0': '1', '0:1': '=A1+$A$1' });
        const copied = copyRange(sheet, 's1', engine!, { top: 0, left: 1, bottom: 0, right: 1 });

        paste(sheet, { row: 3, col: 2 }, copied.text, copied.cells);

        expect(value(sheet, '3:2')).toBe('=B4+$A$1');
    });
});
