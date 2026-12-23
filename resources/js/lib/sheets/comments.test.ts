import { adoptThreads, locateThread } from '@/lib/sheets/comments';
import { commentCellsOf, fromJSON, sheetsOf, toJSON } from '@/lib/sheets/model';
import { changeStructure, deleteSheet } from '@/lib/sheets/operations';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

function book() {
    const doc = new Y.Doc();
    fromJSON(doc, {
        type: 'spreadsheet',
        sheets: [
            { id: 's1', name: 'Sheet1', cells: {}, cols: {} },
            { id: 's2', name: 'Sheet2', cells: {}, cols: {} },
        ],
    });
    return doc;
}

const thread = (id: string, sheet: string, row: number, col: number) => ({ id, anchor: { sheet, row, col } });

describe('comment positions', () => {
    it('sit where they were made until an editor records them, then move with inserted rows and columns', () => {
        const doc = book();
        const t1 = thread('t1', 's1', 2, 1);
        expect(locateThread(doc, t1)).toEqual(t1.anchor);

        expect(adoptThreads(doc, [t1])).toBe(true);
        expect(adoptThreads(doc, [t1])).toBe(false);

        changeStructure(doc, sheetsOf(doc).get(0), 'row', 0, 2);
        changeStructure(doc, sheetsOf(doc).get(0), 'col', 1, 1);
        expect(locateThread(doc, t1)).toEqual({ sheet: 's1', row: 4, col: 2 });

        // Changes on another sheet leave it alone.
        changeStructure(doc, sheetsOf(doc).get(1), 'row', 0, 5);
        expect(locateThread(doc, t1)).toEqual({ sheet: 's1', row: 4, col: 2 });
    });

    it('are lost with a deleted row or sheet, and travel with the spreadsheet JSON', () => {
        const doc = book();
        adoptThreads(doc, [thread('t1', 's1', 3, 0), thread('t2', 's2', 0, 0), thread('t3', 's1', 9, 0)]);

        changeStructure(doc, sheetsOf(doc).get(0), 'row', 2, -3);
        deleteSheet(doc, sheetsOf(doc).get(1));

        expect(locateThread(doc, thread('t1', 's1', 3, 0))).toBeNull();
        expect(locateThread(doc, thread('t2', 's2', 0, 0))).toBeNull();
        expect(locateThread(doc, thread('t3', 's1', 9, 0))).toEqual({ sheet: 's1', row: 6, col: 0 });

        const copy = new Y.Doc();
        fromJSON(copy, toJSON(doc));
        expect(commentCellsOf(copy).toJSON()).toEqual(commentCellsOf(doc).toJSON());
    });
});
