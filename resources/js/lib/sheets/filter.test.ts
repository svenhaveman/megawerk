import { FormulaEngine } from '@/lib/sheets/engine';
import { columnValues, dataRegion, hiddenRows, shiftFilter, viewsOf } from '@/lib/sheets/filter';
import { type Cell, fromJSON, sheetsOf, toJSON } from '@/lib/sheets/model';
import { changeStructure, duplicateSheet } from '@/lib/sheets/operations';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

const rows = [
    ['Fruit', 'Kg'],
    ['apple', '2'],
    ['pear', '=1+1'],
    ['fig', '5'],
    ['apple', '1'],
];

function sheetWithData(filter: object | null = null) {
    const cells: Record<string, Cell> = {};
    rows.forEach((values, row) => values.forEach((v, col) => (cells[`${row}:${col}`] = { v })));
    const doc = new Y.Doc();
    fromJSON(doc, { type: 'spreadsheet', sheets: [{ id: 's1', name: 'Sheet1', cells, cols: {}, filter: filter as never }] });
    engine = new FormulaEngine(doc);
    return { doc, sheet: sheetsOf(doc).get(0) };
}

const filter = (hidden: Record<string, string[]> = {}) => ({ top: 0, left: 0, bottom: 4, right: 1, hidden });

describe('filters', () => {
    it('finds the block of data around a cell', () => {
        const { sheet } = sheetWithData();
        expect(dataRegion(sheet, { top: 2, left: 1, bottom: 2, right: 1 })).toEqual({ top: 0, left: 0, bottom: 4, right: 1 });
    });

    it('hides rows whose displayed value is unticked, computed values included', () => {
        const { sheet } = sheetWithData(filter({ '0': ['apple'], '1': ['2'] }));
        // Rows 1 and 4 are apples; row 2 shows 2 (from =1+1).
        expect([...hiddenRows(sheet, 's1', engine!)].sort()).toEqual([1, 2, 4]);
    });

    it('lists distinct values with counts, header excluded', () => {
        const { sheet } = sheetWithData(filter());
        expect(columnValues(sheet, 's1', engine!, 0)).toEqual([
            { value: 'apple', count: 2 },
            { value: 'fig', count: 1 },
            { value: 'pear', count: 1 },
        ]);
    });

    it('follows inserted and deleted rows and columns', () => {
        expect(shiftFilter(filter({ '1': ['x'] }), 'row', 0, 2)).toMatchObject({ top: 2, bottom: 6 });
        expect(shiftFilter(filter(), 'row', 2, 3)).toMatchObject({ top: 0, bottom: 7 });
        expect(shiftFilter(filter(), 'row', 0, -1)).toBeNull();
        expect(shiftFilter(filter({ '1': ['x'] }), 'col', 0, 1)).toMatchObject({ left: 1, right: 2, hidden: { '2': ['x'] } });
    });

    it('moves with structure changes and survives saving and duplicating', () => {
        const { doc, sheet } = sheetWithData(filter({ '0': ['fig'] }));
        sheet.set('frozenRows', 1);

        changeStructure(doc, sheet, 'row', 0, 1);
        duplicateSheet(doc, sheet);

        const saved = toJSON(doc).sheets;
        expect(saved[0].filter).toMatchObject({ top: 1, bottom: 5 });
        expect(saved[1].filter).toMatchObject({ top: 1, hidden: { '0': ['fig'] } });
        expect(saved[1].frozenRows).toBe(1);
    });

    it('keeps filter views apart from the sheet filter, follows inserted rows and saves them', () => {
        const { doc, sheet } = sheetWithData(filter({ '0': ['apple'] }));
        sheet.set('filterViews', [{ ...filter({ '0': ['fig'] }), id: 'v1', name: 'No figs' }]);
        const [view] = viewsOf(sheet);

        expect([...hiddenRows(sheet, 's1', engine!, view)]).toEqual([3]);
        expect([...hiddenRows(sheet, 's1', engine!)].sort()).toEqual([1, 4]);

        changeStructure(doc, sheet, 'row', 0, 1);
        expect(viewsOf(sheet)[0]).toMatchObject({ top: 1, bottom: 5, name: 'No figs' });
        expect(toJSON(doc).sheets[0].filterViews).toEqual(viewsOf(sheet));
    });
});
