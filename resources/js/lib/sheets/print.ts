import { createDecorator } from '@/lib/sheets/conditional';
import { type FormulaEngine } from '@/lib/sheets/engine';
import { computeRowHeights, fontPx } from '@/lib/sheets/layout';
import { cellKey, cellsOf, type CellStyle, colName, colsOf, DEFAULT_COL_WIDTH } from '@/lib/sheets/model';
import { mergesOf, usedExtent } from '@/lib/sheets/operations';
import { type Range } from '@/lib/sheets/selection';
import type * as Y from 'yjs';

export interface PrintOptions {
    orientation: 'portrait' | 'landscape';
    paper: 'A4' | 'letter';
    /** Shrink to the page width. */
    fit: boolean;
    gridlines: boolean;
    /** Column letters and row numbers. */
    headings: boolean;
}

export const DEFAULT_PRINT: PrintOptions = { orientation: 'portrait', paper: 'A4', fit: true, gridlines: false, headings: false };

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BORDER = {
    thin: '1px solid',
    medium: '2px solid',
    thick: '3px solid',
    dashed: '1px dashed',
    dotted: '1px dotted',
    double: '3px double',
} as const;

function cellCss(style: CellStyle | undefined, align: string): string {
    const css: string[] = [`text-align:${style?.align ?? align}`];
    if (style?.b) css.push('font-weight:700');
    if (style?.i) css.push('font-style:italic');
    const decoration = [style?.u && 'underline', style?.s && 'line-through'].filter(Boolean).join(' ');
    if (decoration) css.push(`text-decoration:${decoration}`);
    if (style?.color) css.push(`color:${style.color}`);
    if (style?.bg) css.push(`background:${style.bg}`);
    if (style?.font) css.push(`font-family:"${style.font}",Arial,sans-serif`);
    if (style?.size) css.push(`font-size:${fontPx(style)}px`);
    css.push(`vertical-align:${style?.valign === 'top' ? 'top' : style?.valign === 'middle' ? 'middle' : 'bottom'}`);
    css.push(style?.wrap === 'wrap' ? 'white-space:pre-wrap;word-break:break-word' : 'white-space:pre;overflow:hidden');
    for (const [side, name] of [
        ['t', 'top'],
        ['r', 'right'],
        ['b', 'bottom'],
        ['l', 'left'],
    ] as const) {
        const border = style?.bd?.[side];
        if (border) css.push(`border-${name}:${BORDER[border.s] ?? '1px solid'} ${border.c}`);
    }
    return css.join(';');
}

/** One sheet (or a range of it) as an HTML table laid out like the grid. */
export function sheetTable(sheet: Y.Map<unknown>, sheetId: string, engine: FormulaEngine, area: Range | null, options: PrintOptions): string {
    const extent = usedExtent(sheet);
    const range = area ?? { top: 0, left: 0, bottom: Math.max(0, extent.row), right: Math.max(0, extent.col) };
    const cells = cellsOf(sheet);
    const widths = colsOf(sheet);
    const heights = computeRowHeights(sheet, sheetId, engine);
    const decorate = createDecorator(sheet, sheetId, engine);
    const merges = mergesOf(sheet);
    const covered = new Set<string>();
    const spans = new Map<string, { rows: number; cols: number }>();
    for (const merge of merges) {
        spans.set(cellKey(merge.top, merge.left), { rows: merge.bottom - merge.top + 1, cols: merge.right - merge.left + 1 });
        for (let row = merge.top; row <= merge.bottom; row++)
            for (let col = merge.left; col <= merge.right; col++) if (row !== merge.top || col !== merge.left) covered.add(cellKey(row, col));
    }

    const columns = Array.from({ length: range.right - range.left + 1 }, (_, index) => range.left + index);
    const head = options.headings ? `<tr><th></th>${columns.map((col) => `<th>${colName(col)}</th>`).join('')}</tr>` : '';
    const body: string[] = [];
    for (let row = range.top; row <= range.bottom; row++) {
        const tds = columns.flatMap((col) => {
            const key = cellKey(row, col);
            if (covered.has(key)) return [];
            const cell = cells.get(key);
            const style = decorate ? decorate(row, col, cell?.st) : cell?.st;
            const display = cell && cell.v !== '' ? engine.display(sheetId, row, col, style) : { text: '', align: 'left', color: undefined };
            const span = spans.get(key);
            const attributes = span ? ` rowspan="${span.rows}" colspan="${span.cols}"` : '';
            const color = display.color ? `;color:${display.color}` : '';
            return [`<td${attributes} style="${cellCss(style, display.align)}${color}">${escape(display.text)}</td>`];
        });
        body.push(`<tr style="height:${heights[row]}px">${options.headings ? `<th>${row + 1}</th>` : ''}${tds.join('')}</tr>`);
    }

    const colgroup = `<colgroup>${options.headings ? '<col style="width:36px">' : ''}${columns
        .map((col) => `<col style="width:${widths.get(String(col)) ?? DEFAULT_COL_WIDTH}px">`)
        .join('')}</colgroup>`;
    return `<table class="${options.gridlines ? 'grid' : ''}">${colgroup}${head}${body.join('')}</table>`;
}

/** A printable document of one or more tables, each on its own page. */
export function printDocument(title: string, tables: { name: string; html: string }[], options: PrintOptions): string {
    return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title><style>
@page { size: ${options.paper} ${options.orientation}; margin: 12mm; }
body { font: 13px/1.25 Arial, sans-serif; color: #000; margin: 0; }
section + section { break-before: page; }
h1 { font-size: 11px; font-weight: 400; color: #555; margin: 0 0 6px; }
table { border-collapse: collapse; table-layout: fixed; ${options.fit ? 'width: 100%;' : ''} }
td { padding: 0 4px; overflow: hidden; }
table.grid td { outline: 1px solid #ddd; outline-offset: -0.5px; }
th { background: #f1f3f4; color: #555; font-weight: 400; font-size: 11px; border: 1px solid #ddd; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body>${tables.map((table) => `<section><h1>${escape(table.name)}</h1>${table.html}</section>`).join('')}</body></html>`;
}

/** Open the browser's print dialog for a document, from a hidden frame (also how to save a PDF). */
export function printHtml(html: string): void {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(frame);
    const view = frame.contentWindow!;
    view.document.open();
    view.document.write(html);
    view.document.close();
    view.focus();
    // Give the browser a moment to lay out the tables before printing.
    window.setTimeout(() => {
        view.print();
        window.setTimeout(() => frame.remove(), 1000);
    }, 100);
}
