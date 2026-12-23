import { FormulaEngine } from '@/lib/sheets/engine';
import { type Cell, fromJSON, sheetsOf, type ValidationRule } from '@/lib/sheets/model';
import { changeStructure } from '@/lib/sheets/operations';
import { describeRule, Validator } from '@/lib/sheets/validation';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

let engine: FormulaEngine | null = null;
afterEach(() => engine?.destroy());

function book(dv: ValidationRule[], cells: Record<string, Cell> = {}, lists: Record<string, Cell> = {}) {
    const doc = new Y.Doc();
    fromJSON(doc, {
        type: 'spreadsheet',
        sheets: [
            { id: 's1', name: 'Sheet1', cells, cols: {}, dv },
            { id: 's2', name: 'Lists', cells: lists, cols: {} },
        ],
    });
    engine = new FormulaEngine(doc);
    const sheet = sheetsOf(doc).get(0);
    return { doc, sheet, validator: new Validator(sheet, 's1', engine) };
}

const rule = (extra: Partial<ValidationRule>): ValidationRule => ({ id: 'r', range: 'A1:A10', type: 'list', ...extra });

describe('dropdowns and checkboxes', () => {
    it('accept only listed items, ignoring case, from a list or from a range on another sheet', () => {
        const { validator } = book(
            [rule({ values: ['Open', 'Done'] }), rule({ id: 'r2', range: 'B1:B10', type: 'listRange', values: ['Lists!A1:A3'] })],
            {},
            { '0:0': { v: 'Red' }, '1:0': { v: 'Green' }, '2:0': { v: 'Red' } },
        );
        expect(validator.accepts(0, 0, 'done')).toBe(true);
        expect(validator.accepts(0, 0, 'Maybe')).toBe(false);
        expect(validator.accepts(0, 0, '')).toBe(true);
        expect(validator.itemsOf(validator.ruleAt(0, 1)!.rule)).toEqual(['Red', 'Green']);
        expect(validator.accepts(0, 1, 'Blue')).toBe(false);
        expect(validator.accepts(20, 0, 'anything')).toBe(true);
    });

    it('draw checkboxes ticked by their checked value, and mark other values invalid', () => {
        const { validator } = book([rule({ type: 'checkbox' })], { '0:0': { v: 'TRUE' }, '1:0': { v: 'FALSE' }, '2:0': { v: 'yes' } });
        expect(validator.view(0, 0)).toEqual({ kind: 'checkbox', checked: true, invalid: false });
        expect(validator.view(1, 0)).toEqual({ kind: 'checkbox', checked: false, invalid: false });
        expect(validator.view(2, 0)).toEqual({ kind: 'checkbox', checked: false, invalid: true });
        expect(validator.view(3, 0)).toEqual({ kind: 'checkbox', checked: false, invalid: false });
    });

    it('give dropdown chips their item’s colour', () => {
        const { validator } = book([rule({ values: ['Open', 'Done'], colors: [null, '#d4edbc'] })], { '0:0': { v: 'Done' }, '1:0': { v: 'Nope' } });
        expect(validator.view(0, 0)).toEqual({ kind: 'dropdown', color: '#d4edbc', invalid: false });
        expect(validator.view(1, 0)).toEqual({ kind: 'dropdown', color: null, invalid: true });
    });
});

describe('criteria', () => {
    it('check numbers, text, dates and custom formulas', () => {
        const { validator } = book([
            rule({ type: 'number', condition: 'between', values: ['1', '10'] }),
            rule({ id: 'mail', range: 'B1:B10', type: 'text', condition: 'email' }),
            rule({ id: 'day', range: 'C1:C10', type: 'date', condition: 'after', values: ['2025-01-01'] }),
            rule({ id: 'f', range: 'D1:D10', type: 'formula', values: ['=LEN(D1)<=3'] }),
        ]);
        expect(validator.accepts(0, 0, '5')).toBe(true);
        expect(validator.accepts(0, 0, '11')).toBe(false);
        expect(validator.accepts(0, 0, 'five')).toBe(false);
        expect(validator.accepts(0, 1, 'ada@example.com')).toBe(true);
        expect(validator.accepts(0, 1, 'ada@example')).toBe(false);
        expect(validator.accepts(0, 2, '2025-02-01')).toBe(true);
        expect(validator.accepts(0, 2, '2024-12-31')).toBe(false);
        expect(validator.accepts(0, 2, '45')).toBe(false);
    });

    it('describe what is expected', () => {
        expect(describeRule(rule({ type: 'number', condition: 'between', values: ['1', '10'] }))).toBe('Input must be a number between 1 and 10');
        expect(describeRule(rule({ type: 'date', condition: 'after', values: ['2025-01-01'] }))).toBe('Input must be a date after 2025-01-01');
        expect(describeRule(rule({ type: 'text', condition: 'contains', values: ['@'] }))).toBe('Input must be text that contains "@"');
    });

    it('follow inserted rows, including a dropdown’s source range', () => {
        const { doc, sheet } = book([rule({ type: 'listRange', values: ['Sheet1!F1:F5'] })]);
        changeStructure(doc, sheet, 'row', 0, 2);
        expect((sheet.get('dv') as ValidationRule[])[0]).toMatchObject({ range: 'A3:A12', values: ['Sheet1!F3:F7'] });
    });
});
