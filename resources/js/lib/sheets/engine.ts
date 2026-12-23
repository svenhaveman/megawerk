import { formatGeneral, formatPattern, PRESET_PATTERNS, type Formatted } from '@/lib/sheets/format';
import { cellsOf, COLS, parseKey, ROWS, sheetsOf, type Cell, type CellStyle, type NumberFormat } from '@/lib/sheets/model';
import { registerSparkline } from '@/lib/sheets/sparkline';
import { DetailedCellError, HyperFormula, type CellValue } from 'hyperformula';
import type * as Y from 'yjs';

export interface Display {
    text: string;
    /** Default alignment when the cell has none: numbers right, text left, booleans and errors centred. */
    align: 'left' | 'center' | 'right';
    error: boolean;
    /** From a colour in a custom format, e.g. [Red]. */
    color?: string;
}

registerSparkline();

const CONFIG = {
    // HyperFormula is used under its free GPL-3.0 licence, which AGPL-3.0 code may combine with.
    licenseKey: 'gpl-v3',
    dateFormats: ['DD-MM-YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD', 'DD-MM-YY', 'DD/MM/YY'],
    currencySymbol: ['€', '$', '£'],
    useStats: false,
    // As large as a sheet can grow.
    maxRows: ROWS,
    maxColumns: COLS,
};

/**
 * Keeps a HyperFormula workbook in step with the spreadsheet in Yjs: a full
 * reload when sheets are added, removed or renamed, otherwise only the cells
 * that changed are recalculated.
 */
export class FormulaEngine {
    private hf: HyperFormula = HyperFormula.buildEmpty(CONFIG);
    private sheetIds = new Map<string, number>();

    constructor(private doc: Y.Doc) {
        this.reload();
        sheetsOf(doc).observeDeep(this.onChange);
    }

    destroy(): void {
        sheetsOf(this.doc).unobserveDeep(this.onChange);
        this.hf.destroy();
    }

    reload(): void {
        this.hf.destroy();
        this.hf = HyperFormula.buildEmpty(CONFIG);
        this.sheetIds.clear();

        this.hf.batch(() => {
            for (const sheet of sheetsOf(this.doc).toArray()) {
                const name = this.hf.addSheet(sheet.get('name') as string);
                this.sheetIds.set(sheet.get('id') as string, this.hf.getSheetId(name)!);
            }
            for (const sheet of sheetsOf(this.doc).toArray()) {
                const id = sheet.get('id') as string;
                cellsOf(sheet).forEach((cell, key) => this.write(id, key, cell));
            }
        });
    }

    private onChange = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
        const cellEvents = events.filter((event) => event.target.parent && cellsOf(event.target.parent as Y.Map<unknown>) === event.target);
        if (cellEvents.length !== events.length) return this.reload();

        this.hf.batch(() => {
            for (const event of cellEvents) {
                const cells = event.target as Y.Map<Cell>;
                const id = (cells.parent as Y.Map<unknown>).get('id') as string;
                event.changes.keys.forEach((_change, key) => this.write(id, key, cells.get(key)));
            }
        });
    };

    private write(sheetId: string, key: string, cell: Cell | undefined): void {
        const sheet = this.sheetIds.get(sheetId);
        if (sheet === undefined) return;
        const { row, col } = parseKey(key);
        // "Plain text" cells are never parsed as numbers or formulas.
        const raw = !cell || cell.v === '' ? null : cell.st?.fmt === 'text' ? `'${cell.v}` : cell.v;
        this.hf.setCellContents({ sheet, row, col }, raw);
    }

    value(sheetId: string, row: number, col: number): CellValue {
        const sheet = this.sheetIds.get(sheetId);
        return sheet === undefined ? null : this.hf.getCellValue({ sheet, row, col });
    }

    display(sheetId: string, row: number, col: number, style: CellStyle | undefined): Display {
        const value = this.value(sheetId, row, col);
        const sheet = this.sheetIds.get(sheetId)!;

        if (value === null || value === undefined) return { text: '', align: 'left', error: false };
        if (value instanceof DetailedCellError) return { text: value.value, align: 'center', error: true };
        if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE', align: 'center', error: false };
        if (typeof value === 'string') {
            if (style?.fmt === 'custom' && style.pat) return { ...formatPattern(value, style.pat), align: 'left', error: false };
            return { text: value, align: 'left', error: false };
        }

        const inferred = this.hf.getCellValueDetailedType({ sheet, row, col });
        const fmt: NumberFormat = style?.fmt && style.fmt !== 'auto' && style.fmt !== 'text' ? style.fmt : (INFERRED[inferred as string] ?? 'auto');

        return { ...formatValue(value, fmt, style), align: 'right', error: false };
    }

    /** Evaluate a formula as if typed on the sheet; errors come back as null. */
    evaluate(sheetId: string, formula: string): CellValue {
        const sheet = this.sheetIds.get(sheetId);
        if (sheet === undefined) return null;
        try {
            const result = this.hf.calculateFormula(formula, sheet);
            const value = Array.isArray(result) ? result[0]?.[0] : result;
            return value instanceof DetailedCellError ? null : (value ?? null);
        } catch {
            return null;
        }
    }

    /** Every value a formula returns, e.g. all cells of "=Lists!A1:A20", row by row. */
    evaluateAll(sheetId: string, formula: string): CellValue[] {
        const sheet = this.sheetIds.get(sheetId);
        if (sheet === undefined) return [];
        try {
            const result = this.hf.calculateFormula(formula, sheet);
            return (Array.isArray(result) ? result.flat() : [result]).filter((value) => !(value instanceof DetailedCellError));
        } catch {
            return [];
        }
    }

    /** Whether a cell holds a date (typed or calculated as one, e.g. by TODAY()). */
    isDate(sheetId: string, row: number, col: number): boolean {
        const sheet = this.sheetIds.get(sheetId);
        if (sheet === undefined) return false;
        const type = this.hf.getCellValueDetailedType({ sheet, row, col });
        return type === 'NUMBER_DATE' || type === 'NUMBER_DATETIME';
    }

    /** Numeric values in a range, for the Sum / Average / Count summary. */
    numbers(sheetId: string, top: number, left: number, bottom: number, right: number): number[] {
        const found: number[] = [];
        for (let row = top; row <= bottom; row++) {
            for (let col = left; col <= right; col++) {
                const value = this.value(sheetId, row, col);
                if (typeof value === 'number') found.push(value);
            }
        }
        return found;
    }
}

/** Typed values that are recognised as they're parsed, e.g. "10%" or "€5" or "31-12-2025". */
const INFERRED: Record<string, NumberFormat> = {
    NUMBER_PERCENT: 'percent',
    NUMBER_CURRENCY: 'currency',
    NUMBER_DATE: 'date',
    NUMBER_DATETIME: 'datetime',
    NUMBER_TIME: 'time',
};

const fromSerial = (value: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86_400_000));

/** Show a number in one of the formats; dates and times follow the reader's locale. */
export function formatValue(value: number, fmt: NumberFormat, style?: CellStyle): Formatted {
    const decimals = style?.dp;
    switch (fmt) {
        case 'number':
        case 'percent':
        case 'scientific':
            return formatPattern(value, PRESET_PATTERNS[fmt](decimals ?? 2));
        case 'currency':
            return {
                text: value.toLocaleString(undefined, {
                    style: 'currency',
                    currency: style?.cur ?? 'EUR',
                    minimumFractionDigits: decimals ?? 2,
                    maximumFractionDigits: decimals ?? 2,
                }),
            };
        case 'date':
            return { text: fromSerial(value).toLocaleDateString(undefined, { timeZone: 'UTC' }) };
        case 'time':
            return { text: fromSerial(value).toLocaleTimeString(undefined, { timeZone: 'UTC' }) };
        case 'datetime':
            return { text: fromSerial(value).toLocaleString(undefined, { timeZone: 'UTC' }) };
        case 'duration':
            return formatPattern(value, PRESET_PATTERNS.duration());
        case 'custom':
            return formatPattern(value, style?.pat || 'General');
        default:
            return {
                text:
                    decimals === undefined
                        ? formatGeneral(value)
                        : value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false }),
            };
    }
}
