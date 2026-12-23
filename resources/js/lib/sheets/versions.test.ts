import { type SpreadsheetJSON } from '@/lib/sheets/model';
import { changedCells } from '@/lib/sheets/versions';
import { describe, expect, it } from 'vitest';

const book = (cells: SpreadsheetJSON['sheets'][number]['cells']): SpreadsheetJSON => ({
    type: 'spreadsheet',
    sheets: [{ id: 's1', name: 'Sheet1', cells, cols: {} }],
});

describe('version changes', () => {
    it('finds edited, restyled, added and cleared cells', () => {
        const before = book({ '0:0': { v: 'a' }, '0:1': { v: '1' }, '0:2': { v: 'x' }, '0:3': { v: 'same' } });
        const after = book({ '0:0': { v: 'b' }, '0:1': { v: '1', st: { b: true } }, '1:0': { v: 'new' }, '0:3': { v: 'same' } });

        expect([...changedCells(after, before, 's1')].sort()).toEqual(['0:0', '0:1', '0:2', '1:0']);
    });

    it('shows nothing for the first version or an unknown sheet', () => {
        expect(changedCells(book({ '0:0': { v: 'a' } }), null, 's1').size).toBe(0);
        expect(changedCells(book({ '0:0': { v: 'a' } }), book({}), 'nope').size).toBe(0);
    });
});
