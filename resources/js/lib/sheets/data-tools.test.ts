import { FormulaEngine } from '@/lib/sheets/engine';
import { hiddenRows } from '@/lib/sheets/filter';
import { type Cell, cellsOf, type FilterSpec, fromJSON, sheetsOf } from '@/lib/sheets/model';
import { removeDuplicates, sortRange, splitText, trimWhitespace } from '@/lib/sheets/operations';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

function sheetWith(rows: string[][], filter: FilterSpec | null = null) {
    const cells: Record<string, Cell> = {};
    rows.forEach((values, row) => values.forEach((v, col) => v !== '' && (cells[`${row}:${col}`] = { v })));
    const doc = new Y.Doc();
    fromJSON(doc, { type: 'spreadsheet', sheets: [{ id: 's1', name: 'Sheet1', cells, cols: {}, filter }] });
    engine = new FormulaEngine(doc);
    return sheetsOf(doc).get(0);
}

const column = (sheet: Y.Map<unknown>, col: number, rows: number) =>
    Array.from({ length: rows }, (_, row) => cellsOf(sheet).get(`${row}:${col}`)?.v ?? '');

describe('data tools', () => {
    it('sort by several columns, keeping ties in order and empty cells last', () => {
        const sheet = sheetWith([
            ['b', '2'],
            ['a', '9'],
            ['b', '1'],
            ['', '5'],
            ['a', '3'],
        ]);
        sortRange(sheet, 's1', engine!, { top: 0, left: 0, bottom: 4, right: 1 }, [
            { col: 0, ascending: true },
            { col: 1, ascending: false },
        ]);
        expect(column(sheet, 0, 5)).toEqual(['a', 'a', 'b', 'b', '']);
        expect(column(sheet, 1, 5)).toEqual(['9', '3', '2', '1', '5']);
    });

    it('remove duplicate rows by the chosen columns, keeping the first', () => {
        const sheet = sheetWith([
            ['x', '1'],
            ['y', '1'],
            ['x', '2'],
            ['x', '1'],
        ]);
        expect(removeDuplicates(sheet, 's1', engine!, { top: 0, left: 0, bottom: 3, right: 1 }, [0, 1])).toBe(1);
        expect(column(sheet, 1, 4)).toEqual(['1', '1', '2', '']);
        expect(removeDuplicates(sheet, 's1', engine!, { top: 0, left: 0, bottom: 3, right: 1 }, [0])).toBe(1);
        expect(column(sheet, 0, 4)).toEqual(['x', 'y', '', '']);
    });

    it('split text to columns, finding the separator, and trim whitespace', () => {
        const sheet = sheetWith([['Ada, Lovelace, 1815'], ['Alan,Turing'], ['  lots   of   space  ']]);
        expect(splitText(sheet, { top: 0, left: 0, bottom: 1, right: 0 }, 'auto')).toBe(2);
        expect([0, 1, 2].map((col) => cellsOf(sheet).get(`0:${col}`)?.v)).toEqual(['Ada', 'Lovelace', '1815']);
        expect(cellsOf(sheet).get('1:1')?.v).toBe('Turing');

        expect(trimWhitespace(sheet, { top: 0, left: 0, bottom: 5, right: 5 })).toBe(1);
        expect(cellsOf(sheet).get('2:0')?.v).toBe('lots of space');
    });

    it('filter by condition hides rows that don’t meet it', () => {
        const filter: FilterSpec = { top: 0, left: 0, bottom: 3, right: 0, hidden: {}, conditions: { '0': { condition: 'gt', values: ['10'] } } };
        const sheet = sheetWith([['Amount'], ['5'], ['20'], ['15']], filter);
        expect([...hiddenRows(sheet, 's1', engine!)]).toEqual([1]);
    });
});
