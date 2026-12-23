import { createDecorator, meets, scaleColor } from '@/lib/sheets/conditional';
import { FormulaEngine } from '@/lib/sheets/engine';
import { type Banding, type Cell, type ConditionalRule, fromJSON, sheetsOf } from '@/lib/sheets/model';
import { changeStructure } from '@/lib/sheets/operations';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

function sheetWith(values: string[][], cf: ConditionalRule[] = [], bands: Banding[] = []) {
    const cells: Record<string, Cell> = {};
    values.forEach((row, r) => row.forEach((v, c) => v !== '' && (cells[`${r}:${c}`] = { v })));
    const doc = new Y.Doc();
    fromJSON(doc, { type: 'spreadsheet', sheets: [{ id: 's1', name: 'Sheet1', cells, cols: {}, cf, bands }] });
    engine = new FormulaEngine(doc);
    return { doc, sheet: sheetsOf(doc).get(0) };
}

describe('conditions', () => {
    it('compare numbers, text (ignoring case) and emptiness', () => {
        expect(meets(5, '5', 'gt', ['3'])).toBe(true);
        expect(meets('5', '5', 'gt', ['3'])).toBe(false);
        expect(meets(5, '5', 'between', ['10', '1'])).toBe(true);
        expect(meets(5, '5', 'notBetween', ['1', '4'])).toBe(true);
        expect(meets('Overdue', 'Overdue', 'textContains', ['due'])).toBe(true);
        expect(meets('Paid', 'Paid', 'eq', ['paid'])).toBe(true);
        expect(meets(null, '', 'empty', [])).toBe(true);
    });

    it('scale colours run from the lowest to the highest value, through a midpoint', () => {
        expect(scaleColor(0, 0, 10, { min: '#ffffff', mid: null, max: '#000000' })).toBe('#ffffff');
        expect(scaleColor(10, 0, 10, { min: '#ffffff', mid: null, max: '#000000' })).toBe('#000000');
        expect(scaleColor(5, 0, 10, { min: '#ff0000', mid: '#00ff00', max: '#0000ff' })).toBe('#00ff00');
    });
});

describe('decorating cells', () => {
    const rule = (extra: Partial<ConditionalRule>): ConditionalRule => ({ id: 'r', range: 'A1:A4', kind: 'single', ...extra });

    it('applies the first rule that matches, with custom formulas relative to the range', () => {
        const { sheet } = sheetWith(
            [['10'], ['50'], ['90'], ['x']],
            [
                rule({ id: 'big', condition: 'gt', values: ['80'], style: { bg: '#ff0000' } }),
                rule({ id: 'f', condition: 'formula', values: ['=A1>=50'], style: { b: true } }),
            ],
        );
        const decorate = createDecorator(sheet, 's1', engine!)!;
        expect(decorate(0, 0, undefined)).toBeUndefined();
        expect(decorate(1, 0, { i: true })).toEqual({ i: true, b: true });
        expect(decorate(2, 0, undefined)).toEqual({ bg: '#ff0000' });
    });

    it('stripes alternating colours under the cell’s own fill, with a bold header row', () => {
        const colors = { header: '#111111', first: '#ffffff', second: '#eeeeee', footer: '#222222' };
        const { sheet } = sheetWith([['h'], ['a'], ['b'], ['c']], [], [{ id: 'b', range: 'A1:A4', header: true, footer: false, colors }]);
        const decorate = createDecorator(sheet, 's1', engine!)!;
        expect(decorate(0, 0, undefined)).toEqual({ bg: '#111111', b: true });
        expect(decorate(1, 0, undefined)?.bg).toBe('#ffffff');
        expect(decorate(2, 0, undefined)?.bg).toBe('#eeeeee');
        expect(decorate(3, 0, { bg: '#00ff00' })?.bg).toBe('#00ff00');
    });

    it('is not needed on a sheet without rules, and rules follow inserted rows', () => {
        const { doc, sheet } = sheetWith([['1']], [rule({ condition: 'notEmpty', style: { bg: '#00ff00' } })]);
        expect(createDecorator(sheetWith([['1']]).sheet, 's1', engine!)).toBeUndefined();

        changeStructure(doc, sheet, 'row', 0, 2);
        expect((sheet.get('cf') as ConditionalRule[])[0].range).toBe('A3:A6');
    });
});
