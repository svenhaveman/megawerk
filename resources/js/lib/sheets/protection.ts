import { parseChartRange } from '@/lib/sheets/charts';
import { cellsOf, parseKey, type Protection, sheetsOf } from '@/lib/sheets/model';
import type * as Y from 'yjs';

export const protectionsOf = (sheet: Y.Map<unknown>) => (sheet.get('protected') as Protection[] | undefined) ?? [];

/** Whether a person may edit under a protection: its author, the spreadsheet's owner, or someone it names. */
export const mayEdit = (protection: Protection, userId: number, isOwner: boolean) =>
    isOwner || protection.by === userId || protection.editors.includes(userId);

/** The protection covering a cell, if any. */
export function protectionAt(sheet: Y.Map<unknown>, row: number, col: number): Protection | undefined {
    return protectionsOf(sheet).find((protection) => {
        if (protection.range === null) return true;
        const area = parseChartRange(protection.range);
        return !!area && row >= area.top && row <= area.bottom && col >= area.left && col <= area.right;
    });
}

/**
 * The protections a change touched, from the Yjs events of one transaction:
 * cells written in protected ranges, or anything else on a protected sheet.
 */
export function touchedProtections(doc: Y.Doc, events: Y.YEvent<Y.AbstractType<unknown>>[]): Protection[] {
    const found = new Map<string, Protection>();
    const sheets = sheetsOf(doc).toArray();
    for (const event of events) {
        // Find which sheet the change belongs to.
        let target: Y.AbstractType<unknown> | null = event.target;
        while (target && !sheets.includes(target as Y.Map<unknown>)) target = target.parent as Y.AbstractType<unknown> | null;
        const sheet = target as Y.Map<unknown> | null;
        if (!sheet) continue;
        const list = protectionsOf(sheet);
        if (!list.length) continue;

        if (event.target === cellsOf(sheet)) {
            event.changes.keys.forEach((_change, key) => {
                const { row, col } = parseKey(key);
                const protection = protectionAt(sheet, row, col);
                if (protection) found.set(protection.id, protection);
            });
        } else if (event.target === sheet && [...event.changes.keys.keys()].every((key) => key === 'protected')) {
            continue;
        } else {
            const whole = list.find((protection) => protection.range === null);
            if (whole) found.set(whole.id, whole);
        }
    }
    return [...found.values()];
}
