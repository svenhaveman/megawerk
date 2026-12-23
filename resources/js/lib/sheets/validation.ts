import { parseChartRange } from '@/lib/sheets/charts';
import { type FormulaEngine } from '@/lib/sheets/engine';
import { formatGeneral } from '@/lib/sheets/format';
import { cellKey, cellsOf, type ValidationCondition, type ValidationRule, type ValidationType } from '@/lib/sheets/model';
import { shiftFormula } from '@/lib/sheets/references';
import { type Range } from '@/lib/sheets/selection';
import type * as Y from 'yjs';

export const validationRulesOf = (sheet: Y.Map<unknown>) => (sheet.get('dv') as ValidationRule[] | undefined) ?? [];

/** The criteria offered in the data validation panel. */
export const CRITERIA: { type: ValidationType; condition?: ValidationCondition; label: string; inputs: 0 | 1 | 2 }[] = [
    { type: 'list', label: 'Dropdown', inputs: 0 },
    { type: 'listRange', label: 'Dropdown (from a range)', inputs: 1 },
    { type: 'checkbox', label: 'Checkbox', inputs: 0 },
    { type: 'text', condition: 'contains', label: 'Text contains', inputs: 1 },
    { type: 'text', condition: 'notContains', label: 'Text does not contain', inputs: 1 },
    { type: 'text', condition: 'is', label: 'Text is exactly', inputs: 1 },
    { type: 'text', condition: 'email', label: 'Text is valid email', inputs: 0 },
    { type: 'text', condition: 'url', label: 'Text is valid URL', inputs: 0 },
    { type: 'date', condition: 'valid', label: 'Is valid date', inputs: 0 },
    { type: 'date', condition: 'eq', label: 'Date is', inputs: 1 },
    { type: 'date', condition: 'before', label: 'Date is before', inputs: 1 },
    { type: 'date', condition: 'onOrBefore', label: 'Date is on or before', inputs: 1 },
    { type: 'date', condition: 'after', label: 'Date is after', inputs: 1 },
    { type: 'date', condition: 'onOrAfter', label: 'Date is on or after', inputs: 1 },
    { type: 'date', condition: 'between', label: 'Date is between', inputs: 2 },
    { type: 'date', condition: 'notBetween', label: 'Date is not between', inputs: 2 },
    { type: 'number', condition: 'gt', label: 'Greater than', inputs: 1 },
    { type: 'number', condition: 'gte', label: 'Greater than or equal to', inputs: 1 },
    { type: 'number', condition: 'lt', label: 'Less than', inputs: 1 },
    { type: 'number', condition: 'lte', label: 'Less than or equal to', inputs: 1 },
    { type: 'number', condition: 'eq', label: 'Is equal to', inputs: 1 },
    { type: 'number', condition: 'neq', label: 'Is not equal to', inputs: 1 },
    { type: 'number', condition: 'between', label: 'Is between', inputs: 2 },
    { type: 'number', condition: 'notBetween', label: 'Is not between', inputs: 2 },
    { type: 'formula', label: 'Custom formula is', inputs: 1 },
];

export const criterionOf = (rule: Pick<ValidationRule, 'type' | 'condition'>) =>
    CRITERIA.find((each) => each.type === rule.type && (each.condition ?? null) === (rule.condition ?? null)) ?? CRITERIA[0];

/** Chip colours offered for dropdown items. */
export const CHIP_COLORS = ['#e8eaed', '#c6dbe1', '#d4edbc', '#ffe5a0', '#ffcfc9', '#e6cff2', '#bfe1f6', '#ffc8aa'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_PATTERN = /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i;

/** The values a checkbox writes when ticked and unticked. */
export function checkboxValues(rule: ValidationRule): { checked: string; unchecked: string } {
    const [checked, unchecked] = rule.values ?? [];
    return checked ? { checked, unchecked: unchecked ?? '' } : { checked: 'TRUE', unchecked: 'FALSE' };
}

/** What the grid needs to draw a validated cell. */
export type ValidationView =
    | { kind: 'checkbox'; checked: boolean; invalid: boolean }
    | { kind: 'dropdown'; color: string | null; invalid: boolean }
    | { kind: 'plain'; invalid: boolean };

interface Located {
    rule: ValidationRule;
    area: Range;
}

/**
 * Checks cells against a sheet's validation rules. Results are cached, so
 * make a new validator whenever the spreadsheet changes.
 */
export class Validator {
    private rules: Located[];
    private items = new Map<string, string[]>();
    private views = new Map<string, ValidationView | undefined>();

    constructor(
        private sheet: Y.Map<unknown>,
        private sheetId: string,
        private engine: FormulaEngine,
    ) {
        this.rules = validationRulesOf(sheet).flatMap((rule) => {
            const area = parseChartRange(rule.range);
            return area ? [{ rule, area }] : [];
        });
    }

    get empty(): boolean {
        return this.rules.length === 0;
    }

    /** The rule that applies to a cell: the last one added that covers it. */
    ruleAt(row: number, col: number): Located | undefined {
        for (let i = this.rules.length - 1; i >= 0; i--) {
            const { area } = this.rules[i];
            if (row >= area.top && row <= area.bottom && col >= area.left && col <= area.right) return this.rules[i];
        }
        return undefined;
    }

    /** A dropdown's choices: its own list, or the distinct values in its range. */
    itemsOf(rule: ValidationRule): string[] {
        if (rule.type === 'list') return (rule.values ?? []).filter((item) => item !== '');
        if (rule.type !== 'listRange' || !rule.values?.[0]) return [];
        if (!this.items.has(rule.id)) {
            const values = this.engine.evaluateAll(this.sheetId, `=${rule.values[0]}`);
            const texts = values
                .filter((value) => value !== null && value !== '')
                .map((value) =>
                    typeof value === 'number' ? formatGeneral(value) : typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : String(value),
                );
            this.items.set(rule.id, [...new Set(texts)]);
        }
        return this.items.get(rule.id)!;
    }

    /** Whether `raw` (what's typed, or the cell's current content) would be valid at this cell. */
    accepts(row: number, col: number, raw: string): boolean {
        const located = this.ruleAt(row, col);
        if (!located || raw === '') return true;
        const { rule, area } = located;
        const value = this.valueOf(raw);
        const text = raw.trim();
        const lower = text.toLowerCase();
        const resolve = (input: string | undefined) => {
            if (input === undefined) return NaN;
            const result = input.startsWith('=') ? this.engine.evaluate(this.sheetId, input) : Number(input);
            return typeof result === 'number' ? result : NaN;
        };
        const dateOf = (input: string | undefined) => {
            if (input === undefined) return NaN;
            const result = input.startsWith('=')
                ? this.engine.evaluate(this.sheetId, input)
                : this.engine.evaluate(this.sheetId, `=DATEVALUE("${input.replace(/"/g, '')}")`);
            return typeof result === 'number' ? Math.floor(result) : NaN;
        };
        const [a, b] = rule.values ?? [];

        switch (rule.type) {
            case 'list':
            case 'listRange':
                return this.itemsOf(rule).some((item) => item.toLowerCase() === lower);
            case 'checkbox': {
                const { checked, unchecked } = checkboxValues(rule);
                return [checked, unchecked].some((option) => option.toLowerCase() === lower);
            }
            case 'text':
                switch (rule.condition) {
                    case 'contains':
                        return lower.includes((a ?? '').toLowerCase());
                    case 'notContains':
                        return !lower.includes((a ?? '').toLowerCase());
                    case 'is':
                        return text === (a ?? '');
                    case 'email':
                        return EMAIL.test(text);
                    case 'url':
                        return URL_PATTERN.test(text);
                    default:
                        return true;
                }
            case 'number':
                return typeof value === 'number' && compare(value, rule.condition, resolve(a), resolve(b));
            case 'date': {
                const date = typeof value === 'number' && this.looksLikeDate(raw) ? Math.floor(value) : NaN;
                if (Number.isNaN(date)) return false;
                return rule.condition === 'valid' || compare(date, rule.condition, dateOf(a), dateOf(b));
            }
            case 'formula': {
                if (!a) return true;
                const result = this.engine.evaluate(this.sheetId, shiftFormula(a, row - area.top, col - area.left));
                return result === true || (typeof result === 'number' && result !== 0);
            }
        }
    }

    /** How the grid should draw a cell, or undefined when no rule covers it. */
    view(row: number, col: number): ValidationView | undefined {
        const key = `${row}:${col}`;
        if (this.views.has(key)) return this.views.get(key);
        const located = this.ruleAt(row, col);
        let result: ValidationView | undefined;
        if (located) {
            const raw = cellsOf(this.sheet).get(cellKey(row, col))?.v ?? '';
            const shown = raw.startsWith('=') ? this.shown(row, col) : raw;
            const invalid = !this.accepts(row, col, shown);
            const { rule } = located;
            if (rule.type === 'checkbox') {
                result = { kind: 'checkbox', checked: shown.toLowerCase() === checkboxValues(rule).checked.toLowerCase(), invalid };
            } else if (rule.type === 'list' || rule.type === 'listRange') {
                const index = rule.type === 'list' ? (rule.values ?? []).findIndex((item) => item.toLowerCase() === shown.toLowerCase()) : -1;
                result = { kind: 'dropdown', color: index >= 0 ? (rule.colors?.[index] ?? null) : null, invalid };
            } else {
                result = { kind: 'plain', invalid };
            }
        }
        this.views.set(key, result);
        return result;
    }

    /** The value a typed string becomes: numbers, booleans and recognised dates are parsed, as when entered. */
    private valueOf(raw: string): unknown {
        if (raw.startsWith('=')) return this.engine.evaluate(this.sheetId, raw);
        const parsed = this.engine.evaluate(this.sheetId, `=VALUE("${raw.replace(/"/g, '""')}")`);
        return typeof parsed === 'number' ? parsed : raw;
    }

    private looksLikeDate(raw: string): boolean {
        if (raw.startsWith('=')) return true;
        return /[-/]/.test(raw) && typeof this.engine.evaluate(this.sheetId, `=DATEVALUE("${raw.replace(/"/g, '')}")`) === 'number';
    }

    private shown(row: number, col: number): string {
        const value = this.engine.value(this.sheetId, row, col);
        if (typeof value === 'number') return formatGeneral(value);
        if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
        return value === null || value === undefined ? '' : String(value);
    }
}

function compare(value: number, condition: ValidationCondition | undefined, a: number, b: number): boolean {
    switch (condition) {
        case 'gt':
        case 'after':
            return value > a;
        case 'gte':
        case 'onOrAfter':
            return value >= a;
        case 'lt':
        case 'before':
            return value < a;
        case 'lte':
        case 'onOrBefore':
            return value <= a;
        case 'eq':
            return value === a;
        case 'neq':
            return value !== a;
        case 'between':
        case 'notBetween': {
            const within = value >= Math.min(a, b) && value <= Math.max(a, b);
            return condition === 'between' ? within : !within;
        }
        default:
            return true;
    }
}

/** The message shown for invalid input. */
export function describeRule(rule: ValidationRule): string {
    const [a, b] = rule.values ?? [];
    const criterion = criterionOf(rule);
    switch (rule.type) {
        case 'list':
        case 'listRange':
            return 'Input must be an item on the specified list';
        case 'checkbox':
            return 'Input must be a checkbox value';
        case 'formula':
            return 'Input must satisfy the formula';
        case 'text':
            if (rule.condition === 'email') return 'Input must be a valid email address';
            if (rule.condition === 'url') return 'Input must be a valid URL';
            return `Input must be text that ${criterion.label.replace(/^Text /, '').toLowerCase()} "${a ?? ''}"`;
        default: {
            const what = rule.type === 'date' ? 'a date' : 'a number';
            if (rule.condition === 'valid') return 'Input must be a valid date';
            const words = criterion.label.replace(/^(Date is|Is) /, '').toLowerCase();
            return `Input must be ${what} ${words} ${rule.condition === 'between' || rule.condition === 'notBetween' ? `${a} and ${b}` : a}`;
        }
    }
}
