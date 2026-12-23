import { type Cell, type SheetJSON, type SpreadsheetJSON } from '@/lib/sheets/model';

const same = (a: Cell | undefined, b: Cell | undefined) =>
    (a?.v ?? '') === (b?.v ?? '') && JSON.stringify(a?.st ?? {}) === JSON.stringify(b?.st ?? {});

/**
 * "row:col" keys of the cells on `sheetId` whose value or formatting differs
 * from the previous version, cleared cells included. A sheet that didn't
 * exist before counts as entirely changed.
 */
export function changedCells(content: SpreadsheetJSON, previous: SpreadsheetJSON | null, sheetId: string): Set<string> {
    const now = content.sheets.find((sheet) => sheet.id === sheetId);
    if (!now || !previous) return new Set();
    const before: SheetJSON | undefined = previous.sheets.find((sheet) => sheet.id === sheetId);
    const keys = new Set([...Object.keys(now.cells), ...Object.keys(before?.cells ?? {})]);

    return new Set([...keys].filter((key) => !same(now.cells[key], before?.cells[key])));
}
