import { Sparkline } from '@/components/sheets/sparkline';
import { type FormulaEngine } from '@/lib/sheets/engine';
import { formulaContext, SIGNATURES, suggest } from '@/lib/sheets/formula-help';
import { fontPx, lineHeight, MIN_ROW_HEIGHT } from '@/lib/sheets/layout';
import { type Cell, cellKey, cellsOf, type CellStyle, colName, COLS, colsOf, DEFAULT_COL_WIDTH, parseKey, ROWS } from '@/lib/sheets/model';
import { lastCopy, type PasteMode } from '@/lib/sheets/operations';
import { formulaRanges } from '@/lib/sheets/references';
import { clamp, type Editing, type Pos, type Range, rangeName, rangeOf, type Selection, single } from '@/lib/sheets/selection';
import { parseSparkline } from '@/lib/sheets/sparkline';
import { type ValidationView } from '@/lib/sheets/validation';
import { cn } from '@/lib/utils';
import { Check, ChevronDown, Filter } from 'lucide-react';
import {
    type ClipboardEvent,
    type CSSProperties,
    Fragment,
    type KeyboardEvent,
    type MouseEvent as ReactMouseEvent,
    type ReactNode,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import type * as Y from 'yjs';

export const ROW_HEIGHT = 21;
const HEADER_WIDTH = 46;
const HEADER_HEIGHT = 24;
const MIN_COL_WIDTH = 30;

export type Move = 'down' | 'up' | 'right' | 'left' | 'none';

export interface Remote {
    clientId: number;
    name: string;
    color: string;
    row: number;
    col: number;
}

export interface GridActions {
    commit: (pos: Pos, value: string, move: Move) => void;
    clear: (range: Range) => void;
    toggleStyle: (style: 'b' | 'i' | 's' | 'u') => void;
    clearFormat: (range: Range) => void;
    undo: () => void;
    redo: () => void;
    copy: (range: Range) => { text: string; cells: string };
    paste: (at: Pos, text: string, cells: string | null, mode?: PasteMode) => void;
    resizeColumn: (col: number, width: number) => void;
    /** A hand-set row height, or null to fit the row to its contents again. */
    resizeRow: (row: number, height: number | null) => void;
    /** Fill from the selection into `target` (which contains it). */
    fill: (source: Range, target: Range) => void;
    /** Double-clicking the fill handle: fill down as far as the data beside it goes. */
    autoFill: (source: Range) => void;
}

export interface GridFilter {
    range: Range;
    /** Columns with an active condition, shown with a filled button. */
    active: Set<number>;
}

interface GridProps {
    sheet: Y.Map<unknown>;
    sheetId: string;
    engine: FormulaEngine;
    /** Bumped on every change to the spreadsheet, to re-render. */
    revision: number;
    readOnly: boolean;
    selection: Selection;
    onSelect: (selection: Selection) => void;
    editing: Editing | null;
    onEdit: (editing: Editing | null) => void;
    others: Remote[];
    actions: GridActions;
    /** Right-click on a cell or a row or column header. */
    onContextMenu: (kind: 'cell' | 'row' | 'col', at: Pos, clientX: number, clientY: number) => void;
    frozenRows: number;
    frozenCols: number;
    /** Rows hidden by a filter. */
    hiddenRows: Set<number>;
    filter: GridFilter | null;
    onFilterMenu: (col: number, clientX: number, clientY: number) => void;
    /** Floating content (charts), positioned in sheet coordinates in the scrolling pane. */
    overlay?: ReactNode;
    /** Bump to move keyboard focus back to the grid, e.g. after the name box. */
    focusRequest?: number;
    /** "row:col" keys of cells with open comment threads, marked in their corner. */
    commentCells?: Set<string>;
    /** "row:col" keys of cells to tint, e.g. changes in version history. */
    highlightCells?: Set<string>;
    /** Every row's height (from computeRowHeights); 21px each when left out. */
    rowHeights?: number[];
    /** How many rows and columns the sheet has. */
    rowCount?: number;
    colCount?: number;
    /** "Add more rows" below the last row. */
    onAddRows?: (count: number) => void;
    /** Adds alternating colours and conditional formatting to a cell's own style; may be called for empty cells too. */
    decorate?: (row: number, col: number, style: CellStyle | undefined) => CellStyle | undefined;
    /** Merged ranges; each shows its top-left cell across the whole range. */
    merges?: Range[];
    /** Checkboxes, dropdowns and invalid-data markers from data validation. */
    validation?: (row: number, col: number) => ValidationView | undefined;
    onToggleCheckbox?: (row: number, col: number) => void;
    onDropdown?: (row: number, col: number, clientX: number, clientY: number) => void;
}

const CELLS_MIME = 'application/x-megawerk-cells';

/** The index of the last entry in `sorted` that is <= `value`. */
function floorIndex(sorted: number[], value: number): number {
    let low = 0;
    let high = sorted.length - 1;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (sorted[mid] <= value) low = mid;
        else high = mid - 1;
    }
    return low;
}

/** CSS for rotated or stacked text. */
function rotation(rot: CellStyle['rot']): CSSProperties | undefined {
    if (rot === undefined || rot === 0) return undefined;
    if (rot === 'stack') return { writingMode: 'vertical-rl', textOrientation: 'upright' };
    if (rot === 90) return { writingMode: 'vertical-rl', transform: 'rotate(180deg)' };
    if (rot === -90) return { writingMode: 'vertical-rl' };
    return { display: 'inline-block', transform: `rotate(${-rot}deg)` };
}

/** Below the last row: "Add [1000] more rows at bottom". */
function AddRows({ top, onAdd }: { top: number; onAdd: (count: number) => void }) {
    const [count, setCount] = useState('1000');
    return (
        <div
            className="absolute left-2 flex items-center gap-2 text-sm"
            style={{ top: top + 10 }}
            onMouseDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
        >
            <button
                type="button"
                className="bg-background hover:bg-muted rounded-md border px-3 py-1 font-medium"
                onClick={() => onAdd(Math.max(1, Math.min(10_000, Number(count) || 0)))}
            >
                Add
            </button>
            <input
                aria-label="Rows to add"
                value={count}
                onChange={(event) => setCount(event.target.value.replace(/[^\d]/g, ''))}
                className="bg-background h-7 w-16 rounded-md border px-2 text-center"
            />
            <span className="text-muted-foreground">more rows at the bottom</span>
        </div>
    );
}

function prefixSums(sizes: number[]): number[] {
    const sums = new Array<number>(sizes.length + 1);
    sums[0] = 0;
    for (let i = 0; i < sizes.length; i++) sums[i + 1] = sums[i] + sizes[i];
    return sums;
}

const span = (from: number, to: number) => (to < from ? [] : Array.from({ length: to - from + 1 }, (_, index) => from + index));

type PaneName = 'corner' | 'top' | 'left' | 'main';

export function Grid({
    sheet,
    sheetId,
    engine,
    revision,
    readOnly,
    selection,
    onSelect,
    editing,
    onEdit,
    others,
    actions,
    onContextMenu,
    frozenRows,
    frozenCols,
    hiddenRows,
    filter,
    onFilterMenu,
    overlay,
    focusRequest = 0,
    commentCells,
    highlightCells,
    rowHeights,
    rowCount = ROWS,
    colCount = COLS,
    onAddRows,
    decorate,
    validation,
    merges,
    onToggleCheckbox,
    onDropdown,
}: GridProps) {
    const scroller = useRef<HTMLDivElement>(null);
    const anchor = useRef<Pos>(selection.anchor);
    const [scroll, setScroll] = useState({ top: 0, left: 0 });
    const [size, setSize] = useState({ width: 1200, height: 800 });
    const [resizing, setResizing] = useState<{ col: number; width: number } | null>(null);
    const [resizingRow, setResizingRow] = useState<{ row: number; height: number } | null>(null);

    const widths = useMemo(() => {
        const stored = colsOf(sheet);
        return Array.from({ length: colCount }, (_, col) =>
            resizing?.col === col ? resizing.width : (stored.get(String(col)) ?? DEFAULT_COL_WIDTH),
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sheet, revision, resizing, colCount]);
    // lefts[col] / tops[row] are where each starts; the last entry is the total size. Hidden rows are zero high.
    const lefts = useMemo(() => prefixSums(widths), [widths]);
    const tops = useMemo(
        () =>
            prefixSums(
                Array.from({ length: rowCount }, (_, row) =>
                    hiddenRows.has(row) ? 0 : resizingRow?.row === row ? resizingRow.height : (rowHeights?.[row] ?? ROW_HEIGHT),
                ),
            ),
        [hiddenRows, rowHeights, resizingRow, rowCount],
    );
    const totalWidth = lefts[colCount];
    const totalHeight = tops[rowCount];
    const frozenHeight = tops[frozenRows];
    const frozenWidth = lefts[frozenCols];

    useLayoutEffect(() => {
        const element = scroller.current!;
        const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    // One input stays focused on the active cell, so no keystroke is lost between "start editing" and the editor appearing.
    const input = useRef<HTMLInputElement>(null);

    // Formula help: function suggestions, argument hints, and references put in by clicking cells.
    const [caret, setCaret] = useState(0);
    const [suggestion, setSuggestion] = useState(0);
    const [dismissed, setDismissed] = useState(false);
    const referenceSpan = useRef<{ start: number; end: number } | null>(null);
    const pendingCaret = useRef<number | null>(null);
    const formula = editing?.value.startsWith('=') ? formulaContext(editing.value, caret) : null;
    const suggestions = formula?.token && !dismissed ? suggest(formula.token.text) : [];
    const acceptSuggestion = (name: string) => {
        if (!editing || !formula?.token) return;
        const value = editing.value.slice(0, formula.token.start) + name + '(' + editing.value.slice(caret);
        pendingCaret.current = formula.token.start + name.length + 1;
        onEdit({ ...editing, value });
    };
    useLayoutEffect(() => {
        if (pendingCaret.current === null || !input.current) return;
        input.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
        setCaret(pendingCaret.current);
        pendingCaret.current = null;
    }, [editing?.value]);
    useEffect(() => {
        setSuggestion(0);
        setDismissed(false);
    }, [formula?.token?.text]);
    useEffect(() => {
        input.current?.focus({ preventScroll: true });
    }, [editing === null, selection.anchor.row, selection.anchor.col, focusRequest]); // eslint-disable-line react-hooks/exhaustive-deps

    const range = rangeOf(selection);
    const cells = cellsOf(sheet);
    const isOneMerge = !!merges?.some((m) => m.top === range.top && m.left === range.left && m.bottom === range.bottom && m.right === range.right);
    const rowAt = (y: number) => Math.min(rowCount - 1, floorIndex(tops, y));
    const colAt = (x: number) => Math.min(colCount - 1, floorIndex(lefts, x));

    /** Where a point on screen falls in the sheet, whichever pane it is over. */
    const posAt = (clientX: number, clientY: number): Pos => {
        const rect = scroller.current!.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        return clamp({
            row: rowAt(y < frozenHeight ? y : y + scroller.current!.scrollTop),
            col: colAt(x < frozenWidth ? x : x + scroller.current!.scrollLeft),
        });
    };

    const scrollIntoView = ({ row, col }: Pos) => {
        const element = scroller.current!;
        if (row >= frozenRows) {
            const top = tops[row];
            const bottom = tops[row + 1];
            if (top < element.scrollTop + frozenHeight) element.scrollTop = top - frozenHeight;
            else if (bottom > element.scrollTop + element.clientHeight) element.scrollTop = bottom - element.clientHeight;
        }
        if (col >= frozenCols) {
            const left = lefts[col];
            const right = lefts[col + 1];
            if (left < element.scrollLeft + frozenWidth) element.scrollLeft = left - frozenWidth;
            else if (right > element.scrollLeft + element.clientWidth) element.scrollLeft = right - element.clientWidth;
        }
    };

    /** The anchor is the active cell; scroll to whichever end just moved. */
    const mergeAt = (row: number, col: number) => merges?.find((m) => row >= m.top && row <= m.bottom && col >= m.left && col <= m.right);

    /** A selection grows to cover every merge it touches, and the active cell is a merge's top-left. */
    const covering = (next: Selection): Selection => {
        if (!merges?.length) return next;
        const area = rangeOf(next);
        for (let changed = true; changed; ) {
            changed = false;
            for (const m of merges) {
                const touches = m.top <= area.bottom && area.top <= m.bottom && m.left <= area.right && area.left <= m.right;
                if (touches && (m.top < area.top || m.bottom > area.bottom || m.left < area.left || m.right > area.right)) {
                    Object.assign(area, {
                        top: Math.min(area.top, m.top),
                        bottom: Math.max(area.bottom, m.bottom),
                        left: Math.min(area.left, m.left),
                        right: Math.max(area.right, m.right),
                    });
                    changed = true;
                }
            }
        }
        const merge = mergeAt(next.anchor.row, next.anchor.col);
        const start = merge ? { row: merge.top, col: merge.left } : next.anchor;
        return {
            anchor: start,
            focus: { row: start.row === area.top ? area.bottom : area.top, col: start.col === area.left ? area.right : area.left },
        };
    };

    const select = (requested: Selection, scrollTo: Pos = requested.focus) => {
        const next = covering(requested);
        anchor.current = next.anchor;
        onSelect(next);
        scrollIntoView(scrollTo);
    };

    const rawAt = ({ row, col }: Pos) => cells.get(cellKey(row, col))?.v ?? '';

    /** Step over rows a filter has hidden. */
    const visibleRow = (row: number, direction: 1 | -1) => {
        let next = row;
        while (hiddenRows.has(next) && next > 0 && next < rowCount - 1) next += direction;
        return hiddenRows.has(next) ? row - direction : next;
    };

    const startDrag = (event: ReactMouseEvent, toSelection: (pos: Pos) => Selection) => {
        if (event.button !== 0) return;
        event.preventDefault();

        // While typing a formula, clicking or dragging over cells puts their reference in.
        if (editing?.value.startsWith('=')) {
            const caret = input.current?.selectionStart ?? editing.value.length;
            const last = referenceSpan.current;
            const span =
                last && last.end === caret ? last : formulaContext(editing.value, caret).expectsReference ? { start: caret, end: caret } : null;
            if (span) {
                const [head, tail] = [editing.value.slice(0, span.start), editing.value.slice(span.end)];
                const first = posAt(event.clientX, event.clientY);
                const insert = (focus: Pos) => {
                    const reference = rangeName({ anchor: first, focus });
                    referenceSpan.current = { start: span.start, end: span.start + reference.length };
                    pendingCaret.current = referenceSpan.current.end;
                    onEdit({ ...editing, value: head + reference + tail });
                };
                insert(first);
                const move = (moveEvent: MouseEvent) => insert(posAt(moveEvent.clientX, moveEvent.clientY));
                const stop = () => {
                    window.removeEventListener('mousemove', move);
                    window.removeEventListener('mouseup', stop);
                };
                window.addEventListener('mousemove', move);
                window.addEventListener('mouseup', stop);
                return;
            }
        }

        if (editing) actions.commit(editing, editing.value, 'none');
        const first = toSelection(posAt(event.clientX, event.clientY));
        select(first, event.shiftKey ? first.focus : first.anchor);
        input.current?.focus({ preventScroll: true });

        const move = (moveEvent: MouseEvent) =>
            onSelect(covering({ anchor: first.anchor, focus: toSelection(posAt(moveEvent.clientX, moveEvent.clientY)).focus }));
        const stop = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', stop);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', stop);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        const mod = event.metaKey || event.ctrlKey;
        // Shift moves the far end of the selection; plain keys move the active cell.
        const from = event.shiftKey ? selection.focus : selection.anchor;
        const go = (row: number, col: number, direction: 1 | -1 = 1) => {
            const next = clamp({ row, col }, { rows: rowCount, cols: colCount });
            next.row = visibleRow(next.row, direction);
            select(event.shiftKey ? { anchor: anchor.current, focus: next } : single(next));
        };

        const arrows: Record<string, [number, number]> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
        if (event.key in arrows) {
            event.preventDefault();
            const [dr, dc] = arrows[event.key];
            // Out of a merge from its far edge.
            const merge = event.shiftKey ? undefined : mergeAt(from.row, from.col);
            const edge = merge ? { row: dr > 0 ? merge.bottom : merge.top, col: dc > 0 ? merge.right : merge.left } : from;
            // ⌘ + arrow jumps to the edge of the sheet.
            go(
                mod ? (dr ? (dr > 0 ? rowCount - 1 : 0) : from.row) : edge.row + dr,
                mod ? (dc ? (dc > 0 ? colCount - 1 : 0) : from.col) : edge.col + dc,
                dr < 0 ? -1 : 1,
            );
            return;
        }

        if (event.key === 'Tab') {
            event.preventDefault();
            const merge = mergeAt(selection.anchor.row, selection.anchor.col);
            const col = event.shiftKey ? (merge?.left ?? selection.anchor.col) - 1 : (merge?.right ?? selection.anchor.col) + 1;
            return select(single(clamp({ row: selection.anchor.row, col }, { rows: rowCount, cols: colCount })));
        }

        if (mod && event.key.toLowerCase() === 'z') {
            event.preventDefault();
            return event.shiftKey ? actions.redo() : actions.undo();
        }
        if (mod && event.key.toLowerCase() === 'y') {
            event.preventDefault();
            return actions.redo();
        }
        if (mod && event.key.toLowerCase() === 'a') {
            event.preventDefault();
            return select({ anchor: { row: 0, col: 0 }, focus: { row: rowCount - 1, col: colCount - 1 } }, { row: 0, col: 0 });
        }
        if (readOnly) return;

        if (mod && event.code === 'KeyV') {
            pasteMode.current = event.shiftKey ? 'values' : event.altKey ? 'formats' : 'all';
            return;
        }
        if (mod && ['b', 'i', 'u'].includes(event.key.toLowerCase())) {
            event.preventDefault();
            return actions.toggleStyle(event.key.toLowerCase() as 'b' | 'i' | 'u');
        }
        if (mod && event.key === '\\') {
            event.preventDefault();
            return actions.clearFormat(range);
        }
        if (mod && event.shiftKey && event.key.toLowerCase() === 'x') {
            event.preventDefault();
            return actions.toggleStyle('s');
        }
        if (event.key === ' ' && validation?.(selection.anchor.row, selection.anchor.col)?.kind === 'checkbox') {
            event.preventDefault();
            return onToggleCheckbox?.(selection.anchor.row, selection.anchor.col);
        }
        if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            return actions.clear(range);
        }
        if (event.key === 'Enter' || event.key === 'F2') {
            event.preventDefault();
            return onEdit({ ...selection.anchor, value: rawAt(selection.anchor), origin: 'explicit' });
        }
    };

    const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (!editing) return onKeyDown(event);
        if (suggestions.length) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setSuggestion((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
                return;
            }
            if (event.key === 'Tab' || event.key === 'Enter') {
                event.preventDefault();
                return acceptSuggestion(suggestions[suggestion]);
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                return setDismissed(true);
            }
        }
        const finish = (move: Move) => {
            event.preventDefault();
            actions.commit(editing, editing.value, move);
        };

        if (event.key === 'Enter') return finish(event.shiftKey ? 'up' : 'down');
        if (event.key === 'Tab') return finish(event.shiftKey ? 'left' : 'right');
        if (event.key === 'Escape') {
            event.preventDefault();
            return onEdit(null);
        }
        if (editing.origin === 'typing') {
            const moves: Record<string, Move> = { ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'right', ArrowLeft: 'left' };
            if (event.key in moves) finish(moves[event.key]);
        }
    };

    // ⌘⇧V pastes values only and ⌘⌥V formats only; the keydown comes just before the paste event.
    const pasteMode = useRef<PasteMode>('all');

    const onCopy = (event: ClipboardEvent, cut: boolean) => {
        if (editing) return;
        event.preventDefault();
        const { text, cells: json } = actions.copy(range);
        Object.assign(lastCopy, { text, cells: json });
        event.clipboardData.setData('text/plain', text);
        event.clipboardData.setData(CELLS_MIME, json);
        if (cut && !readOnly) actions.clear(range);
    };

    const onPaste = (event: ClipboardEvent) => {
        if (editing || readOnly) return;
        event.preventDefault();
        actions.paste(
            { row: range.top, col: range.left },
            event.clipboardData.getData('text/plain'),
            event.clipboardData.getData(CELLS_MIME) || null,
            pasteMode.current,
        );
        pasteMode.current = 'all';
    };

    const [fillTarget, setFillTarget] = useState<Range | null>(null);

    /** Dragging the fill handle extends the selection along whichever axis the pointer moved further. */
    const startFill = (event: ReactMouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const source = range;
        let target: Range = source;

        const move = (moveEvent: MouseEvent) => {
            const pos = posAt(moveEvent.clientX, moveEvent.clientY);
            const down = pos.row - source.bottom;
            const up = source.top - pos.row;
            const right = pos.col - source.right;
            const left = source.left - pos.col;
            const vertical = Math.max(down, up) >= Math.max(right, left);
            target = vertical
                ? { ...source, top: Math.min(source.top, pos.row), bottom: Math.max(source.bottom, pos.row) }
                : { ...source, left: Math.min(source.left, pos.col), right: Math.max(source.right, pos.col) };
            setFillTarget(target);
        };
        const stop = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', stop);
            setFillTarget(null);
            if (target !== source) actions.fill(source, target);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', stop);
    };

    /** Right-clicking outside the selection selects what was clicked first. */
    const contextMenu = (event: ReactMouseEvent, kind: 'cell' | 'row' | 'col') => {
        event.preventDefault();
        const pos = posAt(event.clientX, event.clientY);
        const inside =
            kind === 'row'
                ? pos.row >= range.top && pos.row <= range.bottom && range.left === 0 && range.right === colCount - 1
                : kind === 'col'
                  ? pos.col >= range.left && pos.col <= range.right && range.top === 0 && range.bottom === rowCount - 1
                  : pos.row >= range.top && pos.row <= range.bottom && pos.col >= range.left && pos.col <= range.right;
        if (!inside) {
            const next =
                kind === 'row'
                    ? { anchor: { row: pos.row, col: 0 }, focus: { row: pos.row, col: colCount - 1 } }
                    : kind === 'col'
                      ? { anchor: { row: 0, col: pos.col }, focus: { row: rowCount - 1, col: pos.col } }
                      : single(pos);
            select(next, next.anchor);
        }
        onContextMenu(kind, pos, event.clientX, event.clientY);
    };

    const startResize = (event: ReactMouseEvent, col: number) => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startWidth = widths[col];
        let width = startWidth;
        const move = (moveEvent: MouseEvent) => {
            width = Math.max(MIN_COL_WIDTH, startWidth + moveEvent.clientX - startX);
            setResizing({ col, width });
        };
        const stop = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', stop);
            setResizing(null);
            if (width !== startWidth) actions.resizeColumn(col, width);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', stop);
    };

    const startRowResize = (event: ReactMouseEvent, row: number) => {
        event.preventDefault();
        event.stopPropagation();
        const startY = event.clientY;
        const startHeight = tops[row + 1] - tops[row];
        let height = startHeight;
        const move = (moveEvent: MouseEvent) => {
            height = Math.max(MIN_ROW_HEIGHT, Math.round(startHeight + moveEvent.clientY - startY));
            setResizingRow({ row, height });
        };
        const stop = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', stop);
            setResizingRow(null);
            if (height !== startHeight) actions.resizeRow(row, height);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', stop);
    };

    /** A cell or block of cells, in sheet coordinates. */
    const box = (row: number, col: number, rows = 1, cols = 1) => ({
        top: tops[row],
        left: lefts[col],
        height: tops[row + rows] - tops[row],
        width: lefts[col + cols] - lefts[col],
    });

    const paneOf = ({ row, col }: Pos): PaneName => (row < frozenRows ? (col < frozenCols ? 'corner' : 'top') : col < frozenCols ? 'left' : 'main');

    // The rows and columns each pane shows: frozen ones fixed, the rest whatever is scrolled into view.
    const mainRows = span(Math.max(frozenRows, rowAt(scroll.top + frozenHeight)), rowAt(scroll.top + size.height));
    const mainCols = span(Math.max(frozenCols, colAt(scroll.left + frozenWidth)), colAt(scroll.left + size.width));
    const frozenRowList = span(0, frozenRows - 1);
    const frozenColList = span(0, frozenCols - 1);
    const visible = (rows: number[]) => rows.filter((row) => !hiddenRows.has(row));

    const hasValue = (row: number, col: number) => (cells.get(cellKey(row, col))?.v ?? '') !== '';
    const styleAt = (row: number, col: number): CellStyle | undefined => {
        const own = cells.get(cellKey(row, col))?.st;
        return decorate ? decorate(row, col, own) : own;
    };

    /** Fills, drawn first so overflowing text from a neighbour shows on top. */
    /** Where a cell draws: its own box, a merge's whole box for its top-left cell, or nothing for the rest of a merge. */
    const areaOf = (row: number, col: number) => {
        const merge = mergeAt(row, col);
        if (!merge) return { area: box(row, col), merged: false, hidden: false };
        if (row !== merge.top || col !== merge.left) return { area: box(row, col), merged: true, hidden: true };
        return { area: box(merge.top, merge.left, merge.bottom - merge.top + 1, merge.right - merge.left + 1), merged: true, hidden: false };
    };

    const renderFill = (row: number, col: number) => {
        const { area, merged, hidden } = areaOf(row, col);
        if (hidden) return null;
        const bg = styleAt(row, col)?.bg;
        // A merge covers the grid lines inside it.
        if (!bg && !merged) return null;
        return (
            <div
                key={`bg-${row}:${col}`}
                className={cn('absolute', !bg && 'bg-background')}
                style={{ ...area, width: area.width - (merged ? 1 : 0), height: area.height - (merged ? 1 : 0), background: bg }}
            />
        );
    };

    const renderText = (row: number, col: number) => {
        const cell: Cell | undefined = cells.get(cellKey(row, col));
        if (!cell || cell.v === '') return null;
        const control = validation?.(row, col);
        if (control?.kind === 'checkbox') return null;
        const { area, merged, hidden } = areaOf(row, col);
        if (hidden) return null;
        const spark = cell.v.startsWith('=') ? parseSparkline(cell.v) : null;
        if (spark) {
            const values = engine.evaluateAll(sheetId, `=${spark.data}`).filter((value): value is number => typeof value === 'number');
            return (
                <div key={`${row}:${col}`} className="absolute overflow-hidden" style={area}>
                    <Sparkline spec={spark} values={values} width={area.width} height={area.height} />
                </div>
            );
        }
        const style = styleAt(row, col) ?? {};
        const display = engine.display(sheetId, row, col, style);
        if (display.text === '') return null;
        const chip = control?.kind === 'dropdown';

        const align = style.align ?? display.align;
        const wrap = style.wrap ?? 'overflow';
        // Text (not numbers) runs on into empty neighbours.
        let from = col;
        let to = col;
        if (wrap === 'overflow' && !chip && !merged && style.rot === undefined && typeof engine.value(sheetId, row, col) === 'string') {
            const reach = 20;
            if (align !== 'right') while (to + 1 < colCount && to - col < reach && !hasValue(row, to + 1)) to++;
            if (align !== 'left') while (from > 0 && col - from < reach && !hasValue(row, from - 1)) from--;
            if (align === 'center') {
                const side = Math.min(col - from, to - col);
                from = col - side;
                to = col + side;
            }
        }
        const decoration = [style.u && 'underline', style.s && 'line-through'].filter(Boolean).join(' ');

        return (
            <div
                key={`${row}:${col}`}
                className="absolute flex overflow-hidden px-1"
                style={{
                    ...(merged ? area : box(row, col, 1, to - from + 1)),
                    left: merged ? area.left : lefts[from],
                    alignItems: style.valign === 'top' ? 'flex-start' : style.valign === 'middle' ? 'center' : 'flex-end',
                    justifyContent: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
                    textAlign: align,
                    fontFamily: style.font ? `"${style.font}", Arial, sans-serif` : undefined,
                    fontSize: style.size ? fontPx(style) : undefined,
                    lineHeight: `${lineHeight(style)}px`,
                    paddingBottom: style.valign === 'top' || style.valign === 'middle' ? 0 : 2,
                    fontWeight: style.b ? 700 : undefined,
                    fontStyle: style.i ? 'italic' : undefined,
                    textDecoration: decoration || undefined,
                    color: display.color ?? style.color,
                }}
            >
                {chip ? (
                    <span
                        className="mr-4 mb-px min-w-0 truncate rounded-full px-2 text-[12px] leading-[17px] text-black"
                        style={{ background: control.color ?? '#e8eaed' }}
                    >
                        {display.text}
                    </span>
                ) : (
                    <span
                        className={cn('min-w-0', wrap === 'wrap' && style.rot === undefined ? 'break-words whitespace-pre-wrap' : 'whitespace-pre')}
                        style={rotation(style.rot)}
                    >
                        {display.text}
                    </span>
                )}
            </div>
        );
    };

    /** Checkboxes, dropdown arrows and the red corner on invalid data. */
    const renderControl = (row: number, col: number) => {
        const control = validation?.(row, col);
        if (!control || areaOf(row, col).hidden) return null;
        const cellBox = areaOf(row, col).area;
        return (
            <Fragment key={`dv-${row}:${col}`}>
                {control.kind === 'checkbox' && (
                    <button
                        type="button"
                        role="checkbox"
                        aria-checked={control.checked}
                        aria-label={`Checkbox ${colName(col)}${row + 1}`}
                        disabled={readOnly}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={() => onToggleCheckbox?.(row, col)}
                        className={cn(
                            'absolute z-[2] flex size-[15px] items-center justify-center rounded-[3px] border-2',
                            control.checked ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/45 bg-background',
                        )}
                        style={{ top: cellBox.top + (cellBox.height - 15) / 2, left: cellBox.left + (cellBox.width - 15) / 2 }}
                    >
                        {control.checked && <Check className="size-3" strokeWidth={3.5} />}
                    </button>
                )}
                {control.kind === 'dropdown' && !readOnly && (
                    <button
                        type="button"
                        aria-label={`Choose a value for ${colName(col)}${row + 1}`}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={(event) => onDropdown?.(row, col, event.clientX, event.clientY)}
                        className="text-foreground/60 hover:text-foreground absolute z-[2] flex w-4 items-center justify-center"
                        style={{ top: cellBox.top, left: cellBox.left + cellBox.width - 17, height: cellBox.height }}
                    >
                        <ChevronDown className="size-3.5" />
                    </button>
                )}
                {control.invalid && (
                    <div
                        aria-hidden
                        className="pointer-events-none absolute z-[2] size-0 border-t-[7px] border-l-[7px] border-t-red-600 border-l-transparent"
                        style={{ top: cellBox.top, left: cellBox.left + cellBox.width - 7 }}
                    />
                )}
            </Fragment>
        );
    };

    const BORDER_WIDTH = { thin: 1, medium: 2, thick: 3, dashed: 1, dotted: 1, double: 3 } as const;
    const BORDER_CSS = { thin: 'solid', medium: 'solid', thick: 'solid', dashed: 'dashed', dotted: 'dotted', double: 'double' } as const;

    /** Borders sit on the grid lines, centred on them, above the text. */
    const renderBorders = (row: number, col: number) => {
        const bd = cells.get(cellKey(row, col))?.st?.bd;
        if (!bd || areaOf(row, col).hidden) return null;
        const merge = mergeAt(row, col);
        const [lastRow, lastCol] = merge ? [merge.bottom, merge.right] : [row, col];
        const line = (side: 't' | 'r' | 'b' | 'l') => {
            const border = bd[side];
            if (!border) return null;
            const width = BORDER_WIDTH[border.s] ?? 1;
            const offset = 1 + Math.floor((width - 1) / 2);
            const css = `${width}px ${BORDER_CSS[border.s] ?? 'solid'} ${border.c}`;
            const horizontal = side === 't' || side === 'b';
            const at = side === 't' ? tops[row] : side === 'b' ? tops[lastRow + 1] : side === 'l' ? lefts[col] : lefts[lastCol + 1];
            return (
                <div
                    key={`bd-${row}:${col}:${side}`}
                    className="pointer-events-none absolute z-[1]"
                    style={
                        horizontal
                            ? { top: at - offset, left: lefts[col] - 1, width: lefts[lastCol + 1] - lefts[col] + 1, height: width, borderTop: css }
                            : { left: at - offset, top: tops[row] - 1, height: tops[lastRow + 1] - tops[row] + 1, width, borderLeft: css }
                    }
                />
            );
        };
        return [line('t'), line('r'), line('b'), line('l')];
    };

    const editorBox = editing ? areaOf(editing.row, editing.col).area : areaOf(selection.anchor.row, selection.anchor.col).area;
    const editingStyle = editing ? cells.get(cellKey(editing.row, editing.col))?.st : undefined;

    /** Everything drawn in one pane: grid lines, cells, selection, presence, and the bits that live in the active cell's pane. */
    const renderPane = (name: PaneName, rows: number[], cols: number[]) => {
        const shownRows = visible(rows);
        // Merges whose top-left cell is scrolled out of view still draw, from that cell.
        const outside: Pos[] = (merges ?? [])
            .filter(
                (m) =>
                    rows.length &&
                    cols.length &&
                    m.top <= rows[rows.length - 1] &&
                    m.bottom >= rows[0] &&
                    m.left <= cols[cols.length - 1] &&
                    m.right >= cols[0],
            )
            .filter((m) => !shownRows.includes(m.top) || !cols.includes(m.left))
            .map((m) => ({ row: m.top, col: m.left }));
        const each = (draw: (row: number, col: number) => ReactNode) => [
            ...shownRows.flatMap((row) => cols.map((col) => draw(row, col))),
            ...outside.map(({ row, col }) => draw(row, col)),
        ];
        // Text from cells just left of the view can run on into it.
        const textCols = cols.length && cols[0] >= frozenCols ? span(Math.max(frozenCols, cols[0] - 10), cols[cols.length - 1]) : cols;

        return (
            <>
                {shownRows.map((row) => (
                    <div
                        key={`line-${row}`}
                        className="absolute border-b"
                        style={{ top: tops[row], left: 0, height: tops[row + 1] - tops[row], width: totalWidth }}
                    />
                ))}
                {cols.map((col) => (
                    <div
                        key={`col-${col}`}
                        className="absolute top-0 border-r"
                        style={{ left: lefts[col], width: widths[col], height: totalHeight }}
                    />
                ))}

                {each(renderFill)}
                {[...shownRows.flatMap((row) => textCols.map((col) => renderText(row, col))), ...outside.map(({ row, col }) => renderText(row, col))]}
                {each(renderBorders)}
                {validation && each(renderControl)}

                {[...(highlightCells ?? [])].map((key) => {
                    const { row, col } = parseKey(key);
                    if (!shownRows.includes(row) || !cols.includes(col)) return null;
                    return (
                        <div
                            key={`changed-${key}`}
                            className="pointer-events-none absolute border border-emerald-600/60 bg-emerald-500/20"
                            style={box(row, col)}
                        />
                    );
                })}

                {[...(commentCells ?? [])].map((key) => {
                    const { row, col } = parseKey(key);
                    if (!shownRows.includes(row) || !cols.includes(col)) return null;
                    // A small triangle in the cell's top-right corner.
                    return (
                        <div
                            key={`comment-${key}`}
                            aria-hidden
                            className="pointer-events-none absolute size-0 border-t-[7px] border-l-[7px] border-t-amber-500 border-l-transparent"
                            style={{ top: tops[row], left: lefts[col + 1] - 7 }}
                        />
                    );
                })}

                {filter &&
                    !hiddenRows.has(filter.range.top) &&
                    rows.includes(filter.range.top) &&
                    cols
                        .filter((col) => col >= filter.range.left && col <= filter.range.right)
                        .map((col) => (
                            <button
                                key={`filter-${col}`}
                                aria-label={`Filter column ${colName(col)}`}
                                onMouseDown={(event) => event.stopPropagation()}
                                onClick={(event) => onFilterMenu(col, event.clientX, event.clientY)}
                                className={cn(
                                    'absolute z-10 flex size-[17px] items-center justify-center rounded-sm',
                                    filter.active.has(col)
                                        ? 'bg-emerald-600 text-white'
                                        : 'text-emerald-700 hover:bg-emerald-100 dark:text-emerald-400',
                                )}
                                style={{ top: tops[filter.range.top] + 2, left: lefts[col + 1] - 19 }}
                            >
                                <Filter className={cn('size-3', filter.active.has(col) && 'fill-current')} />
                            </button>
                        ))}

                {(range.top !== range.bottom || range.left !== range.right) && !isOneMerge && (
                    <div
                        className="border-primary bg-primary/10 pointer-events-none absolute border"
                        style={box(range.top, range.left, range.bottom - range.top + 1, range.right - range.left + 1)}
                    />
                )}

                {others.map((person) => (
                    <div
                        key={person.clientId}
                        className="pointer-events-none absolute border-2"
                        style={{ ...box(person.row, person.col), borderColor: person.color }}
                    >
                        <span
                            className="absolute -top-4 -right-0.5 rounded-t px-1 text-[10px] leading-4 whitespace-nowrap text-white"
                            style={{ background: person.color }}
                        >
                            {person.name}
                        </span>
                    </div>
                ))}

                <div
                    className="border-primary pointer-events-none absolute border-2"
                    style={areaOf(selection.anchor.row, selection.anchor.col).area}
                />

                {fillTarget && (
                    <div
                        className="border-foreground/60 pointer-events-none absolute border-2 border-dashed"
                        style={box(fillTarget.top, fillTarget.left, fillTarget.bottom - fillTarget.top + 1, fillTarget.right - fillTarget.left + 1)}
                    />
                )}

                {!readOnly && !editing && paneOf({ row: range.bottom, col: range.right }) === name && (
                    <div
                        role="button"
                        aria-label="Fill handle: drag to fill, double-click to fill down"
                        title="Drag to fill, double-click to fill down"
                        onMouseDown={startFill}
                        onDoubleClick={(event) => {
                            event.stopPropagation();
                            actions.autoFill(range);
                        }}
                        className="border-background bg-primary absolute z-10 size-[7px] cursor-crosshair border"
                        style={{ top: tops[range.bottom + 1] - 4, left: lefts[range.right + 1] - 4 }}
                    />
                )}

                {paneOf(editing ?? selection.anchor) === name && (
                    <input
                        ref={input}
                        aria-label={`${editing ? 'Edit' : 'Cell'} ${colName(editing?.col ?? selection.anchor.col)}${(editing?.row ?? selection.anchor.row) + 1}`}
                        value={editing?.value ?? ''}
                        readOnly={readOnly}
                        // Typing over a selected cell replaces its contents.
                        onChange={(event) => {
                            referenceSpan.current = null;
                            setCaret(event.target.selectionStart ?? event.target.value.length);
                            onEdit(
                                editing
                                    ? { ...editing, value: event.target.value }
                                    : { ...selection.anchor, value: event.target.value, origin: 'typing' },
                            );
                        }}
                        onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
                        onKeyDown={onInputKeyDown}
                        onCopy={(event) => onCopy(event, false)}
                        onCut={(event) => onCopy(event, true)}
                        onPaste={onPaste}
                        onMouseDown={(event) => editing && event.stopPropagation()}
                        className={cn(
                            'absolute z-20 px-1 font-[Arial,sans-serif] text-[13px] outline-none',
                            editing ? 'border-primary bg-background border-2 shadow-md' : 'pointer-events-none border-0 bg-transparent opacity-0',
                        )}
                        style={{
                            ...editorBox,
                            minWidth: editorBox.width,
                            height: editorBox.height || ROW_HEIGHT,
                            fontFamily: editingStyle?.font ? `"${editingStyle.font}", Arial, sans-serif` : undefined,
                            fontSize: editingStyle?.size ? fontPx(editingStyle) : undefined,
                            fontWeight: editingStyle?.b ? 700 : undefined,
                            fontStyle: editingStyle?.i ? 'italic' : undefined,
                        }}
                    />
                )}

                {editing && paneOf(editing) === name && suggestions.length > 0 && (
                    <ul
                        role="listbox"
                        aria-label="Functions"
                        className="bg-popover absolute z-30 w-60 overflow-hidden rounded-md border py-1 text-xs shadow-lg"
                        style={{ top: editorBox.top + editorBox.height + 2, left: editorBox.left }}
                    >
                        {suggestions.map((name, index) => (
                            <li key={name} role="option" aria-selected={index === suggestion}>
                                <button
                                    type="button"
                                    onMouseDown={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        acceptSuggestion(name);
                                    }}
                                    className={cn('flex w-full flex-col px-3 py-1 text-left', index === suggestion && 'bg-muted')}
                                >
                                    <span className="font-mono font-medium">{name}</span>
                                    {SIGNATURES[name] && <span className="text-muted-foreground truncate">{SIGNATURES[name].about}</span>}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {editing && paneOf(editing) === name && !suggestions.length && formula?.call && (
                    <div
                        role="tooltip"
                        className="bg-popover pointer-events-none absolute z-30 max-w-80 rounded-md border px-3 py-2 text-xs shadow-lg"
                        style={{ top: editorBox.top + editorBox.height + 2, left: editorBox.left }}
                    >
                        <p className="font-mono">
                            {formula.call.name}(
                            {(SIGNATURES[formula.call.name]?.args ?? ['…']).map((arg, index, all) => {
                                const repeats = arg.includes('…');
                                const current = index === Math.min(formula.call!.arg, all.length - 1) || (repeats && formula.call!.arg >= index);
                                return (
                                    <span key={arg}>
                                        {index > 0 && ', '}
                                        <span className={cn(current && 'text-primary font-bold')}>{arg}</span>
                                    </span>
                                );
                            })}
                            )
                        </p>
                        {SIGNATURES[formula.call.name] && <p className="text-muted-foreground mt-1">{SIGNATURES[formula.call.name].about}</p>}
                    </div>
                )}
                {editing?.value.startsWith('=') &&
                    formulaRanges(editing.value, sheet.get('name') as string).map((ref, index) => (
                        <div
                            key={`ref-${index}`}
                            className="pointer-events-none absolute z-[3] border-2 border-dashed"
                            style={{
                                ...box(ref.top, ref.left, ref.bottom - ref.top + 1, ref.right - ref.left + 1),
                                borderColor: `var(--viz-${(index % 8) + 1})`,
                                background: `color-mix(in srgb, var(--viz-${(index % 8) + 1}) 10%, transparent)`,
                            }}
                        />
                    ))}

                {name === 'main' && overlay}
            </>
        );
    };

    const cellHandlers = {
        onMouseDown: (event: ReactMouseEvent) => startDrag(event, (pos) => (event.shiftKey ? { anchor: anchor.current, focus: pos } : single(pos))),
        onContextMenu: (event: ReactMouseEvent) => contextMenu(event, 'cell'),
        onDoubleClick: (event: ReactMouseEvent) => {
            if (readOnly) return;
            const pos = posAt(event.clientX, event.clientY);
            onEdit({ ...pos, value: rawAt(pos), origin: 'explicit' });
        },
    };

    /** A frozen pane: clipped, showing sheet coordinates offset so they line up with the scrolling pane. */
    const frozenPane = (
        name: PaneName,
        rows: number[],
        cols: number[],
        frame: { top: number; left: number; width: number; height: number },
        offset: { x: number; y: number },
    ) => (
        <div
            className="bg-background absolute z-[5] overflow-hidden"
            style={{ top: HEADER_HEIGHT + frame.top, left: HEADER_WIDTH + frame.left, width: frame.width, height: frame.height }}
        >
            <div
                className="relative"
                style={{ width: totalWidth, height: totalHeight, transform: `translate(${-offset.x}px, ${-offset.y}px)` }}
                {...cellHandlers}
            >
                {renderPane(name, rows, cols)}
            </div>
        </div>
    );

    const headerCol = (col: number) => (
        <div
            key={col}
            className={cn(
                'text-muted-foreground absolute top-0 flex h-full items-center justify-center border-r text-xs',
                col >= range.left && col <= range.right && 'text-foreground dark:bg-primary/30 bg-[hsl(216,80%,88%)] font-semibold',
            )}
            style={{ left: lefts[col], width: widths[col] }}
            onMouseDown={(event) => startDrag(event, (pos) => ({ anchor: { row: 0, col }, focus: { row: rowCount - 1, col: pos.col } }))}
            onContextMenu={(event) => contextMenu(event, 'col')}
        >
            {colName(col)}
            <span className="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize" onMouseDown={(event) => startResize(event, col)} />
        </div>
    );

    const headerRow = (row: number) => (
        <div
            key={row}
            className={cn(
                'text-muted-foreground absolute right-0 left-0 flex items-center justify-center border-b text-xs',
                row >= range.top && row <= range.bottom && 'text-foreground dark:bg-primary/30 bg-[hsl(216,80%,88%)] font-semibold',
            )}
            style={{ top: tops[row], height: tops[row + 1] - tops[row] }}
            onMouseDown={(event) => startDrag(event, (pos) => ({ anchor: { row, col: 0 }, focus: { row: pos.row, col: colCount - 1 } }))}
            onContextMenu={(event) => contextMenu(event, 'row')}
        >
            {row + 1}
            <span
                className="absolute right-0 -bottom-1 left-0 z-10 h-2 cursor-row-resize"
                title="Drag to resize, double-click to fit"
                onMouseDown={(event) => startRowResize(event, row)}
                onDoubleClick={(event) => (event.stopPropagation(), actions.resizeRow(row, null))}
            />
        </div>
    );

    const paneWidth = Math.max(0, size.width - frozenWidth);
    const paneHeight = Math.max(0, size.height - frozenHeight);

    return (
        <div data-sheet-grid className="bg-background text-foreground relative min-h-0 flex-1 font-[Arial,sans-serif] text-[13px] select-none">
            <button
                aria-label="Select all"
                className="bg-muted absolute top-0 left-0 z-20 border-r border-b"
                style={{ width: HEADER_WIDTH, height: HEADER_HEIGHT }}
                onClick={() => select({ anchor: { row: 0, col: 0 }, focus: { row: rowCount - 1, col: colCount - 1 } }, { row: 0, col: 0 })}
            />

            {/* Column headers: frozen ones stay, the rest follow the horizontal scroll. */}
            <div
                className="bg-muted absolute top-0 right-0 z-10 overflow-hidden border-b"
                style={{ left: HEADER_WIDTH + frozenWidth, height: HEADER_HEIGHT }}
            >
                <div className="relative h-full" style={{ width: totalWidth, transform: `translateX(${-(scroll.left + frozenWidth)}px)` }}>
                    {mainCols.map(headerCol)}
                </div>
            </div>
            {frozenCols > 0 && (
                <div
                    className="bg-muted absolute top-0 z-10 overflow-hidden border-r-2 border-b"
                    style={{ left: HEADER_WIDTH, width: frozenWidth, height: HEADER_HEIGHT }}
                >
                    <div className="relative h-full">{frozenColList.map(headerCol)}</div>
                </div>
            )}

            {/* Row headers, the same way. */}
            <div
                className="bg-muted absolute bottom-0 left-0 z-10 overflow-hidden border-r"
                style={{ top: HEADER_HEIGHT + frozenHeight, width: HEADER_WIDTH }}
            >
                <div className="relative" style={{ height: totalHeight, transform: `translateY(${-(scroll.top + frozenHeight)}px)` }}>
                    {visible(mainRows).map(headerRow)}
                </div>
            </div>
            {frozenRows > 0 && (
                <div
                    className="bg-muted absolute left-0 z-10 overflow-hidden border-r border-b-2"
                    style={{ top: HEADER_HEIGHT, width: HEADER_WIDTH, height: frozenHeight }}
                >
                    <div className="relative">{visible(frozenRowList).map(headerRow)}</div>
                </div>
            )}

            {/* The scrolling pane. Frozen panes sit on top of its edges. */}
            <div
                ref={scroller}
                role="grid"
                aria-label="Spreadsheet"
                aria-rowcount={rowCount}
                aria-colcount={colCount}
                className="absolute right-0 bottom-0 overflow-auto outline-none"
                style={{ top: HEADER_HEIGHT, left: HEADER_WIDTH }}
                onScroll={(event) => setScroll({ top: event.currentTarget.scrollTop, left: event.currentTarget.scrollLeft })}
            >
                <div className="relative" style={{ width: totalWidth, height: totalHeight + (onAddRows ? 48 : 0) }} {...cellHandlers}>
                    {renderPane('main', mainRows, mainCols)}
                    {onAddRows && !readOnly && rowCount < ROWS && <AddRows top={totalHeight} onAdd={onAddRows} />}
                </div>
            </div>

            {frozenRows > 0 &&
                frozenPane(
                    'top',
                    frozenRowList,
                    mainCols,
                    { top: 0, left: frozenWidth, width: paneWidth, height: frozenHeight },
                    { x: scroll.left + frozenWidth, y: 0 },
                )}
            {frozenCols > 0 &&
                frozenPane(
                    'left',
                    mainRows,
                    frozenColList,
                    { top: frozenHeight, left: 0, width: frozenWidth, height: paneHeight },
                    { x: 0, y: scroll.top + frozenHeight },
                )}
            {frozenRows > 0 &&
                frozenCols > 0 &&
                frozenPane('corner', frozenRowList, frozenColList, { top: 0, left: 0, width: frozenWidth, height: frozenHeight }, { x: 0, y: 0 })}

            {/* Thick lines where the frozen panes end. */}
            {frozenRows > 0 && (
                <div
                    className="bg-muted-foreground/40 pointer-events-none absolute right-0 z-[6] h-[3px]"
                    style={{ top: HEADER_HEIGHT + frozenHeight - 1, left: HEADER_WIDTH }}
                />
            )}
            {frozenCols > 0 && (
                <div
                    className="bg-muted-foreground/40 pointer-events-none absolute bottom-0 z-[6] w-[3px]"
                    style={{ left: HEADER_WIDTH + frozenWidth - 1, top: HEADER_HEIGHT }}
                />
            )}
        </div>
    );
}
