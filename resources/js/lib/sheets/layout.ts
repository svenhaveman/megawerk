import { type FormulaEngine } from '@/lib/sheets/engine';
import { cellsOf, type CellStyle, COLS, colsOf, DEFAULT_COL_WIDTH, parseKey, ROWS, rowsOf } from '@/lib/sheets/model';
import type * as Y from 'yjs';

/** The default row: 21px for 10pt Arial. */
export const DEFAULT_ROW_HEIGHT = 21;
export const MIN_ROW_HEIGHT = 8;
/** Space left and right of the text in a cell. */
export const CELL_PADDING = 4;

export const FONTS = ['Arial', 'Courier New', 'Georgia', 'Times New Roman', 'Trebuchet MS', 'Verdana'] as const;
export const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 18, 24, 36] as const;

export const fontPx = (style?: CellStyle) => Math.round((style?.size ?? 10) * (4 / 3));
export const lineHeight = (style?: CellStyle) => Math.ceil(fontPx(style) * 1.2);
export const cssFont = (style?: CellStyle) =>
    `${style?.i ? 'italic ' : ''}${style?.b ? 'bold ' : ''}${fontPx(style)}px ${style?.font ? `"${style.font}", ` : ''}Arial, sans-serif`;

let canvas: CanvasRenderingContext2D | null | undefined;
const measured = new Map<string, number>();

/** Text width in pixels; an estimate where there's no canvas (tests, the collaboration server). */
export function textWidth(text: string, font: string, px: number): number {
    if (canvas === undefined) canvas = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    if (!canvas) return text.length * px * 0.55;
    const key = `${font}|${text}`;
    let width = measured.get(key);
    if (width === undefined) {
        canvas.font = font;
        width = canvas.measureText(text).width;
        if (measured.size > 20_000) measured.clear();
        measured.set(key, width);
    }
    return width;
}

/** How many lines `text` takes when wrapped at `width` pixels, breaking at spaces (and inside words that don't fit). */
export function wrappedLines(text: string, style: CellStyle | undefined, width: number): number {
    const font = cssFont(style);
    const px = fontPx(style);
    const room = Math.max(1, width - 2 * CELL_PADDING);
    let lines = 0;
    for (const paragraph of text.split('\n')) {
        let line = 0;
        let count = 1;
        for (const word of paragraph.split(/(\s+)/)) {
            const size = textWidth(word, font, px);
            if (line + size <= room || line === 0) {
                line += size;
                // A single word wider than the cell breaks across lines.
                while (line > room) {
                    count++;
                    line -= room;
                }
            } else if (/^\s+$/.test(word)) {
                continue;
            } else {
                count++;
                line = size;
                while (line > room) {
                    count++;
                    line -= room;
                }
            }
        }
        lines += count;
    }
    return lines;
}

/**
 * Every row's height: hand-set where someone dragged it, otherwise tall
 * enough for its largest font and its wrapped text.
 */
export function computeRowHeights(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine): number[] {
    const heights = new Array<number>(ROWS).fill(DEFAULT_ROW_HEIGHT);
    const manual = rowsOf(sheet);
    const widths = colsOf(sheet);

    cellsOf(sheet).forEach((cell, key) => {
        const style = cell.st;
        if (!style || (!style.size && style.wrap !== 'wrap' && style.rot === undefined) || cell.v === '') return;
        const { row, col } = parseKey(key);
        if (row >= ROWS || col >= COLS) return;
        if (style.rot !== undefined && style.rot !== 0) {
            // Rotated text needs the height of its slant; stacked text a line per character.
            const text = engine.display(sheetId, row, col, style).text;
            const width = textWidth(text, cssFont(style), fontPx(style));
            const angle = style.rot === 'stack' ? 0 : (Math.abs(style.rot) * Math.PI) / 180;
            const needed = style.rot === 'stack' ? text.length * lineHeight(style) : width * Math.sin(angle) + lineHeight(style) * Math.cos(angle);
            heights[row] = Math.max(heights[row], Math.ceil(needed) + 8);
            return;
        }
        let lines = 1;
        if (style.wrap === 'wrap') {
            const text = engine.display(sheetId, row, col, style).text;
            lines = wrappedLines(text, style, widths.get(String(col)) ?? DEFAULT_COL_WIDTH);
        }
        heights[row] = Math.max(heights[row], lines * lineHeight(style) + 5);
    });

    manual?.forEach((height, row) => {
        if (Number(row) < ROWS) heights[Number(row)] = height;
    });
    return heights;
}
