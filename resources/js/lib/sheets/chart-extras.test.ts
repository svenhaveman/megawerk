import { histogram, trend } from '@/lib/sheets/charts';
import { FormulaEngine } from '@/lib/sheets/engine';
import { fromJSON } from '@/lib/sheets/model';
import { parseSparkline } from '@/lib/sheets/sparkline';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

describe('chart extras', () => {
    it('fit a trend line through the points', () => {
        expect(trend([1, 3, 5, null, 9])).toEqual({ slope: 2, intercept: 1 });
        expect(trend([4])).toBeNull();
    });

    it('bucket numbers for a histogram on round boundaries', () => {
        const buckets = histogram([1, 2, 2, 3, 9, 10, 10, 11, 25]);
        expect(buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(9);
        expect(buckets[0].label).toBe('0–5');
    });

    it('read sparklines, which the formula engine accepts without an error', () => {
        expect(parseSparkline('=SPARKLINE(A1:A5, {"charttype","column";"color","red"})')).toMatchObject({
            data: 'A1:A5',
            type: 'column',
            color: 'red',
        });
        expect(parseSparkline('=SPARKLINE(B2:M2)')).toMatchObject({ type: 'line', color: null });
        expect(parseSparkline('=SUM(A1)')).toBeNull();

        const doc = new Y.Doc();
        fromJSON(doc, {
            type: 'spreadsheet',
            sheets: [{ id: 's1', name: 'Sheet1', cells: { '0:0': { v: '1' }, '0:1': { v: '=SPARKLINE(A1:A1)' } }, cols: {} }],
        });
        engine = new FormulaEngine(doc);
        expect(engine.display('s1', 0, 1, undefined)).toMatchObject({ error: false });
        expect(engine.evaluateAll('s1', '=A1:A1')).toEqual([1]);
    });
});
