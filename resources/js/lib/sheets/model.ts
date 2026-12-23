import * as Y from 'yjs';

/**
 * A spreadsheet in Yjs: an array of sheets, each a map holding its id, name,
 * column widths and cells. Cells are entries keyed "row:col" holding a plain
 * object, so two people editing different cells merge, and the same cell
 * resolves to the last write. The collaboration server
 * uses the same helpers to convert to and from the stored JSON.
 */
export type NumberFormat = 'auto' | 'number' | 'currency' | 'percent' | 'scientific' | 'date' | 'time' | 'datetime' | 'duration' | 'text' | 'custom';

export type BorderStyle = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';

export interface Border {
    s: BorderStyle;
    c: string;
}

export interface CellStyle {
    b?: boolean;
    i?: boolean;
    s?: boolean;
    u?: boolean;
    color?: string;
    bg?: string;
    align?: 'left' | 'center' | 'right';
    /** Text sits at the bottom of a cell by default. */
    valign?: 'top' | 'middle' | 'bottom';
    /** Text rotation in degrees (-90 to 90, positive tilts up), or letters stacked vertically. */
    rot?: number | 'stack';
    /** Overflow into empty neighbours (default), wrap onto more lines, or clip. */
    wrap?: 'overflow' | 'wrap' | 'clip';
    font?: string;
    /** Font size in points; 10 by default. */
    size?: number;
    fmt?: NumberFormat;
    /** Decimal places for number, currency, percent and scientific formats. */
    dp?: number;
    /** Currency code for the currency format, EUR by default. */
    cur?: string;
    /** Pattern for the custom format, e.g. "#,##0.00" or "dd mmm yyyy". */
    pat?: string;
    /** Borders on the cell's top, right, bottom and left edges. */
    bd?: { t?: Border; r?: Border; b?: Border; l?: Border };
}

export interface Cell {
    /** What the person typed: a number, text, or a formula starting with "=". */
    v: string;
    st?: CellStyle;
    /** Written by this pivot table, which rewrites it when its data changes. */
    pv?: string;
}

/** Data → Protect sheets and ranges. */
export interface Protection {
    id: string;
    /** A range in A1 notation, or null for the whole sheet. */
    range: string | null;
    description: string;
    /** Only warn before editing, instead of limiting who can edit. */
    warningOnly: boolean;
    /** Who may edit (besides the person who protected it and the owner). */
    editors: number[];
    /** The person who protected it. */
    by: number;
}

export type PivotSummary = 'SUM' | 'COUNTA' | 'COUNT' | 'COUNTUNIQUE' | 'AVERAGE' | 'MAX' | 'MIN';

/** A pivot table (Insert → Pivot table), written into the cells from its top-left corner. */
export interface PivotSpec {
    id: string;
    /** The data, with a header row, e.g. "Sales!A1:D200". */
    source: string;
    row: number;
    col: number;
    /** Columns of the data (0 = its first column) to group rows and columns by. */
    rows: { field: number; ascending: boolean }[];
    columns: { field: number; ascending: boolean }[];
    values: { field: number; summary: PivotSummary }[];
    totals: boolean;
}

/** A basic filter: the first row of the range holds the filter buttons. */
export interface FilterSpec {
    top: number;
    left: number;
    bottom: number;
    right: number;
    /** Per column, the displayed values whose rows are hidden. */
    hidden: Record<string, string[]>;
    /** Per column, a condition rows must meet to show (Filter by condition). */
    conditions?: Record<string, { condition: ConditionType; values: string[] }>;
}

export type ChartType = 'column' | 'bar' | 'line' | 'area' | 'combo' | 'pie' | 'scatter' | 'histogram';

export interface ChartSpec {
    id: string;
    type: ChartType;
    /** Data range in A1 notation, e.g. "A1:C12". */
    range: string;
    title: string;
    /** Use the first row as series names and the first column as labels. */
    headers: boolean;
    /** Stack series on top of each other, or as shares of 100% (column, bar and area). */
    stacked?: 'none' | 'normal' | 'percent';
    xTitle?: string;
    yTitle?: string;
    /** Per series, a colour other than the palette's (null keeps the default). */
    colors?: (string | null)[];
    /** A straight trend line through each series. */
    trendline?: boolean;
    legend?: 'auto' | 'bottom' | 'top' | 'right' | 'none';
    /** Position and size in pixels on the sheet. */
    x: number;
    y: number;
    w: number;
    h: number;
}

export type ConditionType =
    | 'empty'
    | 'notEmpty'
    | 'textContains'
    | 'textNotContains'
    | 'textStarts'
    | 'textEnds'
    | 'textIs'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'eq'
    | 'neq'
    | 'between'
    | 'notBetween'
    | 'formula';

/** A conditional formatting rule (Format → Conditional formatting); the first rule that applies to a cell wins. */
export interface ConditionalRule {
    id: string;
    /** In A1 notation, e.g. "B2:B100". */
    range: string;
    kind: 'single' | 'scale';
    condition?: ConditionType;
    /** One value, two for between, or a formula relative to the range's top-left cell. */
    values?: string[];
    style?: Pick<CellStyle, 'b' | 'i' | 's' | 'u' | 'color' | 'bg'>;
    /** Colour scale from the lowest to the highest number in the range, optionally through a midpoint. */
    scale?: { min: string; mid: string | null; max: string };
}

export type ValidationType = 'list' | 'listRange' | 'checkbox' | 'number' | 'text' | 'date' | 'formula';

export type ValidationCondition =
    | 'between'
    | 'notBetween'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'eq'
    | 'neq'
    | 'contains'
    | 'notContains'
    | 'is'
    | 'email'
    | 'url'
    | 'valid'
    | 'before'
    | 'after'
    | 'onOrBefore'
    | 'onOrAfter';

/** Data validation (Data → Data validation): what a range accepts. The last rule covering a cell applies. */
export interface ValidationRule {
    id: string;
    range: string;
    type: ValidationType;
    condition?: ValidationCondition;
    /**
     * list: the items; listRange: one range such as "Lists!A1:A20";
     * checkbox: optional checked and unchecked values; others: the values to compare with, or a formula.
     */
    values?: string[];
    /** Chip colours for list items, by position. */
    colors?: (string | null)[];
    /** Reject invalid input instead of marking it with a warning. */
    strict?: boolean;
    /** Shown beside the cell while it is selected. */
    help?: string;
}

/** Alternating colours (Format → Alternating colours) on a range, with an optional header and footer row. */
export interface Banding {
    id: string;
    range: string;
    header: boolean;
    footer: boolean;
    colors: { header: string; first: string; second: string; footer: string };
}

export interface SheetJSON {
    id: string;
    name: string;
    cells: Record<string, Cell>;
    cols: Record<string, number>;
    /** Row heights set by hand; other rows fit their contents. */
    rows?: Record<string, number>;
    /** How many rows and columns the sheet has; never fewer than its data needs. */
    rowCount?: number;
    colCount?: number;
    frozenRows?: number;
    frozenCols?: number;
    filter?: FilterSpec | null;
    /** Data → Filter views: named filters each person turns on for themselves. */
    filterViews?: (FilterSpec & { id: string; name: string })[];
    charts?: Record<string, ChartSpec>;
    cf?: ConditionalRule[];
    dv?: ValidationRule[];
    pivots?: PivotSpec[];
    protected?: Protection[];
    /** Merged ranges in A1 notation; the top-left cell holds the content. */
    merges?: string[];
    /** Tab colour. */
    color?: string | null;
    hidden?: boolean;
    bands?: Banding[];
}

/** A cell on a sheet, by the sheet's id (which survives renames). */
export interface CellRef {
    sheet: string;
    row: number;
    col: number;
}

export interface SpreadsheetJSON {
    type: 'spreadsheet';
    sheets: SheetJSON[];
    /** Where each comment thread is now, kept in step as rows and columns move; null once its cell is deleted. */
    commentCells?: Record<string, CellRef | null>;
}

/** The most rows and columns a sheet can grow to (column ZZ). */
export const ROWS = 50_000;
export const COLS = 702;
/** A new sheet's size; it grows with inserted rows and "Add more rows". */
export const NEW_ROWS = 1000;
export const NEW_COLS = 26;
export const DEFAULT_COL_WIDTH = 100;

export const cellKey = (row: number, col: number) => `${row}:${col}`;

export const parseKey = (key: string) => {
    const [row, col] = key.split(':').map(Number);
    return { row, col };
};

/** 0 → A, 25 → Z, 26 → AA. */
export function colName(col: number): string {
    let name = '';
    for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
}

export const cellName = (row: number, col: number) => `${colName(col)}${row + 1}`;

export const sheetsOf = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>('sheets');

export const cellsOf = (sheet: Y.Map<unknown>) => sheet.get('cells') as Y.Map<Cell>;

export const colsOf = (sheet: Y.Map<unknown>) => sheet.get('cols') as Y.Map<number>;

export const chartsOf = (sheet: Y.Map<unknown>) => sheet.get('charts') as Y.Map<ChartSpec>;

/** Hand-set row heights; missing on sheets made before rows could be resized. */
export const rowsOf = (sheet: Y.Map<unknown>) => sheet.get('rows') as Y.Map<number> | undefined;

export const commentCellsOf = (doc: Y.Doc) => doc.getMap<CellRef | null>('commentCells');

export function createSheet({
    id,
    name,
    cells = {},
    cols = {},
    rows = {},
    rowCount,
    colCount,
    frozenRows = 0,
    frozenCols = 0,
    filter = null,
    filterViews = [],
    charts = {},
    cf = [],
    dv = [],
    color = null,
    hidden = false,
    merges = [],
    pivots = [],
    protected: protections = [],
    bands = [],
}: Partial<SheetJSON> & { id: string; name: string }): Y.Map<unknown> {
    const sheet = new Y.Map<unknown>();
    sheet.set('id', id);
    sheet.set('name', name);
    const cellMap = new Y.Map<Cell>();
    Object.entries(cells).forEach(([key, cell]) => cellMap.set(key, cell));
    sheet.set('cells', cellMap);
    const colMap = new Y.Map<number>();
    Object.entries(cols).forEach(([key, width]) => colMap.set(key, width));
    sheet.set('cols', colMap);
    const rowMap = new Y.Map<number>();
    Object.entries(rows).forEach(([key, height]) => rowMap.set(key, height));
    sheet.set('rows', rowMap);
    if (rowCount !== undefined) sheet.set('rowCount', rowCount);
    if (colCount !== undefined) sheet.set('colCount', colCount);
    sheet.set('frozenRows', frozenRows);
    sheet.set('frozenCols', frozenCols);
    sheet.set('filter', filter);
    if (filterViews.length) sheet.set('filterViews', filterViews);
    const chartMap = new Y.Map<ChartSpec>();
    Object.entries(charts).forEach(([key, chart]) => chartMap.set(key, chart));
    sheet.set('charts', chartMap);
    sheet.set('cf', cf);
    sheet.set('dv', dv);
    sheet.set('color', color);
    sheet.set('merges', merges);
    sheet.set('pivots', pivots);
    sheet.set('protected', protections);
    sheet.set('hidden', hidden);
    sheet.set('bands', bands);
    return sheet;
}

export function fromJSON(doc: Y.Doc, json: SpreadsheetJSON): void {
    doc.transact(() => {
        sheetsOf(doc).push(json.sheets.map((sheet) => createSheet(sheet)));
        Object.entries(json.commentCells ?? {}).forEach(([thread, cell]) => commentCellsOf(doc).set(thread, cell));
    });
}

export function sheetJSON(sheet: Y.Map<unknown>): SheetJSON {
    return {
        id: sheet.get('id') as string,
        name: sheet.get('name') as string,
        cells: cellsOf(sheet).toJSON(),
        cols: colsOf(sheet).toJSON(),
        rows: rowsOf(sheet)?.toJSON() ?? {},
        rowCount: sheet.get('rowCount') as number | undefined,
        colCount: sheet.get('colCount') as number | undefined,
        frozenRows: (sheet.get('frozenRows') as number | undefined) ?? 0,
        frozenCols: (sheet.get('frozenCols') as number | undefined) ?? 0,
        filter: (sheet.get('filter') as FilterSpec | null | undefined) ?? null,
        filterViews: (sheet.get('filterViews') as SheetJSON['filterViews']) ?? [],
        charts: (sheet.get('charts') as Y.Map<ChartSpec> | undefined)?.toJSON() ?? {},
        cf: (sheet.get('cf') as ConditionalRule[] | undefined) ?? [],
        dv: (sheet.get('dv') as ValidationRule[] | undefined) ?? [],
        color: (sheet.get('color') as string | null | undefined) ?? null,
        hidden: (sheet.get('hidden') as boolean | undefined) ?? false,
        merges: (sheet.get('merges') as string[] | undefined) ?? [],
        pivots: (sheet.get('pivots') as PivotSpec[] | undefined) ?? [],
        protected: (sheet.get('protected') as Protection[] | undefined) ?? [],
        bands: (sheet.get('bands') as Banding[] | undefined) ?? [],
    };
}

export function toJSON(doc: Y.Doc): SpreadsheetJSON {
    return { type: 'spreadsheet', sheets: sheetsOf(doc).toArray().map(sheetJSON), commentCells: commentCellsOf(doc).toJSON() };
}

/** How big a sheet is: its own size, grown to fit its data, within the maximum. */
export function sizeOf(sheet: Y.Map<unknown>): { rows: number; cols: number } {
    let [lastRow, lastCol] = [-1, -1];
    cellsOf(sheet).forEach((_cell, key) => {
        const { row, col } = parseKey(key);
        if (row > lastRow) lastRow = row;
        if (col > lastCol) lastCol = col;
    });
    const rows = (sheet.get('rowCount') as number | undefined) ?? NEW_ROWS;
    const cols = (sheet.get('colCount') as number | undefined) ?? NEW_COLS;
    return { rows: Math.min(ROWS, Math.max(rows, lastRow + 1, 1)), cols: Math.min(COLS, Math.max(cols, lastCol + 1, 1)) };
}
