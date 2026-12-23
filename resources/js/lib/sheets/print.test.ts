import { FormulaEngine } from '@/lib/sheets/engine';
import { fromJSON, sheetsOf } from '@/lib/sheets/model';
import { DEFAULT_PRINT, printDocument, sheetTable } from '@/lib/sheets/print';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

describe('printing', () => {
    it('lays the used part of a sheet out as a table with its formatting, merges and results', () => {
        const doc = new Y.Doc();
        fromJSON(doc, {
            type: 'spreadsheet',
            sheets: [
                {
                    id: 's1',
                    name: 'Sheet1',
                    cells: { '0:0': { v: 'Title <b>', st: { b: true } }, '1:0': { v: '2' }, '1:1': { v: '=A2*3' } },
                    cols: { '0': 150 },
                    merges: ['A1:B1'],
                },
            ],
        });
        engine = new FormulaEngine(doc);
        const html = sheetTable(sheetsOf(doc).get(0), 's1', engine, null, DEFAULT_PRINT);

        expect(html).toContain('<td rowspan="1" colspan="2" style="text-align:left;font-weight:700');
        expect(html).toContain('Title &lt;b&gt;');
        expect(html).toContain('>6</td>');
        expect(html).toContain('<col style="width:150px">');
        expect(printDocument('Budget', [{ name: 'Sheet1', html }], { ...DEFAULT_PRINT, orientation: 'landscape' })).toContain(
            '@page { size: A4 landscape',
        );
    });
});
