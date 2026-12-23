import { FormulaEngine } from '@/lib/sheets/engine';
import { fromJSON } from '@/lib/sheets/model';
import { sheetPreview } from '@/lib/sheets/preview';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

describe('spreadsheet thumbnails', () => {
    it('show the top-left of the first visible sheet with formulas worked out', () => {
        const doc = new Y.Doc();
        fromJSON(doc, {
            type: 'spreadsheet',
            sheets: [
                { id: 'hidden', name: 'Hidden', cells: { '0:0': { v: 'secret' } }, cols: {}, hidden: true },
                {
                    id: 's1',
                    name: 'Sheet1',
                    cells: { '0:0': { v: 'Total', st: { b: true, fmt: 'number' } }, '0:1': { v: '=2*21' }, '500:0': { v: 'far below' } },
                    cols: { '1': 900 },
                    merges: ['A1:B1'],
                },
            ],
        });
        engine = new FormulaEngine(doc);

        const preview = sheetPreview(doc, engine)!;

        expect(preview.cells['0:0']).toEqual({ t: 'Total', st: { b: true } });
        expect(preview.cells['0:1']).toEqual({ t: '42', a: 'right' });
        // Only the columns that fit: A (100) and the wide B (900).
        expect(preview.cols).toEqual([100, 900]);
        expect(Object.values(preview.cells).map((cell) => cell.t)).not.toContain('far below');
        expect(preview).toMatchObject({ merges: ['A1:B1'], computed: true });
    });
});
