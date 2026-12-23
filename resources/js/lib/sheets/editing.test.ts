import { FormulaEngine } from '@/lib/sheets/engine';
import { DEFAULT_FIND, findAll, replaceAll, replaceInCell } from '@/lib/sheets/find';
import { type Cell, cellsOf, fromJSON, sheetsOf, sizeOf, type ValidationRule } from '@/lib/sheets/model';
import {
    changeStructure,
    copyRange,
    fill,
    mergeCells,
    mergesOf,
    moveSheet,
    paste,
    renameSheet,
    seriesOf,
    unmergeCells,
} from '@/lib/sheets/operations';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

function book(first: Record<string, Cell>, second: Record<string, Cell> = {}, dv: ValidationRule[] = []) {
    const doc = new Y.Doc();
    fromJSON(doc, {
        type: 'spreadsheet',
        sheets: [
            { id: 's1', name: 'Sheet1', cells: first, cols: {}, dv },
            { id: 's2', name: 'Data', cells: second, cols: {} },
        ],
    });
    engine = new FormulaEngine(doc);
    return { doc, sheet: sheetsOf(doc).get(0), other: sheetsOf(doc).get(1) };
}

describe('fill series', () => {
    it('continue dates by their step, and month and weekday names in the same style', () => {
        expect([0, 1, 2, 3].map(seriesOf(['2025-01-30'])!)).toEqual(['2025-01-30', '2025-01-31', '2025-02-01', '2025-02-02']);
        expect([0, 1, 2].map(seriesOf(['01-03-2025', '08-03-2025'])!)).toEqual(['01-03-2025', '08-03-2025', '15-03-2025']);
        expect([0, 1, 2, 3].map(seriesOf(['Friday'])!)).toEqual(['Friday', 'Saturday', 'Sunday', 'Monday']);
        expect([0, 1, 2].map(seriesOf(['JAN', 'MAR'])!)).toEqual(['JAN', 'MAR', 'MAY']);
        expect(seriesOf(['apple'])).toBeNull();
    });

    it('are used by the fill handle', () => {
        const { sheet } = book({ '0:0': { v: 'Mon' } });
        fill(sheet, { top: 0, left: 0, bottom: 0, right: 0 }, { top: 0, left: 0, bottom: 2, right: 0 });
        expect(['0:0', '1:0', '2:0'].map((key) => cellsOf(sheet).get(key)?.v)).toEqual(['Mon', 'Tue', 'Wed']);
    });
});

describe('paste special', () => {
    it('pastes values only (formula results, keeping the target’s formatting) or formats only', () => {
        const { sheet } = book({ '0:0': { v: '2' }, '0:1': { v: '=A1*10', st: { b: true } }, '5:5': { v: 'keep', st: { i: true } } });
        const copied = copyRange(sheet, 's1', engine!, { top: 0, left: 1, bottom: 0, right: 1 });

        paste(sheet, { row: 5, col: 5 }, copied.text, copied.cells, 'values');
        expect(cellsOf(sheet).get('5:5')).toEqual({ v: '20', st: { i: true } });

        paste(sheet, { row: 5, col: 5 }, copied.text, copied.cells, 'formats');
        expect(cellsOf(sheet).get('5:5')).toEqual({ v: '20', st: { b: true } });
    });
});

describe('sheets', () => {
    it('renaming updates formulas, rule formulas and dropdown ranges that refer to the sheet', () => {
        const { doc, sheet, other } = book({ '0:0': { v: "=SUM(Data!A1:A3)+'Data'!B1" }, '0:1': { v: '="Data!A1"' } }, { '0:0': { v: '=A1' } }, [
            { id: 'd', range: 'A1:A5', type: 'listRange', values: ['Data!C1:C9'] },
        ]);
        renameSheet(doc, other, 'Q1 data');

        expect(cellsOf(sheet).get('0:0')!.v).toBe("=SUM('Q1 data'!A1:A3)+'Q1 data'!B1");
        expect(cellsOf(sheet).get('0:1')!.v).toBe('="Data!A1"');
        expect((sheet.get('dv') as ValidationRule[])[0].values).toEqual(["'Q1 data'!C1:C9"]);
    });

    it('move to another place with their contents', () => {
        const { doc } = book({ '0:0': { v: 'first' } }, { '0:0': { v: 'second' } });
        moveSheet(doc, sheetsOf(doc).get(0), 1);
        expect(
            sheetsOf(doc)
                .toArray()
                .map((each) => each.get('name')),
        ).toEqual(['Data', 'Sheet1']);
        expect(cellsOf(sheetsOf(doc).get(1)).get('0:0')!.v).toBe('first');
    });
});

describe('find and replace', () => {
    const cells = { '0:0': { v: 'Apple pie' }, '1:0': { v: 'apple' }, '2:0': { v: '=UPPER(A2)' }, '3:1': { v: 'pear' } };

    it('finds by what cells show, optionally by case, whole cell, formulas or on all sheets', () => {
        const { doc } = book(cells, { '0:0': { v: 'apple tree' } });
        const at = (options = {}) => findAll(doc, engine!, 's1', 'apple', { ...DEFAULT_FIND, ...options }).map((m) => `${m.sheet}:${m.row}:${m.col}`);

        expect(at()).toEqual(['s1:0:0', 's1:1:0', 's1:2:0']);
        expect(at({ matchCase: true })).toEqual(['s1:1:0']);
        expect(at({ entireCell: true })).toEqual(['s1:1:0', 's1:2:0']);
        expect(at({ allSheets: true })).toEqual(['s1:0:0', 's1:1:0', 's1:2:0', 's2:0:0']);
        expect(findAll(doc, engine!, 's1', 'upper', { ...DEFAULT_FIND, formulas: true }).length).toBe(1);
    });

    it('replaces in typed values, leaving formulas alone unless asked', () => {
        const { doc, sheet } = book(cells);
        expect(replaceAll(doc, engine!, 's1', 'apple', 'plum', DEFAULT_FIND)).toBe(2);
        expect(cellsOf(sheet).get('0:0')!.v).toBe('plum pie');
        expect(cellsOf(sheet).get('2:0')!.v).toBe('=UPPER(A2)');
        expect(replaceInCell('a1 b2', '([a-z])(\\d)', '$2$1', { ...DEFAULT_FIND, regex: true })).toBe('1a 2b');
    });
});

describe('merged cells', () => {
    it('keep only the top-left value, replace merges they overlap, and can be split per row', () => {
        const { sheet } = book({ '0:0': { v: 'Title' }, '0:1': { v: 'gone' }, '1:1': { v: 'x', st: { b: true } } });
        mergeCells(sheet, { top: 0, left: 0, bottom: 1, right: 2 }, 'all');
        expect(sheet.get('merges')).toEqual(['A1:C2']);
        expect(cellsOf(sheet).get('0:1')).toBeUndefined();
        expect(cellsOf(sheet).get('1:1')).toEqual({ v: '', st: { b: true } });

        mergeCells(sheet, { top: 0, left: 0, bottom: 1, right: 2 }, 'horizontal');
        expect(sheet.get('merges')).toEqual(['A1:C1', 'A2:C2']);

        unmergeCells(sheet, { top: 1, left: 1, bottom: 1, right: 1 });
        expect(mergesOf(sheet)).toEqual([{ top: 0, left: 0, bottom: 0, right: 2 }]);
    });

    it('move with inserted rows and disappear with deleted ones', () => {
        const { doc, sheet } = book({});
        mergeCells(sheet, { top: 2, left: 0, bottom: 3, right: 1 }, 'all');
        changeStructure(doc, sheet, 'row', 0, 1);
        expect(sheet.get('merges')).toEqual(['A4:B5']);
        changeStructure(doc, sheet, 'row', 3, -2);
        expect(sheet.get('merges')).toEqual([]);
    });
});

describe('sheet size', () => {
    it('starts at 1000 × 26, fits its data, and grows and shrinks with inserted and deleted rows', () => {
        const { doc, sheet } = book({ '1999:30': { v: 'far' } });
        expect(sizeOf(sheet)).toEqual({ rows: 2000, cols: 31 });
        expect(sizeOf(book({}).sheet)).toEqual({ rows: 1000, cols: 26 });

        changeStructure(doc, sheet, 'row', 0, 5);
        expect(sizeOf(sheet).rows).toBe(2005);
        changeStructure(doc, sheet, 'col', 0, -1);
        expect(sizeOf(sheet).cols).toBe(30);
    });
});
