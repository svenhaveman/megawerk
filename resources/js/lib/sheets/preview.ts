import { type FormulaEngine } from '@/lib/sheets/engine';
import { DEFAULT_ROW_HEIGHT } from '@/lib/sheets/layout';
import { cellsOf, type CellStyle, colsOf, DEFAULT_COL_WIDTH, rowsOf, sheetsOf } from '@/lib/sheets/model';
import type * as Y from 'yjs';

/** Cell styles a thumbnail draws. */
export type PreviewStyle = Pick<CellStyle, 'b' | 'i' | 's' | 'u' | 'color' | 'bg' | 'align' | 'font' | 'size'>;

export interface PreviewCell {
    /** What the cell shows. */
    t?: string;
    st?: PreviewStyle;
    /** Alignment when the cell sets none. */
    a?: 'left' | 'center' | 'right';
    /** Colour from a custom number format, e.g. [Red]. */
    c?: string;
    /** An error such as #DIV/0!. */
    e?: boolean;
}

/** The top-left of a spreadsheet's first sheet, as its thumbnail shows it (see App\Support\Drive\Preview). */
export interface SheetPreview {
    type: 'spreadsheet';
    cols: number[];
    rows: number[];
    cells: Record<string, PreviewCell>;
    merges: string[];
    /** Whether formulas were worked out; the server alone leaves them empty. */
    computed: boolean;
}

// The same part of the sheet as the server cuts (App\Support\Drive\Preview).
const MOST_ROWS = 40;
const MOST_COLS = 15;
const WIDTH = 1000;
const HEIGHT = 700;
const STYLES = ['b', 'i', 's', 'u', 'color', 'bg', 'align', 'font', 'size'] as const;

function sizes(set: Y.Map<number> | undefined, fallback: number, most: number, space: number): number[] {
    const found: number[] = [];
    for (let index = 0, total = 0; index < most && total < space; index++) {
        const size = set?.get(String(index)) ?? fallback;
        found.push(size);
        total += size;
    }
    return found;
}

/** The thumbnail of a spreadsheet, with formulas worked out: made by the editor and the collaboration server as they save. */
export function sheetPreview(doc: Y.Doc, engine: FormulaEngine): SheetPreview | null {
    const sheets = sheetsOf(doc).toArray();
    const sheet = sheets.find((candidate) => !candidate.get('hidden')) ?? sheets[0];
    if (!sheet) return null;

    const sheetId = sheet.get('id') as string;
    const cols = sizes(colsOf(sheet), DEFAULT_COL_WIDTH, MOST_COLS, WIDTH);
    const rows = sizes(rowsOf(sheet), DEFAULT_ROW_HEIGHT, MOST_ROWS, HEIGHT);
    const cells: Record<string, PreviewCell> = {};

    for (let row = 0; row < rows.length; row++) {
        for (let col = 0; col < cols.length; col++) {
            const key = `${row}:${col}`;
            const style = cellsOf(sheet).get(key)?.st;
            const shown = engine.display(sheetId, row, col, style);
            const st = Object.fromEntries(STYLES.filter((name) => style?.[name] !== undefined).map((name) => [name, style![name]])) as PreviewStyle;
            const hasStyle = Object.keys(st).length > 0;
            if (!shown.text && !hasStyle) continue;
            cells[key] = {
                ...(shown.text ? { t: shown.text.slice(0, 200) } : {}),
                ...(hasStyle ? { st } : {}),
                ...(shown.align !== 'left' ? { a: shown.align } : {}),
                ...(shown.color ? { c: shown.color } : {}),
                ...(shown.error ? { e: true } : {}),
            };
        }
    }

    return { type: 'spreadsheet', cols, rows, cells, merges: (sheet.get('merges') as string[] | undefined) ?? [], computed: true };
}
