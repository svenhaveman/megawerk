import { parseChartRange } from '@/lib/sheets/charts';
import { type FormulaEngine } from '@/lib/sheets/engine';
import { type Banding, type CellStyle, type ConditionalRule, type ConditionType } from '@/lib/sheets/model';
import { shiftFormula } from '@/lib/sheets/references';
import { type Range } from '@/lib/sheets/selection';
import type * as Y from 'yjs';

export const conditionalRulesOf = (sheet: Y.Map<unknown>) => (sheet.get('cf') as ConditionalRule[] | undefined) ?? [];
export const bandingsOf = (sheet: Y.Map<unknown>) => (sheet.get('bands') as Banding[] | undefined) ?? [];

export const CONDITIONS: { value: ConditionType; label: string; inputs: 0 | 1 | 2 }[] = [
    { value: 'notEmpty', label: 'Is not empty', inputs: 0 },
    { value: 'empty', label: 'Is empty', inputs: 0 },
    { value: 'textContains', label: 'Text contains', inputs: 1 },
    { value: 'textNotContains', label: 'Text does not contain', inputs: 1 },
    { value: 'textStarts', label: 'Text starts with', inputs: 1 },
    { value: 'textEnds', label: 'Text ends with', inputs: 1 },
    { value: 'textIs', label: 'Text is exactly', inputs: 1 },
    { value: 'gt', label: 'Greater than', inputs: 1 },
    { value: 'gte', label: 'Greater than or equal to', inputs: 1 },
    { value: 'lt', label: 'Less than', inputs: 1 },
    { value: 'lte', label: 'Less than or equal to', inputs: 1 },
    { value: 'eq', label: 'Is equal to', inputs: 1 },
    { value: 'neq', label: 'Is not equal to', inputs: 1 },
    { value: 'between', label: 'Is between', inputs: 2 },
    { value: 'notBetween', label: 'Is not between', inputs: 2 },
    { value: 'formula', label: 'Custom formula is', inputs: 1 },
];

/** Alternating colour presets: header, first and second row. */
export const BANDING_PRESETS: Banding['colors'][] = [
    { header: '#bdbdbd', first: '#ffffff', second: '#f3f3f3', footer: '#dedede' },
    { header: '#5b95f9', first: '#ffffff', second: '#e8f0fe', footer: '#acc9fe' },
    { header: '#26a69a', first: '#ffffff', second: '#ddf2f0', footer: '#8cd3cd' },
    { header: '#f7cb4d', first: '#ffffff', second: '#fef8e3', footer: '#fce8b2' },
    { header: '#e67c73', first: '#ffffff', second: '#fdeceb', footer: '#f2b8b3' },
    { header: '#8e7cc3', first: '#ffffff', second: '#f1effa', footer: '#cbc1e8' },
];

const inside = (row: number, col: number, area: Range) => row >= area.top && row <= area.bottom && col >= area.left && col <= area.right;

function mix(from: string, to: string, t: number): string {
    const channel = (hex: string, at: number) => parseInt(hex.slice(1 + at * 2, 3 + at * 2), 16);
    return `#${[0, 1, 2]
        .map((at) =>
            Math.round(channel(from, at) + (channel(to, at) - channel(from, at)) * Math.min(1, Math.max(0, t)))
                .toString(16)
                .padStart(2, '0'),
        )
        .join('')}`;
}

/** A cell's colour on a scale from the range's lowest to highest number. */
export function scaleColor(value: number, min: number, max: number, scale: NonNullable<ConditionalRule['scale']>): string {
    const t = max === min ? 0.5 : (value - min) / (max - min);
    if (!scale.mid) return mix(scale.min, scale.max, t);
    return t < 0.5 ? mix(scale.min, scale.mid, t * 2) : mix(scale.mid, scale.max, (t - 0.5) * 2);
}

/** Whether a cell's value meets a single-colour rule's condition. */
export function meets(value: unknown, text: string, condition: ConditionType, values: unknown[]): boolean {
    const lower = text.toLowerCase();
    const [a, b] = values;
    const target = String(a ?? '').toLowerCase();
    const num = (input: unknown) => (typeof input === 'number' ? input : input === '' || input === null || input === undefined ? NaN : Number(input));
    const isNumber = typeof value === 'number';

    switch (condition) {
        case 'empty':
            return text === '';
        case 'notEmpty':
            return text !== '';
        case 'textContains':
            return lower.includes(target);
        case 'textNotContains':
            return !lower.includes(target);
        case 'textStarts':
            return lower.startsWith(target);
        case 'textEnds':
            return lower.endsWith(target);
        case 'textIs':
            return lower === target;
        case 'gt':
            return isNumber && value > num(a);
        case 'gte':
            return isNumber && value >= num(a);
        case 'lt':
            return isNumber && value < num(a);
        case 'lte':
            return isNumber && value <= num(a);
        case 'eq':
            return isNumber && !Number.isNaN(num(a)) ? value === num(a) : lower === target;
        case 'neq':
            return isNumber && !Number.isNaN(num(a)) ? value !== num(a) : lower !== target;
        case 'between':
        case 'notBetween': {
            const [low, high] = [num(a), num(b)].sort((x, y) => x - y);
            const within = isNumber && value >= low && value <= high;
            return condition === 'between' ? within : isNumber && !within;
        }
        case 'formula':
            return a === true || (typeof a === 'number' && a !== 0);
    }
}

type Decorator = (row: number, col: number, style: CellStyle | undefined) => CellStyle | undefined;

/**
 * Alternating colours under a cell's own fill, then the first conditional
 * rule that applies on top. Results are cached, so make
 * a new decorator whenever the spreadsheet changes. Undefined when the sheet
 * has neither, so the grid can skip empty cells.
 */
export function createDecorator(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine): Decorator | undefined {
    const rules = conditionalRulesOf(sheet).flatMap((rule) => {
        const area = parseChartRange(rule.range);
        return area ? [{ rule, area }] : [];
    });
    const bands = bandingsOf(sheet).flatMap((band) => {
        const area = parseChartRange(band.range);
        return area ? [{ band, area }] : [];
    });
    if (!rules.length && !bands.length) return undefined;

    const extremes = new Map<string, { min: number; max: number } | null>();
    const rangeOf = (id: string, area: Range) => {
        if (!extremes.has(id)) {
            const numbers = engine.numbers(sheetId, area.top, area.left, Math.min(area.bottom, area.top + 20_000), area.right);
            extremes.set(id, numbers.length ? { min: Math.min(...numbers), max: Math.max(...numbers) } : null);
        }
        return extremes.get(id)!;
    };
    const resolve = (input: string, offset: [number, number]) =>
        input.startsWith('=') ? engine.evaluate(sheetId, shiftFormula(input, offset[0], offset[1])) : input;
    const cache = new Map<string, CellStyle | undefined>();

    return (row, col, own) => {
        const key = `${row}:${col}`;
        if (cache.has(key)) return cache.get(key);

        let style = own;
        const banded = bands.find(({ area }) => inside(row, col, area));
        if (banded) {
            const { band, area } = banded;
            const bg =
                band.header && row === area.top
                    ? band.colors.header
                    : band.footer && row === area.bottom
                      ? band.colors.footer
                      : (row - area.top - (band.header ? 1 : 0)) % 2 === 0
                        ? band.colors.first
                        : band.colors.second;
            style = { bg, ...(band.header && row === area.top ? { b: true } : {}), ...style };
        }

        for (const { rule, area } of rules) {
            if (!inside(row, col, area)) continue;
            const value = engine.value(sheetId, row, col);
            if (rule.kind === 'scale' && rule.scale) {
                const extent = typeof value === 'number' ? rangeOf(rule.id, area) : null;
                if (!extent) continue;
                style = { ...style, bg: scaleColor(value as number, extent.min, extent.max, rule.scale) };
                break;
            }
            if (!rule.condition) continue;
            const offset: [number, number] = [row - area.top, col - area.left];
            const text = value === null || value === undefined ? '' : engine.display(sheetId, row, col, own).text;
            const inputs = (rule.values ?? []).map((input) => resolve(input, rule.condition === 'formula' ? offset : [0, 0]));
            if (meets(value, text, rule.condition, inputs)) {
                style = { ...style, ...rule.style };
                break;
            }
        }

        cache.set(key, style);
        return style;
    };
}
