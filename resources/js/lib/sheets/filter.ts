import { meets } from '@/lib/sheets/conditional';
import { type FormulaEngine } from '@/lib/sheets/engine';
import { cellKey, cellsOf, COLS, type FilterSpec, ROWS } from '@/lib/sheets/model';
import { type Axis } from '@/lib/sheets/references';
import { type Range } from '@/lib/sheets/selection';
import type * as Y from 'yjs';

export const filterOf = (sheet: Y.Map<unknown>) => (sheet.get('filter') as FilterSpec | null | undefined) ?? null;

/** A filter view: a named filter saved with the sheet, that each person turns on for themselves. */
export interface FilterView extends FilterSpec {
    id: string;
    name: string;
}

export const viewsOf = (sheet: Y.Map<unknown>) => (sheet.get('filterViews') as FilterView[] | null | undefined) ?? [];

const textAt = (sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine, row: number, col: number) => {
    const cell = cellsOf(sheet).get(cellKey(row, col));
    return cell ? engine.display(sheetId, row, col, cell.st).text : '';
};

/** "Create a filter" on one cell covers the block of data around it. */
export function dataRegion(sheet: Y.Map<unknown>, around: Range): Range {
    const cells = cellsOf(sheet);
    const filled = (row: number, col: number) => cells.has(cellKey(row, col));
    const rowHas = (row: number, region: Range) =>
        row >= 0 && row < ROWS && Array.from({ length: region.right - region.left + 1 }, (_, i) => region.left + i).some((col) => filled(row, col));
    const colHas = (col: number, region: Range) =>
        col >= 0 && col < COLS && Array.from({ length: region.bottom - region.top + 1 }, (_, i) => region.top + i).some((row) => filled(row, col));

    const region = { ...around };
    let grew = true;
    while (grew) {
        grew = false;
        if (rowHas(region.top - 1, region)) {
            region.top--;
            grew = true;
        }
        if (rowHas(region.bottom + 1, region)) {
            region.bottom++;
            grew = true;
        }
        if (colHas(region.left - 1, region)) {
            region.left--;
            grew = true;
        }
        if (colHas(region.right + 1, region)) {
            region.right++;
            grew = true;
        }
    }
    return region;
}

/** Rows a filter hides: any column's condition excludes the row's displayed value. */
export function hiddenRows(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine, filter: FilterSpec | null = filterOf(sheet)): Set<number> {
    const hidden = new Set<number>();
    if (!filter) return hidden;

    const conditions = Object.entries(filter.hidden)
        .filter(([, values]) => values.length)
        .map(([col, values]) => [Number(col), new Set(values)] as const);

    const rules = Object.entries(filter.conditions ?? {}).map(([col, rule]) => [Number(col), rule] as const);

    for (let row = filter.top + 1; row <= filter.bottom; row++) {
        if (conditions.some(([col, values]) => values.has(textAt(sheet, sheetId, engine, row, col)))) hidden.add(row);
        else if (
            rules.some(
                ([col, rule]) => !meets(engine.value(sheetId, row, col), textAt(sheet, sheetId, engine, row, col), rule.condition, rule.values),
            )
        )
            hidden.add(row);
    }
    return hidden;
}

/** Each distinct displayed value in a filter column with how often it occurs, for the checklist. */
export function columnValues(
    sheet: Y.Map<unknown>,
    sheetId: string,
    engine: FormulaEngine,
    col: number,
    filter: FilterSpec | null = filterOf(sheet),
): { value: string; count: number }[] {
    if (!filter) return [];

    const counts = new Map<string, number>();
    for (let row = filter.top + 1; row <= filter.bottom; row++) {
        const value = textAt(sheet, sheetId, engine, row, col);
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) =>
            a.value === '' ? 1 : b.value === '' ? -1 : a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: 'base' }),
        );
}

/** Keep a filter on the same data when rows or columns are inserted or deleted. Returns null when its header row is deleted. */
export function shiftFilter(filter: FilterSpec, axis: Axis, index: number, count: number): FilterSpec | null {
    const [low, high] = axis === 'row' ? (['top', 'bottom'] as const) : (['left', 'right'] as const);
    const next = { ...filter, hidden: { ...filter.hidden } };
    const moved = (value: number) => (count < 0 && value >= index && value < index - count ? null : value >= index ? value + count : value);

    if (axis === 'row' && count < 0 && filter.top >= index && filter.top < index - count) return null;

    const start = moved(next[low]);
    const end = moved(next[high]);
    next[low] = start ?? index;
    next[high] = end ?? index - 1;
    if (next[high] < next[low]) return null;

    if (axis === 'col') {
        next.hidden = {};
        for (const [col, values] of Object.entries(filter.hidden)) {
            const shifted = moved(Number(col));
            if (shifted !== null) next.hidden[String(shifted)] = values;
        }
        if (filter.conditions) {
            next.conditions = {};
            for (const [col, rule] of Object.entries(filter.conditions)) {
                const shifted = moved(Number(col));
                if (shifted !== null) next.conditions[String(shifted)] = rule;
            }
        }
    }
    return next;
}
