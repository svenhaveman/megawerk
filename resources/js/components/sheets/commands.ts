/** Row, column and sort commands, shared by the menu bar and the right-click menu. */
export interface SheetCommands {
    /** How many rows and columns the selection spans, for labels like "Insert 3 rows above". */
    rows: number;
    cols: number;
    /** Letter of the active cell's column, for "Sort by column B". */
    column: string;
    rowSpan: string;
    colSpan: string;
    canSortRange: boolean;
    insertRows: (where: 'before' | 'after') => void;
    insertCols: (where: 'before' | 'after') => void;
    deleteRows: () => void;
    deleteCols: () => void;
    sortSheet: (ascending: boolean) => void;
    sortRange: (ascending: boolean) => void;
    /** 1-based row and column of the active cell, for "Up to row 5". */
    anchorRow: number;
    anchorCol: number;
    frozenRows: number;
    frozenCols: number;
    freezeRows: (count: number) => void;
    freezeCols: (count: number) => void;
    hasFilter: boolean;
    createFilter: () => void;
    removeFilter: () => void;
    /** Data → Filter views. */
    filterViews: { id: string; name: string }[];
    activeView: string | null;
    createFilterView: () => void;
    openFilterView: (id: string | null) => void;
    /** Chart the selection, or the block of data around the active cell. */
    insertChart: () => void;
    /** Commenters may comment too, though they can't edit. */
    canComment: boolean;
    insertComment: () => void;
    openVersionHistory: () => void;
    openValidation: () => void;
    insertCheckbox: () => void;
    insertDropdown: () => void;
    openDataTool: (tool: 'sort' | 'duplicates' | 'split') => void;
    trimWhitespace: () => void;
    insertPivot: () => void;
    openProtection: () => void;
    nameVersion: () => void;
}

export const plural = (count: number, word: string) => (count === 1 ? `1 ${word}` : `${count} ${word}s`);
