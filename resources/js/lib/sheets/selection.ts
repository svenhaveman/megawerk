import { cellName, COLS, ROWS } from '@/lib/sheets/model';

export interface Pos {
    row: number;
    col: number;
}

/** The anchor stays where the selection started; the focus moves with shift+arrows and dragging. */
export interface Selection {
    anchor: Pos;
    focus: Pos;
}

export interface Range {
    top: number;
    left: number;
    bottom: number;
    right: number;
}

export interface Editing extends Pos {
    value: string;
    /** "typing" started by typing over the cell, so arrow keys commit and move. */
    origin: 'typing' | 'explicit';
}

export const single = (pos: Pos): Selection => ({ anchor: pos, focus: pos });

export const rangeOf = ({ anchor, focus }: Selection): Range => ({
    top: Math.min(anchor.row, focus.row),
    bottom: Math.max(anchor.row, focus.row),
    left: Math.min(anchor.col, focus.col),
    right: Math.max(anchor.col, focus.col),
});

/** Keep a position on the sheet (its own size, or the largest a sheet can be). */
export const clamp = ({ row, col }: Pos, size: { rows: number; cols: number } = { rows: ROWS, cols: COLS }): Pos => ({
    row: Math.min(size.rows - 1, Math.max(0, row)),
    col: Math.min(size.cols - 1, Math.max(0, col)),
});

export function rangeName(selection: Selection): string {
    const range = rangeOf(selection);
    const start = cellName(range.top, range.left);
    return range.top === range.bottom && range.left === range.right ? start : `${start}:${cellName(range.bottom, range.right)}`;
}

/** "B3" or "A1:C4" typed in the name box. */
export function parseRangeName(text: string): Selection | null {
    const parse = (ref: string): Pos | null => {
        const match = ref
            .trim()
            .toUpperCase()
            .match(/^([A-Z]+)(\d+)$/);
        if (!match) return null;
        const col = [...match[1]].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
        return clamp({ row: Number(match[2]) - 1, col });
    };
    const [start, end = start] = text.split(':');
    const anchor = parse(start);
    const focus = parse(end);
    return anchor && focus ? { anchor, focus } : null;
}
