/**
 * Rewrites cell references inside formulas when cells move: copying, filling
 * and sorting shift relative references; inserting and deleting rows or
 * columns shift every reference to the changed sheet.
 * Text inside string literals ("...") is never touched.
 */

interface Part {
    col: number | null;
    row: number | null;
    colAbs: boolean;
    rowAbs: boolean;
}

interface Reference {
    /** The sheet as written (already unquoted), or null for the formula's own sheet. */
    sheet: string | null;
    start: Part;
    end: Part | null;
}

export type Axis = 'row' | 'col';

/** Rows or columns inserted (count > 0) or deleted (count < 0) at `index` on `sheet`. */
export interface StructureChange {
    sheet: string;
    axis: Axis;
    index: number;
    count: number;
}

const SHEET = String.raw`(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!`;
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const COL = String.raw`\$?[A-Za-z]{1,3}`;
const ROW = String.raw`\$?\d+`;
const REFERENCE = new RegExp(String.raw`(?<![A-Za-z0-9_.$'!])(?:${SHEET})?(${CELL}(?::${CELL})?|${COL}:${COL}|${ROW}:${ROW})(?![A-Za-z0-9_(!])`, 'g');

function colIndex(letters: string): number {
    return [...letters.toUpperCase()].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function colLetters(col: number): string {
    let name = '';
    for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
}

function parsePart(text: string): Part {
    const match = text.match(/^(\$?)([A-Za-z]*)(\$?)(\d*)$/)!;
    return {
        colAbs: match[1] === '$' && match[2] !== '',
        col: match[2] ? colIndex(match[2]) : null,
        rowAbs: match[2] ? match[3] === '$' : match[1] === '$',
        row: match[4] ? Number(match[4]) - 1 : null,
    };
}

function formatPart(part: Part): string {
    const col = part.col === null ? '' : `${part.colAbs ? '$' : ''}${colLetters(part.col)}`;
    const row = part.row === null ? '' : `${part.rowAbs ? '$' : ''}${part.row + 1}`;
    return col + row;
}

function formatSheet(sheet: string | null): string {
    if (sheet === null) return '';
    return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(sheet) ? `${sheet}!` : `'${sheet.replace(/'/g, "''")}'!`;
}

/** Apply `rewrite` to every reference outside string literals; returning null turns that reference into #REF!. */
function transform(formula: string, rewrite: (reference: Reference) => Reference | null): string {
    if (!formula.startsWith('=')) return formula;

    return formula
        .split(/("(?:[^"]|"")*")/)
        .map((segment, index) =>
            index % 2 === 1
                ? segment
                : segment.replace(REFERENCE, (_match, quoted: string | undefined, plain: string | undefined, body: string) => {
                      const sheet = quoted !== undefined ? quoted.replace(/''/g, "'") : (plain ?? null);
                      const [start, end] = body.split(':');
                      const result = rewrite({ sheet, start: parsePart(start), end: end === undefined ? null : parsePart(end) });
                      if (!result) return '#REF!';
                      return formatSheet(result.sheet) + formatPart(result.start) + (result.end ? `:${formatPart(result.end)}` : '');
                  }),
        )
        .join('');
}

/** Copy, fill or paste a formula `rows`/`cols` away: relative parts move, absolute ($) parts stay. */
export function shiftFormula(formula: string, rows: number, cols: number): string {
    const move = (part: Part): Part | null => {
        const row = part.row === null || part.rowAbs ? part.row : part.row + rows;
        const col = part.col === null || part.colAbs ? part.col : part.col + cols;
        return (row !== null && row < 0) || (col !== null && col < 0) ? null : { ...part, row, col };
    };

    return transform(formula, (reference) => {
        const start = move(reference.start);
        const end = reference.end && move(reference.end);
        return start && (reference.end === null || end) ? { ...reference, start, end } : null;
    });
}

/** The cells a formula refers to on `sheetName` (references without a sheet count as that sheet), in order of appearance. */
export function formulaRanges(formula: string, sheetName: string): { top: number; left: number; bottom: number; right: number }[] {
    const found: { top: number; left: number; bottom: number; right: number }[] = [];
    transform(formula, (reference) => {
        const onSheet = reference.sheet === null || reference.sheet.toLowerCase() === sheetName.toLowerCase();
        const end = reference.end ?? reference.start;
        if (onSheet && reference.start.row !== null && reference.start.col !== null && end.row !== null && end.col !== null) {
            found.push({
                top: Math.min(reference.start.row, end.row),
                bottom: Math.max(reference.start.row, end.row),
                left: Math.min(reference.start.col, end.col),
                right: Math.max(reference.start.col, end.col),
            });
        }
        return reference;
    });
    return found;
}

/** Point references at a sheet's new name after it is renamed. */
export function renameSheetInFormula(formula: string, from: string, to: string): string {
    return transform(formula, (reference) =>
        reference.sheet !== null && reference.sheet.toLowerCase() === from.toLowerCase() ? { ...reference, sheet: to } : reference,
    );
}

/** Keep references pointing at the same cells after rows or columns are inserted or deleted. */
export function adjustForStructure(formula: string, formulaSheet: string, change: StructureChange): string {
    const key = change.axis;
    const deleted = change.count < 0;
    const from = change.index;
    const to = change.index - change.count; // End (exclusive) of a deleted block.

    return transform(formula, (reference) => {
        if ((reference.sheet ?? formulaSheet).toLowerCase() !== change.sheet.toLowerCase()) return reference;

        const at = (part: Part) => part[key];
        const shift = (part: Part, value: number | null): Part => ({ ...part, [key]: value });

        if (!deleted) {
            const insert = (part: Part) => shift(part, at(part) !== null && at(part)! >= from ? at(part)! + change.count : at(part));
            return { ...reference, start: insert(reference.start), end: reference.end && insert(reference.end) };
        }

        const survive = (value: number | null) => (value === null ? null : value >= to ? value + change.count : value);
        const start = at(reference.start);
        const end = reference.end ? at(reference.end) : start;

        if (start === null) return reference; // A whole row range when columns change, or the reverse.
        if (start >= from && end! < to) return null; // Everything it pointed at is gone.

        if (!reference.end) return { ...reference, start: shift(reference.start, survive(start)) };

        // A range shrinks around the deleted block.
        const newStart = start >= from && start < to ? from : survive(start);
        const newEnd = end! >= from && end! < to ? from - 1 : survive(end);
        return { ...reference, start: shift(reference.start, newStart), end: shift(reference.end, newEnd) };
    });
}
