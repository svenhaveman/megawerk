import { AccountMenu } from '@/components/account-menu';
import { AppIcon } from '@/components/app-icon';
import { AppLauncher } from '@/components/app-launcher';
import { Presence } from '@/components/docs/presence';
import { Tool } from '@/components/docs/toolbar';
import { ShareDialog } from '@/components/share-dialog';
import { CellCommentCard, CommentsPanel } from '@/components/sheets/cell-comments';
import { ChartEditor } from '@/components/sheets/chart-editor';
import { ChartLayer } from '@/components/sheets/chart-layer';
import { type SheetCommands } from '@/components/sheets/commands';
import { type ContextMenuState, SheetContextMenu } from '@/components/sheets/context-menu';
import { RemoveDuplicatesDialog, SortRangeDialog, SplitTextDialog } from '@/components/sheets/data-dialogs';
import { FilterMenu, type FilterMenuState } from '@/components/sheets/filter-menu';
import { FindReplace } from '@/components/sheets/find-replace';
import { AlternatingColorsPanel, ConditionalFormatPanel } from '@/components/sheets/format-panels';
import { FormulaBar } from '@/components/sheets/formula-bar';
import { Grid, type GridActions, type Move, type Remote } from '@/components/sheets/grid';
import { SheetMenubar } from '@/components/sheets/menubar';
import { CustomFormatDialog } from '@/components/sheets/number-formats';
import { CreatePivotDialog, PivotEditor } from '@/components/sheets/pivot-editor';
import { PrintDialog, type PrintScope } from '@/components/sheets/print-dialog';
import { ProtectionPanel } from '@/components/sheets/protection-panel';
import { SheetTabs } from '@/components/sheets/sheet-tabs';
import { FUNCTIONS, SheetToolbar } from '@/components/sheets/toolbar';
import { DropdownPicker, ValidationPanel } from '@/components/sheets/validation-panel';
import { SheetVersionPreview } from '@/components/sheets/version-preview';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { NameVersionDialog, VersionHistory } from '@/components/version-history';
import { type SaveSource, useAutosave } from '@/hooks/use-autosave';
import { useCollaboration } from '@/hooks/use-collaboration';
import { type Draft, useComments } from '@/hooks/use-comments';
import { appByKey } from '@/lib/apps';
import { colorFor } from '@/lib/colors';
import { type Role } from '@/lib/drive';
import { chartData, chartRangeName, parseChartRange, placeChart, suggestChartType } from '@/lib/sheets/charts';
import { adoptThreads, cellLabel, locateThread } from '@/lib/sheets/comments';
import { bandingsOf, conditionalRulesOf, createDecorator } from '@/lib/sheets/conditional';
import { FormulaEngine } from '@/lib/sheets/engine';
import { columnValues, dataRegion, filterOf, type FilterView, hiddenRows, viewsOf } from '@/lib/sheets/filter';
import { DEFAULT_FIND, findAll, type FindOptions, replaceAll, replaceInCell } from '@/lib/sheets/find';
import { closeBrackets } from '@/lib/sheets/formula-help';
import { computeRowHeights } from '@/lib/sheets/layout';
import {
    type Banding,
    cellKey,
    cellName,
    type CellRef,
    cellsOf,
    type CellStyle,
    chartsOf,
    type ChartSpec,
    colName,
    colsOf,
    commentCellsOf,
    type ConditionalRule,
    createSheet,
    DEFAULT_COL_WIDTH,
    type FilterSpec,
    fromJSON,
    NEW_COLS,
    NEW_ROWS,
    type PivotSpec,
    type Protection,
    ROWS,
    rowsOf,
    sheetsOf,
    sizeOf,
    type SpreadsheetJSON,
    toJSON,
    type ValidationRule,
} from '@/lib/sheets/model';
import {
    addSheet,
    applyBorders,
    applyStyle,
    changeStructure,
    clearFormat,
    clearRange,
    copyRange,
    deleteSheet,
    duplicateSheet,
    fill,
    fromCsv,
    lastCopy,
    LOCAL,
    mergeCells,
    mergesOf,
    moveSheet,
    paste,
    type PasteMode,
    removeDuplicates,
    renameSheet,
    setRaw,
    setSheetLook,
    sheetNameError,
    sortRange,
    sortRows,
    splitText,
    toCsv,
    trimWhitespace,
    unmergeCells,
    usedExtent,
} from '@/lib/sheets/operations';
import { computePivot, pivotArea, pivotsOf, readSource, writePivot } from '@/lib/sheets/pivot';
import { sheetPreview } from '@/lib/sheets/preview';
import { printDocument, printHtml, type PrintOptions, sheetTable } from '@/lib/sheets/print';
import { mayEdit, protectionsOf, touchedProtections } from '@/lib/sheets/protection';
import { clamp, type Editing, rangeName, rangeOf, type Selection, single } from '@/lib/sheets/selection';
import { checkboxValues, describeRule, validationRulesOf, Validator } from '@/lib/sheets/validation';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { Cloud, CloudAlert, CloudUpload, Copy, Eye, Lock, MessageSquareText, Star, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';

interface Props {
    spreadsheet: {
        id: string;
        name: string;
        starred: boolean;
        content: SpreadsheetJSON;
        version: number;
        role: Role;
        owner_name: string;
    };
    collabUrl: string | null;
}

const statusLabels = {
    connecting: { label: 'Connecting…', icon: CloudUpload },
    saved: { label: 'Saved to Drive', icon: Cloud },
    unsaved: { label: 'Saving…', icon: CloudUpload },
    saving: { label: 'Saving…', icon: CloudUpload },
    offline: { label: "Offline. Your changes will sync when you're back.", icon: CloudAlert },
} as const;

function download(filename: string, body: string) {
    const url = URL.createObjectURL(new Blob([body], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: filename }).click();
    URL.revokeObjectURL(url);
}

export default function SpreadsheetEditor({ spreadsheet, collabUrl }: Props) {
    const { auth, notice: flashNotice } = usePage<SharedData>().props;
    const canEdit = spreadsheet.role === 'owner' || spreadsheet.role === 'editor';
    const { provider, state: syncState, people } = useCollaboration(collabUrl, spreadsheet.id, route('sheets.collab-token', spreadsheet.id));

    // With collaboration the server fills the shared document; otherwise start from the saved JSON.
    const [doc] = useState(() => {
        if (provider) return provider.document;
        const local = new Y.Doc();
        fromJSON(local, spreadsheet.content);
        return local;
    });
    const [engine] = useState(() => new FormulaEngine(doc));
    // One undo step per edit (each edit is one transaction).
    const [undoManager] = useState(
        () => new Y.UndoManager([sheetsOf(doc), commentCellsOf(doc)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 }),
    );
    const [revision, setRevision] = useState(0);
    const [activeId, setActiveId] = useState<string>(spreadsheet.content.sheets[0]?.id ?? 's1');
    const [selection, setSelection] = useState<Selection>(single({ row: 0, col: 0 }));
    const [editing, setEditing] = useState<Editing | null>(null);
    const [others, setOthers] = useState<Remote[]>([]);
    const [name, setName] = useState(spreadsheet.name);
    const [sharing, setSharing] = useState(false);
    const csvInput = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const bump = () => setRevision((value) => value + 1);
        doc.on('update', bump);
        return () => {
            doc.off('update', bump);
            engine.destroy();
            undoManager.destroy();
        };
    }, [doc, engine, undoManager]);

    const sheets = sheetsOf(doc).toArray();
    const sheet = sheets.find((candidate) => candidate.get('id') === activeId) ?? sheets[0];
    const sheetId = (sheet?.get('id') as string | undefined) ?? activeId;

    // Someone deleted the sheet we were on: move to the first one.
    useEffect(() => {
        if (sheet && sheetId !== activeId) setActiveId(sheetId);
    }, [sheet, sheetId, activeId]);

    // Tell others where we are, and show where they are.
    useEffect(() => {
        const awareness = provider?.awareness;
        if (!awareness) return;
        awareness.setLocalStateField('user', { id: auth.user.id, name: auth.user.name, color: colorFor(auth.user.id) });
        awareness.setLocalStateField('cell', { sheet: sheetId, ...selection.anchor });
    }, [provider, sheetId, selection.anchor, auth.user]);

    useEffect(() => {
        const awareness = provider?.awareness;
        if (!awareness) return;
        const update = () =>
            setOthers(
                [...awareness.getStates().entries()]
                    .filter(([clientId, state]) => clientId !== awareness.clientID && state.user && state.cell?.sheet === sheetId)
                    .map(([clientId, state]) => ({
                        clientId,
                        name: state.user.name,
                        color: state.user.color,
                        row: state.cell.row,
                        col: state.cell.col,
                    })),
            );
        awareness.on('change', update);
        update();
        return () => awareness.off('change', update);
    }, [provider, sheetId]);

    const saveSource = useMemo<SaveSource | null>(
        () =>
            !provider && canEdit
                ? {
                      getJSON: () => toJSON(doc),
                      getPreview: () => sheetPreview(doc, engine),
                      subscribe: (onChange) => {
                          const handler = (_update: Uint8Array, origin: unknown) => origin === LOCAL && onChange();
                          doc.on('update', handler);
                          return () => doc.off('update', handler);
                      },
                  }
                : null,
        [provider, canEdit, doc, engine],
    );
    const autosaveState = useAutosave(saveSource, route('sheets.update', spreadsheet.id), spreadsheet.version);
    const saveState = provider ? syncState : autosaveState;

    const write = (change: () => void) => canEdit && doc.transact(change, LOCAL);
    const range = rangeOf(selection);
    const activeCell = sheet ? cellsOf(sheet).get(cellKey(selection.anchor.row, selection.anchor.col)) : undefined;
    const activeStyle: CellStyle = activeCell?.st ?? {};
    const size = useMemo(() => (sheet ? sizeOf(sheet) : { rows: NEW_ROWS, cols: NEW_COLS }), [sheet, revision]); // eslint-disable-line react-hooks/exhaustive-deps

    const select = (next: Selection) => {
        setSelection({ anchor: clamp(next.anchor, size), focus: clamp(next.focus, size) });
    };

    const commit = (pos: { row: number; col: number }, typed: string, move: Move) => {
        const value = closeBrackets(typed);
        // Rules set to reject invalid input keep the cell as it was.
        const located = validator?.ruleAt(pos.row, pos.col);
        if (located?.rule.strict && !validator!.accepts(pos.row, pos.col, value)) {
            setNotice(`There was a problem with ${cellName(pos.row, pos.col)}: ${describeRule(located.rule)}.`);
            setEditing(null);
            return;
        }
        write(() => setRaw(sheet, pos, value));
        setEditing(null);
        const delta = { down: [1, 0], up: [-1, 0], right: [0, 1], left: [0, -1], none: [0, 0] }[move];
        select(single({ row: pos.row + delta[0], col: pos.col + delta[1] }));
    };

    const actions: GridActions = {
        commit,
        clear: (target) => write(() => clearRange(sheet, target)),
        toggleStyle: (key) => write(() => applyStyle(sheet, range, { [key]: !activeStyle[key] })),
        clearFormat: (target) => write(() => clearFormat(sheet, target)),
        undo: () => undoManager.undo(),
        redo: () => undoManager.redo(),
        copy: (target) => copyRange(sheet, sheetId, engine, target),
        paste: (at, text, cells, mode) => write(() => paste(sheet, at, text, cells, mode)),
        resizeColumn: (col, width) => write(() => colsOf(sheet).set(String(col), width)),
        resizeRow: (row, height) =>
            write(() => {
                if (!rowsOf(sheet)) sheet.set('rows', new Y.Map<number>());
                if (height === null) rowsOf(sheet)!.delete(String(row));
                else rowsOf(sheet)!.set(String(row), height);
            }),
        fill: (source, target) => {
            write(() => fill(sheet, source, target));
            select({ anchor: { row: target.top, col: target.left }, focus: { row: target.bottom, col: target.right } });
        },
        autoFill: (source) => {
            // Down to where the data in the column beside the selection ends.
            const cells = cellsOf(sheet);
            let last = source.bottom;
            for (const col of [source.left - 1, source.right + 1].filter((col) => col >= 0 && col < size.cols)) {
                let row = source.top;
                while (row + 1 < size.rows && cells.has(cellKey(row + 1, col))) row++;
                last = Math.max(last, row);
            }
            if (last > source.bottom) actions.fill(source, { ...source, bottom: last });
        },
    };

    const [notice, setNotice] = useState<string | null>(flashNotice);
    const [filterMenu, setFilterMenu] = useState<FilterMenuState | null>(null);
    const [focusRequest, setFocusRequest] = useState(0);
    const frozenRows = (sheet?.get('frozenRows') as number | undefined) ?? 0;
    const frozenCols = (sheet?.get('frozenCols') as number | undefined) ?? 0;
    // A filter view is each person's own: which one is on lives here (and in the address, to pass on), not in the document.
    const [filterViewId, setActiveView] = useState<string | null>(() => new URLSearchParams(window.location.search).get('fv'));
    const views = sheet ? viewsOf(sheet) : [];
    const view = views.find((each) => each.id === filterViewId) ?? null;
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (view) params.set('fv', view.id);
        else params.delete('fv');
        const query = params.toString();
        window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }, [view]);
    // The shared document may still be syncing on the first render.
    const filter = view ?? (sheet ? filterOf(sheet) : null);
    const hidden = useMemo(
        () => (sheet ? hiddenRows(sheet, sheetId, engine, filter) : new Set<number>()),
        // The revision counts edits: values change which rows a filter hides.
        [sheet, sheetId, engine, revision, filter], // eslint-disable-line react-hooks/exhaustive-deps
    );
    /** Change the filter in use: the open filter view, or the sheet's own filter. */
    const setFilter = (next: FilterSpec | null) =>
        write(() => {
            if (!view) return sheet.set('filter', next);
            sheet.set(
                'filterViews',
                viewsOf(sheet).map((each) => (each.id === view.id && next ? { ...each, ...next } : each)),
            );
        });
    const changeViews = (change: (views: FilterView[]) => FilterView[]) => write(() => sheet.set('filterViews', change(viewsOf(sheet))));
    const createFilterView = () => {
        const base = filter ?? { ...(range.top === range.bottom && range.left === range.right ? dataRegion(sheet, range) : range), hidden: {} };
        const created: FilterView = { ...base, hidden: { ...base.hidden }, id: crypto.randomUUID(), name: `Filter ${views.length + 1}` };
        changeViews((current) => [...current, created]);
        setActiveView(created.id);
    };
    const gridFilter = useMemo(
        () =>
            filter
                ? {
                      range: filter,
                      active: new Set([
                          ...Object.entries(filter.hidden)
                              .filter(([, values]) => values.length)
                              .map(([col]) => Number(col)),
                          ...Object.keys(filter.conditions ?? {}).map(Number),
                      ]),
                  }
                : null,
        [filter],
    );
    const [menu, setMenu] = useState<ContextMenuState | null>(null);

    // Formatting: row heights that fit their contents, alternating colours and conditional formats, the format painter.
    const rowHeights = useMemo(
        () => (sheet ? computeRowHeights(sheet, sheetId, engine) : undefined),
        [sheet, sheetId, engine, revision], // eslint-disable-line react-hooks/exhaustive-deps
    );
    const rowTops = useMemo(() => {
        const result = [0];
        for (let row = 0; row < size.rows; row++) result.push(result[row] + (hidden.has(row) ? 0 : (rowHeights?.[row] ?? 21)));
        return result;
    }, [rowHeights, hidden, size.rows]);
    const decorate = useMemo(
        () => (sheet ? createDecorator(sheet, sheetId, engine) : undefined),
        [sheet, sheetId, engine, revision], // eslint-disable-line react-hooks/exhaustive-deps
    );
    const merges = useMemo(() => (sheet ? mergesOf(sheet) : []), [sheet, revision]); // eslint-disable-line react-hooks/exhaustive-deps
    const [printOpen, setPrintOpen] = useState(false);
    const print = (scope: PrintScope, options: PrintOptions) => {
        const targets = scope === 'workbook' ? sheets.filter((each) => !each.get('hidden')) : [sheet];
        const tables = targets.map((each) => ({
            name: `${name} — ${each.get('name') as string}`,
            html: sheetTable(each, each.get('id') as string, engine, scope === 'selection' ? range : null, options),
        }));
        setPrintOpen(false);
        printHtml(printDocument(name, tables, options));
    };

    // Protected ranges: an edit of your own that touches one you may not edit is taken back (or, for warnings, confirmed first).
    const protectionGuard = useRef<(events: Y.YEvent<Y.AbstractType<unknown>>[], transaction: Y.Transaction) => void>(() => undefined);
    protectionGuard.current = (events, transaction) => {
        if (transaction.origin !== LOCAL) return;
        const blocked = touchedProtections(doc, events).filter((each) => !mayEdit(each, auth.user.id, spreadsheet.role === 'owner'));
        if (!blocked.length) return;
        window.setTimeout(() => {
            const strict = blocked.find((each) => !each.warningOnly);
            const label = (each: Protection) => each.description || each.range || 'this sheet';
            if (!strict && confirm(`You're about to edit a protected part of the spreadsheet (${label(blocked[0])}). Continue?`)) return;
            undoManager.undo();
            if (strict) setNotice(`You can't edit ${label(strict)}: it's protected. Ask the person who protected it to give you access.`);
        });
    };
    useEffect(() => {
        const guard = (events: Y.YEvent<Y.AbstractType<unknown>>[], transaction: Y.Transaction) => protectionGuard.current(events, transaction);
        sheetsOf(doc).observeDeep(guard);
        return () => sheetsOf(doc).unobserveDeep(guard);
    }, [doc]);

    // Pivot tables: editors' clients rewrite their cells whenever the data changes (identical results merge).
    const [pivotCreate, setPivotCreate] = useState(false);
    const [pivotEditing, setPivotEditing] = useState<string | null>(null);
    useEffect(() => {
        if (!canEdit || (provider && !provider.isSynced)) return;
        const timer = window.setTimeout(() => {
            for (const target of sheetsOf(doc).toArray()) {
                for (const spec of pivotsOf(target)) {
                    const data = readSource(doc, engine, spec, target.get('id') as string);
                    if (!data) continue;
                    const result = computePivot(spec, data);
                    doc.transact(() => writePivot(target, spec, result), 'pivot');
                }
            }
        }, 250);
        return () => window.clearTimeout(timer);
    }, [revision, canEdit, provider, syncState, doc, engine]);
    const quoteSheet = (name: string) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);
    const createPivot = (source: string, where: 'new' | 'here') => {
        const spec: PivotSpec = {
            id: `pv${Date.now().toString(36)}`,
            source,
            row: where === 'new' ? 0 : selection.anchor.row,
            col: where === 'new' ? 0 : selection.anchor.col,
            rows: [],
            columns: [],
            values: [],
            totals: true,
        };
        let targetId = sheetId;
        write(() => {
            if (where === 'new') targetId = addSheet(doc, {}, 'Pivot table');
            const target = sheetsOf(doc)
                .toArray()
                .find((each) => each.get('id') === targetId)!;
            target.set('pivots', [...pivotsOf(target), spec]);
        });
        setPivotCreate(false);
        setActiveId(targetId);
        setPivotEditing(spec.id);
        setFormatPanel('pivot');
    };
    const editingPivot = pivotEditing && sheet ? pivotsOf(sheet).find((spec) => spec.id === pivotEditing) : undefined;
    const pivotHere = sheet
        ? pivotsOf(sheet).find((spec) => {
              const area = pivotArea(sheet, spec.id) ?? { top: spec.row, left: spec.col, bottom: spec.row, right: spec.col };
              return (
                  selection.anchor.row >= area.top &&
                  selection.anchor.row <= area.bottom &&
                  selection.anchor.col >= area.left &&
                  selection.anchor.col <= area.right
              );
          })
        : undefined;
    const [dataTool, setDataTool] = useState<'sort' | 'duplicates' | 'split' | null>(null);
    const headerText = (col: number) => (sheet ? engine.display(sheetId, range.top, col, undefined).text : '');
    const body = (header: boolean) => (header ? { ...range, top: range.top + 1 } : range);
    const [formatPanel, setFormatPanel] = useState<'conditional' | 'alternating' | 'validation' | 'pivot' | 'protection' | null>(null);

    // Data validation: checkboxes, dropdowns, warnings on invalid data, and help text.
    const validator = useMemo(
        () => (sheet ? new Validator(sheet, sheetId, engine) : null),
        [sheet, sheetId, engine, revision], // eslint-disable-line react-hooks/exhaustive-deps
    );
    const validation = useMemo(
        () => (validator && !validator.empty ? (row: number, col: number) => validator.view(row, col) : undefined),
        [validator],
    );
    const [validationStart, setValidationStart] = useState<string | null>(null);
    const [picker, setPicker] = useState<{ row: number; col: number; x: number; y: number } | null>(null);
    const setValidationRules = (rules: ValidationRule[]) => write(() => sheet.set('dv', rules));
    const addValidationRule = (rule: Omit<ValidationRule, 'id' | 'range'>) => {
        const id = `dv${Date.now().toString(36)}`;
        setValidationRules([...validationRulesOf(sheet), { id, range: rangeName(selection), ...rule }]);
        return id;
    };
    const toggleCheckbox = (row: number, col: number) => {
        const located = validator?.ruleAt(row, col);
        if (!canEdit || located?.rule.type !== 'checkbox') return;
        const { checked, unchecked } = checkboxValues(located.rule);
        const view = validator!.view(row, col);
        write(() => setRaw(sheet, { row, col }, view?.kind === 'checkbox' && view.checked ? unchecked : checked));
    };
    const insertDropdown = () => {
        // Start from the distinct values already in the selection.
        const found = new Set<string>();
        for (let row = range.top; row <= Math.min(range.bottom, range.top + 500); row++) {
            for (let col = range.left; col <= range.right; col++) {
                const text = engine.display(sheetId, row, col, undefined).text;
                if (text && found.size < 20) found.add(text);
            }
        }
        const items = found.size ? [...found] : ['Option 1', 'Option 2'];
        setValidationStart(addValidationRule({ type: 'list', values: items, colors: [] }));
        setFormatPanel('validation');
    };
    const activeRule = validator?.ruleAt(selection.anchor.row, selection.anchor.col)?.rule;
    const activeView = validator?.view(selection.anchor.row, selection.anchor.col);
    const [customFormatOpen, setCustomFormatOpen] = useState(false);
    const [painting, setPainting] = useState<CellStyle | null>(null);
    const latestRange = useRef(range);
    latestRange.current = range;

    // The format painter copies the active cell's formatting onto whatever is selected next, then switches off.
    useEffect(() => {
        if (!painting) return;
        const apply = () => {
            const target = latestRange.current;
            write(() => {
                clearFormat(sheet, target);
                applyStyle(sheet, target, painting);
            });
            setPainting(null);
        };
        const cancel = (event: KeyboardEvent) => event.key === 'Escape' && setPainting(null);
        // Wait for the next press in the grid to finish, so a drag selects first.
        const arm = (event: MouseEvent) => {
            if ((event.target as Element).closest('[data-sheet-grid]')) window.addEventListener('mouseup', apply, { once: true });
        };
        window.addEventListener('mousedown', arm);
        window.addEventListener('keydown', cancel);
        return () => {
            window.removeEventListener('mousedown', arm);
            window.removeEventListener('mouseup', apply);
            window.removeEventListener('keydown', cancel);
        };
    }, [painting]); // eslint-disable-line react-hooks/exhaustive-deps

    const activeBanding = sheet
        ? (bandingsOf(sheet).find((band) => {
              const area = parseChartRange(band.range);
              return (
                  area &&
                  selection.anchor.row >= area.top &&
                  selection.anchor.row <= area.bottom &&
                  selection.anchor.col >= area.left &&
                  selection.anchor.col <= area.right
              );
          }) ?? null)
        : null;
    const setRules = (rules: ConditionalRule[]) => write(() => sheet.set('cf', rules));
    const setBandings = (bands: Banding[]) => write(() => sheet.set('bands', bands));

    const [selectedChart, setSelectedChart] = useState<string | null>(null);
    const [editingChart, setEditingChart] = useState<string | null>(null);
    const chartMap = sheet ? chartsOf(sheet) : undefined;
    const charts = chartMap ? [...chartMap.values()] : [];
    const chartBeingEdited = editingChart ? charts.find((chart) => chart.id === editingChart) : undefined;

    const readChart = (chart: ChartSpec) => {
        const chartRange = parseChartRange(chart.range);
        if (!chartRange) return { labels: [], series: [] };
        const read = (row: number, col: number) => ({
            text: engine.display(sheetId, row, col, cellsOf(sheet).get(cellKey(row, col))?.st).text,
            value: engine.value(sheetId, row, col),
        });
        return chartData(chartRange, chart.headers, read, hidden);
    };

    const updateChart = (id: string, patch: Partial<ChartSpec>) =>
        write(() => {
            const current = chartsOf(sheet)?.get(id);
            if (current) chartsOf(sheet).set(id, { ...current, ...patch });
        });

    const deleteChart = (id: string) => {
        write(() => chartsOf(sheet)?.delete(id));
        setSelectedChart(null);
        setEditingChart(null);
        setFocusRequest((value) => value + 1);
    };

    /** Where a column starts and a row's top is, in sheet pixels (for charts and comment cards). */
    const cellLeft = (col: number) =>
        Array.from({ length: col }, (_, c) => colsOf(sheet).get(String(c)) ?? DEFAULT_COL_WIDTH).reduce((sum, width) => sum + width, 0);
    const cellTop = (row: number) => rowTops[row] ?? 0;

    const insertChart = () => {
        const oneCell = range.top === range.bottom && range.left === range.right;
        const data = oneCell ? dataRegion(sheet, range) : range;
        if (data.top === data.bottom && data.left === data.right && !cellsOf(sheet).get(cellKey(data.top, data.left))?.v) {
            setNotice('Select the data to chart first.');
            return;
        }

        const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const draft: ChartSpec = {
            id,
            type: 'column',
            range: chartRangeName(data),
            title: '',
            headers: true,
            ...placeChart(data, cellLeft, cellTop),
        };
        const headers =
            !cellsOf(sheet).get(cellKey(data.top, data.right))?.v || Number.isNaN(Number(cellsOf(sheet).get(cellKey(data.top, data.right))?.v));
        const chart = { ...draft, headers, type: suggestChartType(readChart({ ...draft, headers })) };

        write(() => {
            if (!chartsOf(sheet)) sheet.set('charts', new Y.Map<ChartSpec>());
            chartsOf(sheet).set(id, chart);
        });
        setSelectedChart(id);
        setEditingChart(id);
    };

    // Comments: anyone who can comment adds them; editors' clients record where each thread sits.
    const canComment = canEdit || spreadsheet.role === 'commenter';
    const comments = useComments<CellRef>('sheets', spreadsheet.id, canComment, provider);
    const [commentsOpen, setCommentsOpen] = useState(false);
    const [drafting, setDrafting] = useState<CellRef | null>(null);
    const [activeThread, setActiveThread] = useState<string | null>(null);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [nameVersionOpen, setNameVersionOpen] = useState(false);
    const commentNames = useMemo(
        () => [...comments.mentionable.map((person) => person.name), auth.user.name],
        [comments.mentionable, auth.user.name],
    );

    useEffect(() => {
        // Only once synced, so a stale local record never overwrites where others moved a thread.
        if (!canEdit || (provider && !provider.isSynced)) return;
        doc.transact(() => adoptThreads(doc, comments.threads), 'comments');
    }, [canEdit, provider, syncState, doc, comments.threads]);

    const sheetNames = new Map(sheets.map((tab) => [tab.get('id') as string, tab.get('name') as string]));
    const threads = comments.threads.map((thread) => {
        const cell = locateThread(doc, thread);
        return { ...thread, cell, where: cell ? cellLabel(sheetNames.get(cell.sheet) ?? '', cell) : null };
    });
    const isAt = (cell: CellRef | null, row: number, col: number) => cell !== null && cell.sheet === sheetId && cell.row === row && cell.col === col;
    const commentKeys = new Set(
        threads.filter((thread) => !thread.resolved && thread.cell?.sheet === sheetId).map((thread) => cellKey(thread.cell!.row, thread.cell!.col)),
    );
    const oneCellSelected = range.top === range.bottom && range.left === range.right;
    const threadsHere = threads.filter((thread) => !thread.resolved && isAt(thread.cell, selection.anchor.row, selection.anchor.col));
    const draftingHere = isAt(drafting, selection.anchor.row, selection.anchor.col);
    const showCommentCard = canComment && !editing && oneCellSelected && (threadsHere.length > 0 || draftingHere);

    const insertComment = () => {
        if (!canComment) return;
        setEditing(null);
        select(single(selection.anchor));
        if (!threadsHere.length) setDrafting({ sheet: sheetId, row: selection.anchor.row, col: selection.anchor.col });
    };

    const submitComment = async (draft: Draft) => {
        if (!drafting) return false;
        const saved = await comments.start(draft, drafting);
        if (saved) setDrafting(null);
        return saved;
    };

    const openThread = (thread: { id: string; anchor: CellRef }) => {
        setActiveThread(thread.id);
        const cell = locateThread(doc, thread);
        if (!cell) return;
        setEditing(null);
        setActiveId(cell.sheet);
        select(single({ row: cell.row, col: cell.col }));
    };

    // A link from a comment email (#comment-…) opens that thread.
    const linkedThread = useRef(window.location.hash.match(/^#comment-(.+)$/)?.[1] ?? null);
    useEffect(() => {
        const thread = comments.threads.find((candidate) => candidate.id === linkedThread.current);
        if (!thread) return;
        linkedThread.current = null;
        setCommentsOpen(true);
        openThread(thread);
        // Runs again once the threads have loaded; openThread is a fresh function each render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [comments.threads]);

    const restoreVersion = (content: SpreadsheetJSON) => {
        write(() => {
            sheetsOf(doc).delete(0, sheetsOf(doc).length);
            sheetsOf(doc).push(content.sheets.map((each) => createSheet(each)));
            Object.entries(content.commentCells ?? {}).forEach(([thread, cell]) => commentCellsOf(doc).set(thread, cell));
        });
        setEditing(null);
        setActiveId(content.sheets[0]?.id ?? activeId);
        select(single({ row: 0, col: 0 }));
    };

    // Find and replace (⌘F, ⌘⇧H): matches are highlighted and stepped through, on this sheet or all of them.
    const [find, setFind] = useState<'find' | 'replace' | null>(null);
    const [query, setQuery] = useState('');
    const [replacement, setReplacement] = useState('');
    const [findOptions, setFindOptions] = useState<FindOptions>(DEFAULT_FIND);
    const [matchIndex, setMatchIndex] = useState(0);
    const matches = useMemo(
        () => (find && query ? findAll(doc, engine, sheetId, query, findOptions) : []),
        [find, query, findOptions, doc, engine, sheetId, revision], // eslint-disable-line react-hooks/exhaustive-deps
    );
    const matchCells = useMemo(
        () => new Set(matches.filter((match) => match.sheet === sheetId).map((match) => cellKey(match.row, match.col))),
        [matches, sheetId],
    );
    const goToMatch = (index: number) => {
        if (!matches.length) return;
        const next = ((index % matches.length) + matches.length) % matches.length;
        const match = matches[next];
        setMatchIndex(next);
        setEditing(null);
        setActiveId(match.sheet);
        select(single({ row: match.row, col: match.col }));
    };
    const replaceCurrent = () => {
        const match = matches[Math.min(matchIndex, matches.length - 1)];
        if (!match) return;
        const target = sheets.find((each) => each.get('id') === match.sheet)!;
        const cell = cellsOf(target).get(cellKey(match.row, match.col));
        const next = cell && replaceInCell(cell.v, query, replacement, findOptions);
        if (next !== null && next !== undefined) write(() => cellsOf(target).set(cellKey(match.row, match.col), { ...cell!, v: next }));
        goToMatch(matchIndex + 1);
    };

    const pasteSpecial = async (mode: PasteMode) => {
        // The browser only gives up plain text; our own last copy still has formulas and formatting.
        const text = await navigator.clipboard.readText().catch(() => lastCopy.text);
        write(() => paste(sheet, { row: range.top, col: range.left }, text, text === lastCopy.text ? lastCopy.cells : null, mode));
    };

    // ⌘⌥M adds a comment, ⌘⌥⇧H opens version history.
    const shortcuts = useRef<(event: KeyboardEvent) => void>(() => undefined);
    shortcuts.current = (event: KeyboardEvent) => {
        if ((event.metaKey || event.ctrlKey) && !event.altKey && event.code === 'KeyP' && !event.shiftKey) {
            event.preventDefault();
            setPrintOpen(true);
            return;
        }
        if ((event.metaKey || event.ctrlKey) && !event.altKey && event.code === 'KeyF' && !event.shiftKey) {
            event.preventDefault();
            setFind((current) => current ?? 'find');
            return;
        }
        if ((event.metaKey || event.ctrlKey) && !event.altKey && event.code === 'KeyH' && event.shiftKey) {
            event.preventDefault();
            setFind('replace');
            return;
        }
        if (!(event.metaKey || event.ctrlKey) || !event.altKey) return;
        if (event.code === 'KeyM' && !event.shiftKey && canComment) {
            event.preventDefault();
            insertComment();
        } else if (event.code === 'KeyH' && event.shiftKey && canEdit) {
            event.preventDefault();
            setHistoryOpen(true);
        }
    };
    useEffect(() => {
        const listener = (event: KeyboardEvent) => shortcuts.current(event);
        window.addEventListener('keydown', listener);
        return () => window.removeEventListener('keydown', listener);
    }, []);

    const changeLayout = (axis: 'row' | 'col', where: 'before' | 'after' | 'delete') => {
        const [start, end] = axis === 'row' ? [range.top, range.bottom] : [range.left, range.right];
        const count = end - start + 1;
        let error: string | null = null;
        write(() => (error = changeStructure(doc, sheet, axis, where === 'after' ? end + 1 : start, where === 'delete' ? -count : count)));
        setNotice(error);
        if (where === 'after')
            select(
                axis === 'row'
                    ? { anchor: { ...selection.anchor, row: end + 1 }, focus: { ...selection.focus, row: end + count } }
                    : { anchor: { ...selection.anchor, col: end + 1 }, focus: { ...selection.focus, col: end + count } },
            );
    };

    const commands: SheetCommands = {
        rows: range.bottom - range.top + 1,
        cols: range.right - range.left + 1,
        column: colName(selection.anchor.col),
        rowSpan: range.top === range.bottom ? `${range.top + 1}` : `${range.top + 1}–${range.bottom + 1}`,
        colSpan: range.left === range.right ? colName(range.left) : `${colName(range.left)}–${colName(range.right)}`,
        canSortRange: range.bottom > range.top,
        insertRows: (where) => changeLayout('row', where),
        insertCols: (where) => changeLayout('col', where),
        deleteRows: () => changeLayout('row', 'delete'),
        deleteCols: () => changeLayout('col', 'delete'),
        sortRange: (ascending) => write(() => sortRows(sheet, sheetId, engine, range, selection.anchor.col, ascending)),
        anchorRow: selection.anchor.row + 1,
        anchorCol: selection.anchor.col + 1,
        frozenRows,
        frozenCols,
        freezeRows: (count) => write(() => sheet.set('frozenRows', count)),
        freezeCols: (count) => write(() => sheet.set('frozenCols', count)),
        hasFilter: filter !== null,
        createFilter: () => {
            const region = range.top === range.bottom && range.left === range.right ? dataRegion(sheet, range) : range;
            write(() => sheet.set('filter', { ...region, hidden: {} } satisfies FilterSpec));
        },
        removeFilter: () => write(() => sheet.set('filter', null)),
        filterViews: views.map(({ id, name }) => ({ id, name })),
        activeView: view?.id ?? null,
        createFilterView,
        openFilterView: setActiveView,
        insertChart,
        canComment,
        insertComment,
        openValidation: () => {
            setValidationStart(null);
            setFormatPanel('validation');
        },
        insertCheckbox: () => addValidationRule({ type: 'checkbox' }),
        insertDropdown,
        insertPivot: () => setPivotCreate(true),
        openProtection: () => setFormatPanel('protection'),
        openDataTool: setDataTool,
        trimWhitespace: () => {
            let count = 0;
            write(() => (count = trimWhitespace(sheet, range)));
            setNotice(count ? `Trimmed whitespace in ${count} ${count === 1 ? 'cell' : 'cells'}.` : 'No whitespace to trim.');
        },
        openVersionHistory: () => setHistoryOpen(true),
        nameVersion: () => setNameVersionOpen(true),
        sortSheet: (ascending) => {
            const extent = usedExtent(sheet);
            if (extent.row < 1) return;
            write(() =>
                sortRows(sheet, sheetId, engine, { top: 0, left: 0, bottom: extent.row, right: size.cols - 1 }, selection.anchor.col, ascending),
            );
        },
    };

    const style = (patch: Partial<CellStyle>) => write(() => applyStyle(sheet, range, patch));

    const decimals = (delta: 1 | -1) => {
        const current = activeStyle.dp ?? (activeStyle.fmt && activeStyle.fmt !== 'auto' ? 2 : 0);
        style({ dp: Math.max(0, Math.min(10, current + delta)), fmt: activeStyle.fmt ?? 'number' });
    };

    // Σ on a range puts the total just below it; on one cell it starts the formula.
    const insertFunction = (fn: string) => {
        if (range.top === range.bottom && range.left === range.right) {
            setEditing({ ...selection.anchor, value: `=${fn}(`, origin: 'explicit' });
            return;
        }
        const target = { row: Math.min(range.bottom + 1, 999), col: range.left };
        write(() => setRaw(sheet, target, `=${fn}(${cellName(range.top, range.left)}:${cellName(range.bottom, range.right)})`));
        select(single(target));
    };

    const summary = useMemo(() => {
        if (range.top === range.bottom && range.left === range.right) return null;
        const cells = (range.bottom - range.top + 1) * (range.right - range.left + 1);
        if (cells > 100_000) return null;
        const numbers = engine.numbers(sheetId, range.top, range.left, range.bottom, range.right);
        if (!numbers.length) return null;
        const sum = numbers.reduce((total, value) => total + value, 0);
        return `Sum: ${sum.toLocaleString(undefined, { maximumFractionDigits: 10 })}`;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [range.top, range.left, range.bottom, range.right, sheetId, revision]);

    const rename = () => {
        const trimmed = name.trim();
        if (!trimmed) return setName(spreadsheet.name);
        if (trimmed !== spreadsheet.name)
            router.patch(route('drive.items.update', spreadsheet.id), { name: trimmed }, { preserveScroll: true, preserveState: true });
    };

    // File → Import CSV adds the file as a new sheet.
    const importCsv = async (file: File | undefined) => {
        if (!file) return;
        const text = await file.text();
        const base =
            file.name
                .replace(/\.csv$/i, '')
                .replace(/[[\]*?:/\\']/g, ' ')
                .trim() || 'Imported';
        let id = '';
        write(() => (id = addSheet(doc, fromCsv(text), base)));
        if (id) setActiveId(id);
    };

    const status = statusLabels[saveState === 'conflict' ? 'offline' : saveState];

    if (!sheet) return null;

    return (
        <TooltipProvider delayDuration={500}>
            <Head title={name || 'Untitled spreadsheet'} />
            <div className="bg-shell flex h-svh flex-col">
                <header className="flex shrink-0 items-start gap-2 px-3 pt-2">
                    <Link href={route('sheets.index')} aria-label="Sheets home" className="mt-1 shrink-0">
                        <AppIcon app={appByKey('sheets')} className="size-10 rounded-xl" />
                    </Link>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                            <input
                                aria-label="Rename"
                                value={name}
                                readOnly={!canEdit}
                                onChange={(event) => setName(event.target.value)}
                                onBlur={rename}
                                onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                                size={Math.max(8, name.length + 1)}
                                className="hover:border-foreground/30 focus:border-primary max-w-[60vw] truncate rounded border border-transparent bg-transparent px-1.5 py-0.5 text-lg outline-none"
                            />
                            {/* Stars are your own, on anything you can open. */}
                            <Tool
                                label={spreadsheet.starred ? 'Remove from starred' : 'Star'}
                                onClick={() =>
                                    router.patch(
                                        route('drive.items.update', spreadsheet.id),
                                        { starred: !spreadsheet.starred },
                                        { preserveState: true, preserveScroll: true },
                                    )
                                }
                            >
                                <Star className={cn('size-[18px]', spreadsheet.starred && 'fill-amber-400 text-amber-400')} />
                            </Tool>
                            {canEdit ? (
                                <span
                                    className={cn(
                                        'text-muted-foreground ml-1 flex items-center gap-1.5 text-xs',
                                        saveState === 'offline' && 'text-red-600',
                                    )}
                                    role="status"
                                >
                                    <status.icon className="size-4" />
                                    <span className="hidden sm:inline">
                                        {saveState === 'conflict' ? 'Changed elsewhere. Reload to continue.' : status.label}
                                    </span>
                                </span>
                            ) : (
                                <span className="bg-muted text-muted-foreground ml-1 flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs">
                                    <Eye className="size-3.5" /> View only · owned by {spreadsheet.owner_name}
                                </span>
                            )}
                        </div>
                        <SheetMenubar
                            commands={commands}
                            readOnly={!canEdit}
                            canManage={spreadsheet.role === 'owner'}
                            onNew={() => router.post(route('sheets.store'))}
                            onImportCsv={() => csvInput.current?.click()}
                            exportUrl={route('sheets.export', spreadsheet.id)}
                            onDownloadCsv={() => download(`${name} - ${sheet.get('name')}.csv`, toCsv(sheet, sheetId, engine))}
                            onDownloadTsv={() => download(`${name} - ${sheet.get('name')}.tsv`, toCsv(sheet, sheetId, engine, '\t'))}
                            onPrint={() => setPrintOpen(true)}
                            onTrash={() =>
                                router.delete(route('drive.items.destroy', spreadsheet.id), { onSuccess: () => router.visit(route('sheets.index')) })
                            }
                            onUndo={actions.undo}
                            onRedo={actions.redo}
                            onClear={() => actions.clear(range)}
                            onFindReplace={() => setFind('replace')}
                            onPasteSpecial={(mode) => void pasteSpecial(mode)}
                            onStyle={style}
                            activeStyle={activeStyle}
                            onCustomFormat={() => setCustomFormatOpen(true)}
                            onClearFormat={() => actions.clearFormat(range)}
                            onConditionalFormat={() => setFormatPanel('conditional')}
                            onAlternatingColors={() => setFormatPanel('alternating')}
                        />
                    </div>
                    <div className="flex shrink-0 items-center gap-2 pt-1">
                        <Presence people={people} />
                        {canComment && (
                            <Button
                                variant="ghost"
                                size="icon"
                                className="relative size-10 rounded-full"
                                aria-label="Comments"
                                aria-pressed={commentsOpen}
                                title="Comments"
                                onClick={() => setCommentsOpen((open) => !open)}
                            >
                                <MessageSquareText className="size-5" />
                                {commentKeys.size > 0 && (
                                    <span className="bg-primary text-primary-foreground absolute top-1 right-1 min-w-4 rounded-full px-1 text-[10px] leading-4">
                                        {threads.filter((thread) => !thread.resolved).length}
                                    </span>
                                )}
                            </Button>
                        )}
                        <Button
                            onClick={() => setSharing(true)}
                            className="text-foreground dark:bg-primary/30 h-10 rounded-full bg-[hsl(206,100%,88%)] px-5 shadow-none hover:bg-[hsl(206,100%,84%)]"
                        >
                            <Lock className="size-4" /> Share
                        </Button>
                        <AppLauncher />
                        <AccountMenu />
                    </div>
                </header>

                <div className="shrink-0 px-3 py-2">
                    <SheetToolbar
                        style={activeStyle}
                        disabled={!canEdit}
                        painting={painting !== null}
                        onUndo={actions.undo}
                        onRedo={actions.redo}
                        onPaintFormat={() => setPainting(painting ? null : { ...activeStyle })}
                        onStyle={style}
                        onDecimals={decimals}
                        onCustomFormat={() => setCustomFormatOpen(true)}
                        onBorders={(kind, border) => write(() => applyBorders(sheet, range, kind, border))}
                        onMerge={(kind) => write(() => (kind === 'unmerge' ? unmergeCells(sheet, range) : mergeCells(sheet, range, kind)))}
                        onFunction={(fn) => FUNCTIONS.includes(fn) && insertFunction(fn)}
                    />
                </div>

                {notice && (
                    <div className="mx-3 mb-2 flex items-center gap-3 rounded-lg bg-amber-100 px-4 py-2 text-sm text-amber-900" role="alert">
                        {notice}
                        <button className="ml-auto font-medium underline" onClick={() => setNotice(null)}>
                            Dismiss
                        </button>
                    </div>
                )}
                {view && (
                    // A filter view is on: dark, so it's clear the data looks different for you only.
                    <div
                        className="mx-3 mb-1 flex items-center gap-2 rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-white"
                        role="region"
                        aria-label="Filter view"
                    >
                        <span className="text-zinc-300">Filter view</span>
                        <input
                            key={view.id}
                            defaultValue={view.name}
                            aria-label="Filter view name"
                            readOnly={!canEdit}
                            maxLength={100}
                            className="min-w-0 rounded bg-zinc-700 px-2 py-0.5 outline-none focus:ring-1 focus:ring-white/60"
                            onBlur={(event) => {
                                const name = event.target.value.trim();
                                if (name && name !== view.name)
                                    changeViews((current) => current.map((each) => (each.id === view.id ? { ...each, name } : each)));
                            }}
                            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                        />
                        <span className="text-zinc-400">
                            {rangeName({ anchor: { row: view.top, col: view.left }, focus: { row: view.bottom, col: view.right } })}
                        </span>
                        <span className="ml-auto hidden text-xs text-zinc-400 md:inline">Only you see this view; others see the sheet as it is.</span>
                        {canEdit && (
                            <>
                                <button
                                    type="button"
                                    className="rounded p-1 hover:bg-white/10"
                                    aria-label="Duplicate filter view"
                                    title="Duplicate"
                                    onClick={() => {
                                        const copy = { ...view, id: crypto.randomUUID(), name: `Copy of ${view.name}` };
                                        changeViews((current) => [...current, copy]);
                                        setActiveView(copy.id);
                                    }}
                                >
                                    <Copy className="size-4" />
                                </button>
                                <button
                                    type="button"
                                    className="rounded p-1 hover:bg-white/10"
                                    aria-label="Delete filter view"
                                    title="Delete"
                                    onClick={() => {
                                        changeViews((current) => current.filter((each) => each.id !== view.id));
                                        setActiveView(null);
                                    }}
                                >
                                    <Trash2 className="size-4" />
                                </button>
                            </>
                        )}
                        <button
                            type="button"
                            className="rounded p-1 hover:bg-white/10"
                            aria-label="Close filter view"
                            title="Close"
                            onClick={() => setActiveView(null)}
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                )}
                <div className="bg-background mx-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-xl border border-b-0">
                    <FormulaBar
                        name={rangeName(selection)}
                        raw={activeCell?.v ?? ''}
                        editing={editing}
                        readOnly={!canEdit}
                        onSelect={select}
                        onStartEdit={() => setEditing({ ...selection.anchor, value: activeCell?.v ?? '', origin: 'explicit' })}
                        onEdit={(value) => setEditing((current) => (current ? { ...current, value } : current))}
                        onCommit={() => editing && commit(editing, editing.value, 'down')}
                        onCancel={() => setEditing(null)}
                        onDone={() => setFocusRequest((value) => value + 1)}
                    />
                    <div className="flex min-h-0 flex-1">
                        <div className="relative flex min-w-0 flex-1 flex-col">
                            {find && (
                                <FindReplace
                                    query={query}
                                    replacement={replacement}
                                    options={findOptions}
                                    expanded={find === 'replace'}
                                    matches={matches}
                                    current={matchIndex}
                                    readOnly={!canEdit}
                                    onQuery={(next) => {
                                        setQuery(next);
                                        setMatchIndex(0);
                                    }}
                                    onReplacement={setReplacement}
                                    onOptions={(next) => {
                                        setFindOptions(next);
                                        setMatchIndex(0);
                                    }}
                                    onExpand={() => setFind('replace')}
                                    onStep={(direction) => goToMatch(matchIndex + direction)}
                                    onReplace={replaceCurrent}
                                    onReplaceAll={() => {
                                        let count = 0;
                                        write(() => (count = replaceAll(doc, engine, sheetId, query, replacement, findOptions)));
                                        setNotice(`Replaced ${count} ${count === 1 ? 'cell' : 'cells'}.`);
                                    }}
                                    onClose={() => {
                                        setFind(null);
                                        setFocusRequest((value) => value + 1);
                                    }}
                                />
                            )}
                            <Grid
                                sheet={sheet}
                                sheetId={sheetId}
                                engine={engine}
                                revision={revision}
                                readOnly={!canEdit}
                                selection={selection}
                                onSelect={(next) => {
                                    setSelectedChart(null);
                                    setDrafting(null);
                                    setActiveThread(null);
                                    select(next);
                                }}
                                editing={editing}
                                onEdit={(next) => setEditing(canEdit ? next : null)}
                                others={others}
                                actions={actions}
                                onContextMenu={(kind, _at, x, y) => setMenu({ kind, x, y })}
                                frozenRows={frozenRows}
                                frozenCols={frozenCols}
                                hiddenRows={hidden}
                                filter={gridFilter}
                                onFilterMenu={(col, x, y) => setFilterMenu({ col, x, y })}
                                focusRequest={focusRequest}
                                commentCells={commentKeys}
                                highlightCells={find ? matchCells : undefined}
                                rowHeights={rowHeights}
                                rowCount={size.rows}
                                colCount={size.cols}
                                onAddRows={(count) => write(() => sheet.set('rowCount', Math.min(ROWS, size.rows + count)))}
                                decorate={decorate}
                                validation={validation}
                                merges={merges}
                                onToggleCheckbox={toggleCheckbox}
                                onDropdown={(row, col, x, y) => setPicker({ row, col, x, y })}
                                overlay={
                                    <>
                                        {!showCommentCard && !editing && oneCellSelected && (activeRule?.help || activeView?.invalid) && (
                                            <div
                                                role="note"
                                                className="bg-popover pointer-events-none absolute z-30 max-w-64 space-y-1 rounded-md border px-3 py-2 text-xs shadow-md"
                                                style={{ left: cellLeft(selection.anchor.col), top: cellTop(selection.anchor.row + 1) + 4 }}
                                            >
                                                {activeView?.invalid && activeRule && (
                                                    <p className="font-medium text-red-600">Invalid: {describeRule(activeRule)}</p>
                                                )}
                                                {activeRule?.help && <p>{activeRule.help}</p>}
                                            </div>
                                        )}
                                        {pivotHere && canEdit && formatPanel !== 'pivot' && (
                                            <button
                                                type="button"
                                                onMouseDown={(event) => event.stopPropagation()}
                                                onClick={() => {
                                                    setPivotEditing(pivotHere.id);
                                                    setFormatPanel('pivot');
                                                }}
                                                className="bg-primary text-primary-foreground absolute z-30 rounded-full px-3 py-1 text-xs font-medium shadow"
                                                style={{ left: cellLeft(pivotHere.col), top: Math.max(0, cellTop(pivotHere.row) - 26) }}
                                            >
                                                Edit pivot table
                                            </button>
                                        )}
                                        {showCommentCard && (
                                            <CellCommentCard
                                                key={cellKey(selection.anchor.row, selection.anchor.col)}
                                                threads={threadsHere}
                                                drafting={draftingHere && threadsHere.length === 0}
                                                me={{ id: auth.user.id, name: auth.user.name }}
                                                label={cellLabel(sheetNames.get(sheetId) ?? '', { sheet: sheetId, ...selection.anchor })}
                                                style={{ left: cellLeft(selection.anchor.col + 1) + 8, top: cellTop(selection.anchor.row) }}
                                                people={comments.mentionable}
                                                names={commentNames}
                                                canDeleteAny={comments.canDeleteAny}
                                                actions={comments}
                                                onSubmitDraft={submitComment}
                                                onClose={() => {
                                                    setDrafting(null);
                                                    setFocusRequest((value) => value + 1);
                                                }}
                                            />
                                        )}
                                        <ChartLayer
                                            charts={charts}
                                            dataFor={readChart}
                                            selected={selectedChart}
                                            readOnly={!canEdit}
                                            onSelect={setSelectedChart}
                                            onChange={updateChart}
                                            onEdit={setEditingChart}
                                            onDelete={deleteChart}
                                        />
                                    </>
                                }
                            />
                        </div>
                        {chartBeingEdited && canEdit && (
                            <ChartEditor
                                key={chartBeingEdited.id}
                                chart={chartBeingEdited}
                                series={(() => {
                                    const data = readChart(chartBeingEdited);
                                    return chartBeingEdited.type === 'pie' ? data.labels : data.series.map((each) => each.name);
                                })()}
                                onChange={(patch) => updateChart(chartBeingEdited.id, patch)}
                                onDelete={() => deleteChart(chartBeingEdited.id)}
                                onClose={() => setEditingChart(null)}
                            />
                        )}
                        {formatPanel === 'conditional' && canEdit && (
                            <ConditionalFormatPanel
                                key={sheetId}
                                rules={conditionalRulesOf(sheet)}
                                selection={rangeName(selection)}
                                onChange={setRules}
                                onClose={() => setFormatPanel(null)}
                            />
                        )}
                        {formatPanel === 'protection' && canEdit && (
                            <ProtectionPanel
                                key={sheetId}
                                protections={protectionsOf(sheet)}
                                sheetName={sheet.get('name') as string}
                                selection={rangeName(selection)}
                                me={auth.user.id}
                                people={comments.mentionable}
                                onChange={(next) => write(() => sheet.set('protected', next))}
                                onClose={() => setFormatPanel(null)}
                            />
                        )}
                        {formatPanel === 'pivot' && canEdit && editingPivot && (
                            <PivotEditor
                                key={editingPivot.id}
                                spec={editingPivot}
                                headers={readSource(doc, engine, editingPivot, sheetId)?.headers ?? []}
                                onChange={(next) =>
                                    write(() =>
                                        sheet.set(
                                            'pivots',
                                            pivotsOf(sheet).map((each) => (each.id === next.id ? next : each)),
                                        ),
                                    )
                                }
                                onRemove={() => {
                                    write(() => {
                                        sheet.set(
                                            'pivots',
                                            pivotsOf(sheet).filter((each) => each.id !== editingPivot.id),
                                        );
                                        for (const [key, cell] of [...cellsOf(sheet).entries()])
                                            if (cell.pv === editingPivot.id) cellsOf(sheet).delete(key);
                                    });
                                    setFormatPanel(null);
                                }}
                                onClose={() => setFormatPanel(null)}
                            />
                        )}
                        {formatPanel === 'validation' && canEdit && (
                            <ValidationPanel
                                key={`${sheetId}-${validationStart ?? ''}`}
                                rules={validationRulesOf(sheet)}
                                initial={validationStart}
                                selection={rangeName(selection)}
                                onChange={setValidationRules}
                                onClose={() => setFormatPanel(null)}
                            />
                        )}
                        {formatPanel === 'alternating' && canEdit && (
                            <AlternatingColorsPanel
                                key={`${sheetId}-${activeBanding?.id ?? 'new'}`}
                                banding={activeBanding}
                                selection={oneCellSelected ? chartRangeName(dataRegion(sheet, range)) : rangeName(selection)}
                                onChange={(band) => setBandings([...bandingsOf(sheet).filter((each) => each.id !== band.id), band])}
                                onRemove={(id) => {
                                    setBandings(bandingsOf(sheet).filter((each) => each.id !== id));
                                    setFormatPanel(null);
                                }}
                                onClose={() => setFormatPanel(null)}
                            />
                        )}
                        {commentsOpen && canComment && (
                            <CommentsPanel
                                threads={threads}
                                active={activeThread}
                                error={comments.error}
                                people={comments.mentionable}
                                names={commentNames}
                                canDeleteAny={comments.canDeleteAny}
                                actions={comments}
                                onOpen={openThread}
                                onClose={() => setCommentsOpen(false)}
                            />
                        )}
                    </div>
                    <SheetTabs
                        tabs={sheets.map((tab) => ({
                            id: tab.get('id') as string,
                            name: tab.get('name') as string,
                            color: (tab.get('color') as string | null | undefined) ?? null,
                            hidden: (tab.get('hidden') as boolean | undefined) ?? false,
                        }))}
                        active={sheetId}
                        readOnly={!canEdit}
                        summary={summary}
                        onSelect={(id) => {
                            setEditing(null);
                            setSelectedChart(null);
                            setEditingChart(null);
                            setActiveId(id);
                            select(single({ row: 0, col: 0 }));
                        }}
                        onAdd={() => {
                            let id = '';
                            write(() => (id = addSheet(doc)));
                            if (id) setActiveId(id);
                        }}
                        onRename={(id, next) => {
                            const target = sheets.find((tab) => tab.get('id') === id)!;
                            const error = sheetNameError(doc, next, id);
                            if (!error) write(() => renameSheet(doc, target, next.trim()));
                            return error;
                        }}
                        onDuplicate={(id) => {
                            let copy = '';
                            write(() => (copy = duplicateSheet(doc, sheets.find((tab) => tab.get('id') === id)!)));
                            if (copy) setActiveId(copy);
                        }}
                        onDelete={(id) => write(() => deleteSheet(doc, sheets.find((tab) => tab.get('id') === id)!))}
                        onLook={(id, look) => {
                            write(() => setSheetLook(sheets.find((tab) => tab.get('id') === id)!, look));
                            // Hiding the sheet you're on moves you to the first one still showing.
                            if (look.hidden && id === sheetId) {
                                const next = sheets.find((tab) => tab.get('id') !== id && !tab.get('hidden'));
                                if (next) setActiveId(next.get('id') as string);
                            }
                        }}
                        onMove={(id, to) => write(() => moveSheet(doc, sheets.find((tab) => tab.get('id') === id)!, to))}
                    />
                </div>
            </div>

            <input
                ref={csvInput}
                type="file"
                accept=".csv,text/csv"
                hidden
                onChange={(event) => {
                    importCsv(event.target.files?.[0]);
                    event.target.value = '';
                }}
            />
            <ShareDialog item={sharing ? { id: spreadsheet.id, name } : null} onClose={() => setSharing(false)} />
            {filterMenu && filter && (
                <FilterMenu
                    key={`${filterMenu.col}-${filterMenu.x}`}
                    menu={filterMenu}
                    columnName={colName(filterMenu.col)}
                    values={columnValues(sheet, sheetId, engine, filterMenu.col, filter)}
                    hidden={filter.hidden[String(filterMenu.col)] ?? []}
                    condition={filter.conditions?.[String(filterMenu.col)] ?? null}
                    readOnly={!canEdit}
                    onClose={() => setFilterMenu(null)}
                    onSort={
                        view
                            ? undefined
                            : (ascending) => {
                                  write(() => sortRows(sheet, sheetId, engine, { ...filter, top: filter.top + 1 }, filterMenu.col, ascending));
                                  setFilterMenu(null);
                              }
                    }
                    onApply={(values, condition) => {
                        const conditions = { ...filter.conditions };
                        if (condition) conditions[String(filterMenu.col)] = condition;
                        else delete conditions[String(filterMenu.col)];
                        setFilter({ ...filter, hidden: { ...filter.hidden, [filterMenu.col]: values }, conditions });
                        setFilterMenu(null);
                    }}
                />
            )}
            {historyOpen && (
                <VersionHistory<SpreadsheetJSON>
                    app="sheets"
                    documentId={spreadsheet.id}
                    noun="spreadsheet"
                    currentContent={() => toJSON(doc)}
                    applyContent={restoreVersion}
                    renderPreview={(content, previous) => <SheetVersionPreview content={content} previous={previous} />}
                    layout="fill"
                    onClose={() => setHistoryOpen(false)}
                    onRestored={(label) => {
                        setHistoryOpen(false);
                        setNotice(`Restored the version from ${label}.`);
                    }}
                />
            )}
            {picker && validator && (
                <DropdownPicker
                    x={picker.x}
                    y={picker.y}
                    items={(() => {
                        const rule = validator.ruleAt(picker.row, picker.col)?.rule;
                        return rule ? validator.itemsOf(rule) : [];
                    })()}
                    colors={validator.ruleAt(picker.row, picker.col)?.rule.colors ?? []}
                    current={cellsOf(sheet).get(cellKey(picker.row, picker.col))?.v ?? ''}
                    onPick={(value) => {
                        write(() => setRaw(sheet, { row: picker.row, col: picker.col }, value));
                        setPicker(null);
                        setFocusRequest((count) => count + 1);
                    }}
                    onClose={() => setPicker(null)}
                />
            )}
            {printOpen && <PrintDialog open onPrint={print} onClose={() => setPrintOpen(false)} />}
            {pivotCreate && sheet && (
                <CreatePivotDialog
                    open
                    initialSource={`${quoteSheet(sheet.get('name') as string)}!${chartRangeName(dataRegion(sheet, range))}`}
                    onCreate={createPivot}
                    onClose={() => setPivotCreate(false)}
                />
            )}
            {dataTool === 'sort' && (
                <SortRangeDialog
                    open
                    range={range}
                    headerText={headerText}
                    onSort={(keys, header) => {
                        write(() => sortRange(sheet, sheetId, engine, body(header), keys));
                        setDataTool(null);
                    }}
                    onClose={() => setDataTool(null)}
                />
            )}
            {dataTool === 'duplicates' && (
                <RemoveDuplicatesDialog
                    open
                    range={range}
                    headerText={headerText}
                    onRemove={(columns, header) => {
                        let count = 0;
                        write(() => (count = removeDuplicates(sheet, sheetId, engine, body(header), columns)));
                        setNotice(count ? `Removed ${count} duplicate ${count === 1 ? 'row' : 'rows'}.` : 'No duplicate rows found.');
                        setDataTool(null);
                    }}
                    onClose={() => setDataTool(null)}
                />
            )}
            {dataTool === 'split' && (
                <SplitTextDialog
                    open
                    onSplit={(separator) => {
                        let count = 0;
                        write(() => (count = splitText(sheet, range, separator)));
                        setNotice(count ? `Split ${count} ${count === 1 ? 'cell' : 'cells'}.` : 'Nothing to split.');
                        setDataTool(null);
                    }}
                    onClose={() => setDataTool(null)}
                />
            )}
            {customFormatOpen && (
                <CustomFormatDialog
                    open
                    initial={activeStyle.pat ?? ''}
                    sample={(() => {
                        const value = sheet ? engine.value(sheetId, selection.anchor.row, selection.anchor.col) : null;
                        return typeof value === 'number' || typeof value === 'string' ? value : null;
                    })()}
                    onApply={(pat) => {
                        style({ fmt: 'custom', pat });
                        setCustomFormatOpen(false);
                    }}
                    onClose={() => setCustomFormatOpen(false)}
                />
            )}
            <NameVersionDialog
                app="sheets"
                open={nameVersionOpen}
                documentId={spreadsheet.id}
                currentContent={() => toJSON(doc)}
                onClose={() => setNameVersionOpen(false)}
            />
            <SheetContextMenu
                menu={menu}
                readOnly={!canEdit}
                commands={commands}
                onClose={() => setMenu(null)}
                onCopy={(cut) => {
                    void navigator.clipboard.writeText(copyRange(sheet, sheetId, engine, range).text);
                    if (cut) actions.clear(range);
                }}
                onClear={() => actions.clear(range)}
            />
        </TooltipProvider>
    );
}
