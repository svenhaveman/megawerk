import { colName, type ChartSpec, type ChartType } from '@/lib/sheets/model';
import { adjustForStructure, type StructureChange } from '@/lib/sheets/references';
import { parseRangeName, rangeName, rangeOf, type Range } from '@/lib/sheets/selection';

export interface Series {
    name: string;
    values: (number | null)[];
}

export interface ChartData {
    /** One label per point, from the first column when it holds text. */
    labels: string[];
    /** Scatter charts plot the first series across and the others up. */
    series: Series[];
}

/** What a chart needs from a cell: the text people see and the computed value. */
export type CellReader = (row: number, col: number) => { text: string; value: unknown };

/** Eight series at most, one per categorical colour; more is unreadable anyway. */
export const MAX_SERIES = 8;
const MAX_POINTS = 1000;

export const CHART_TYPES: { type: ChartType; label: string }[] = [
    { type: 'column', label: 'Column' },
    { type: 'bar', label: 'Bar' },
    { type: 'line', label: 'Line' },
    { type: 'area', label: 'Area' },
    { type: 'combo', label: 'Combo' },
    { type: 'pie', label: 'Pie' },
    { type: 'scatter', label: 'Scatter' },
    { type: 'histogram', label: 'Histogram' },
];

/** A least-squares straight line through the points (x = position when there's no x value); null with fewer than two. */
export function trend(values: (number | null)[], xs?: (number | null)[]): { slope: number; intercept: number } | null {
    const points = values.flatMap((y, index) => {
        const x = xs ? xs[index] : index;
        return y === null || x === null || x === undefined ? [] : [[x, y] as const];
    });
    if (points.length < 2) return null;
    const n = points.length;
    const [sx, sy] = points.reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0]);
    const [sxx, sxy] = points.reduce(([a, b], [x, y]) => [a + x * x, b + x * y], [0, 0]);
    const denominator = n * sxx - sx * sx;
    if (denominator === 0) return null;
    const slope = (n * sxy - sx * sy) / denominator;
    return { slope, intercept: (sy - slope * sx) / n };
}

/** Buckets for a histogram of all the numbers: about √n of them (5 to 20), on round boundaries. */
export function histogram(numbers: number[]): { label: string; count: number }[] {
    if (!numbers.length) return [];
    const min = Math.min(...numbers);
    const max = Math.max(...numbers);
    if (min === max) return [{ label: String(min), count: numbers.length }];
    const wanted = Math.min(20, Math.max(5, Math.ceil(Math.sqrt(numbers.length))));
    const raw = (max - min) / wanted;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const width = [1, 2, 2.5, 5, 10].map((step) => step * magnitude).find((step) => step >= raw)!;
    const start = Math.floor(min / width) * width;
    const buckets = Math.ceil((max - start) / width + 1e-9) || 1;
    const counts = new Array<number>(buckets).fill(0);
    for (const value of numbers) counts[Math.min(buckets - 1, Math.floor((value - start) / width))]++;
    const round = (value: number) => Number(value.toPrecision(12));
    return counts.map((count, index) => ({ label: `${round(start + index * width)}–${round(start + (index + 1) * width)}`, count }));
}

export function parseChartRange(text: string): Range | null {
    const selection = parseRangeName(text);
    return selection ? rangeOf(selection) : null;
}

export const chartRangeName = (range: Range) =>
    rangeName({ anchor: { row: range.top, col: range.left }, focus: { row: range.bottom, col: range.right } });

/**
 * Turns a block of cells into chart series: every
 * numeric column is a series, a first column of text supplies the labels and,
 * with headers on, the first row names the series. Rows hidden by a filter are left out.
 */
export function chartData(range: Range, headers: boolean, read: CellReader, hidden: Set<number> = new Set()): ChartData {
    const rows: number[] = [];
    for (let row = range.top; row <= range.bottom && rows.length <= MAX_POINTS; row++) if (!hidden.has(row)) rows.push(row);
    const body = headers ? rows.slice(1) : rows;
    const isNumber = (row: number, col: number) => typeof read(row, col).value === 'number';

    const firstIsLabels = range.right > range.left && body.some((row) => read(row, range.left).text !== '' && !isNumber(row, range.left));
    const valueCols: number[] = [];
    for (let col = firstIsLabels ? range.left + 1 : range.left; col <= range.right; col++) {
        if (body.some((row) => isNumber(row, col))) valueCols.push(col);
    }

    return {
        labels: body.map((row, index) => (firstIsLabels ? read(row, range.left).text : String(index + 1))),
        series: valueCols.slice(0, MAX_SERIES).map((col) => ({
            name: (headers && rows.length ? read(rows[0], col).text : '') || colName(col),
            values: body.map((row) => (isNumber(row, col) ? (read(row, col).value as number) : null)),
        })),
    };
}

/** Lines suit long or time-like runs of points; columns everything else. */
export function suggestChartType(data: ChartData): ChartType {
    return data.labels.length > 12 ? 'line' : 'column';
}

/** Keep a range (a chart's data, a conditional format, alternating colours) on the same cells when rows or columns move; null when it is deleted. */
export function shiftRangeText(range: string, sheetName: string, change: StructureChange): string | null {
    const shifted = adjustForStructure(`=${range}`, sheetName, change);
    return shifted.includes('#REF!') ? null : shifted.slice(1);
}

/** Where a new chart goes: just right of its data, level with its top row. */
export function placeChart(range: Range, lefts: (col: number) => number, top: (row: number) => number): Pick<ChartSpec, 'x' | 'y' | 'w' | 'h'> {
    return { x: lefts(range.right + 1) + 24, y: top(range.top), w: 480, h: 300 };
}
