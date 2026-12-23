import { type CellRef, cellName, commentCellsOf, sheetsOf } from '@/lib/sheets/model';
import { type Axis } from '@/lib/sheets/references';
import type * as Y from 'yjs';

/**
 * Comments live on the server (so commenters, who can't edit, can add them),
 * each anchored to the cell it was made on. Where that cell is now is kept in
 * the spreadsheet itself: editors' clients record each thread's cell, and
 * inserting or deleting rows and columns moves those records along, in the
 * same undoable step. Until an editor has recorded it, a thread sits on the
 * cell it was made on.
 */
export interface CommentThreadRef {
    id: string;
    anchor: CellRef;
}

/** Where a thread is now; null when its cell or sheet has been deleted. */
export function locateThread(doc: Y.Doc, thread: CommentThreadRef): CellRef | null {
    const cells = commentCellsOf(doc);
    const cell = cells.has(thread.id) ? (cells.get(thread.id) ?? null) : thread.anchor;
    if (
        !cell ||
        !sheetsOf(doc)
            .toArray()
            .some((sheet) => sheet.get('id') === cell.sheet)
    )
        return null;
    return cell;
}

/** Record threads the spreadsheet doesn't know yet at the cell they were made on. Returns whether anything was added. */
export function adoptThreads(doc: Y.Doc, threads: CommentThreadRef[]): boolean {
    const cells = commentCellsOf(doc);
    const fresh = threads.filter((thread) => !cells.has(thread.id));
    fresh.forEach((thread) => cells.set(thread.id, thread.anchor));
    return fresh.length > 0;
}

/** Move recorded threads on `sheet` along with inserted (count > 0) or deleted (count < 0) rows or columns. */
export function shiftCommentCells(doc: Y.Doc, sheet: string, axis: Axis, index: number, count: number): void {
    const cells = commentCellsOf(doc);
    for (const [thread, cell] of [...cells.entries()]) {
        if (!cell || cell.sheet !== sheet || cell[axis] < index) continue;
        if (count < 0 && cell[axis] < index - count) cells.set(thread, null);
        else cells.set(thread, { ...cell, [axis]: cell[axis] + count });
    }
}

export const cellLabel = (sheetName: string, cell: CellRef) => `${sheetName} · ${cellName(cell.row, cell.col)}`;
