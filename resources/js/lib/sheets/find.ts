import { type FormulaEngine } from '@/lib/sheets/engine';
import { cellsOf, parseKey, sheetsOf } from '@/lib/sheets/model';
import type * as Y from 'yjs';

export interface FindOptions {
    matchCase: boolean;
    /** The whole cell must match, not just part of it. */
    entireCell: boolean;
    /** Search the formulas people typed, not just what cells show. */
    formulas: boolean;
    allSheets: boolean;
    regex: boolean;
}

export interface Match {
    sheet: string;
    row: number;
    col: number;
}

export const DEFAULT_FIND: FindOptions = { matchCase: false, entireCell: false, formulas: false, allSheets: false, regex: false };

/** The search as a regular expression, or null when the pattern is invalid. */
export function searchPattern(query: string, options: FindOptions, global = false): RegExp | null {
    if (query === '') return null;
    const body = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
        return new RegExp(options.entireCell ? `^(?:${body})$` : body, `${options.matchCase ? '' : 'i'}${global ? 'g' : ''}`);
    } catch {
        return null;
    }
}

/** Every matching cell, sheet by sheet (the active one only unless allSheets), row by row. */
export function findAll(doc: Y.Doc, engine: FormulaEngine, sheetId: string, query: string, options: FindOptions): Match[] {
    const pattern = searchPattern(query, options);
    if (!pattern) return [];
    const matches: Match[] = [];

    for (const sheet of sheetsOf(doc).toArray()) {
        const id = sheet.get('id') as string;
        if (!options.allSheets && id !== sheetId) continue;
        const found: Match[] = [];
        cellsOf(sheet).forEach((cell, key) => {
            if (cell.v === '') return;
            const { row, col } = parseKey(key);
            const text = options.formulas && cell.v.startsWith('=') ? cell.v : engine.display(id, row, col, cell.st).text;
            if (pattern.test(text)) found.push({ sheet: id, row, col });
        });
        matches.push(...found.sort((a, b) => a.row - b.row || a.col - b.col));
    }
    return matches;
}

/**
 * Replace in one cell's typed content. Formulas are only touched when searching
 * within formulas. Returns null when nothing changes.
 */
export function replaceInCell(raw: string, query: string, replacement: string, options: FindOptions): string | null {
    if (raw.startsWith('=') && !options.formulas) return null;
    const pattern = searchPattern(query, options, true);
    if (!pattern) return null;
    // With regular expressions $1 refers to a group; otherwise the replacement is taken literally.
    const next = options.regex ? raw.replace(pattern, replacement) : raw.replace(pattern, () => replacement);
    return next === raw ? null : next;
}

/** Replace in every matching cell; returns how many cells changed. */
export function replaceAll(doc: Y.Doc, engine: FormulaEngine, sheetId: string, query: string, replacement: string, options: FindOptions): number {
    let changed = 0;
    for (const match of findAll(doc, engine, sheetId, query, options)) {
        const sheet = sheetsOf(doc)
            .toArray()
            .find((each) => each.get('id') === match.sheet)!;
        const key = `${match.row}:${match.col}`;
        const cell = cellsOf(sheet).get(key)!;
        const next = replaceInCell(cell.v, query, replacement, options);
        if (next === null) continue;
        cellsOf(sheet).set(key, { ...cell, v: next });
        changed++;
    }
    return changed;
}
