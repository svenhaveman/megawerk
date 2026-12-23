import { cellsOf, fromJSON, type Protection, sheetsOf } from '@/lib/sheets/model';
import { changeStructure } from '@/lib/sheets/operations';
import { mayEdit, protectionAt, touchedProtections } from '@/lib/sheets/protection';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

const totals: Protection = { id: 't', range: 'B2:B5', description: 'Totals', warningOnly: false, editors: [7], by: 1 };

function book(protections: Protection[]) {
    const doc = new Y.Doc();
    fromJSON(doc, { type: 'spreadsheet', sheets: [{ id: 's1', name: 'Sheet1', cells: {}, cols: {}, protected: protections }] });
    return { doc, sheet: sheetsOf(doc).get(0) };
}

/** The protections one change touches. */
function touched(doc: Y.Doc, change: () => void) {
    let found: Protection[] = [];
    const observe = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => (found = touchedProtections(doc, events));
    sheetsOf(doc).observeDeep(observe);
    doc.transact(change);
    sheetsOf(doc).unobserveDeep(observe);
    return found.map((each) => each.id);
}

describe('protected ranges', () => {
    it('cover their cells, and let their author, the owner and named people edit', () => {
        const { sheet } = book([totals]);
        expect(protectionAt(sheet, 2, 1)?.id).toBe('t');
        expect(protectionAt(sheet, 2, 2)).toBeUndefined();
        expect([mayEdit(totals, 1, false), mayEdit(totals, 7, false), mayEdit(totals, 9, true), mayEdit(totals, 9, false)]).toEqual([
            true,
            true,
            true,
            false,
        ]);
    });

    it('notice edits inside a protected range, and any change on a protected sheet', () => {
        const { doc, sheet } = book([totals]);
        expect(touched(doc, () => cellsOf(sheet).set('2:1', { v: 'x' }))).toEqual(['t']);
        expect(touched(doc, () => cellsOf(sheet).set('2:2', { v: 'x' }))).toEqual([]);

        const whole = book([{ ...totals, id: 'all', range: null }]);
        expect(touched(whole.doc, () => whole.sheet.set('frozenRows', 2))).toEqual(['all']);
        expect(touched(whole.doc, () => whole.sheet.set('protected', []))).toEqual([]);
    });

    it('move with inserted rows', () => {
        const { doc, sheet } = book([totals, { ...totals, id: 'all', range: null }]);
        changeStructure(doc, sheet, 'row', 0, 1);
        expect((sheet.get('protected') as Protection[]).map((each) => each.range)).toEqual(['B3:B6', null]);
    });
});
