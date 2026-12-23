import { ChartLayer } from '@/components/sheets/chart-layer';
import { Grid, type GridActions } from '@/components/sheets/grid';
import { chartData, parseChartRange } from '@/lib/sheets/charts';
import { createDecorator } from '@/lib/sheets/conditional';
import { FormulaEngine } from '@/lib/sheets/engine';
import { computeRowHeights } from '@/lib/sheets/layout';
import { cellKey, cellsOf, chartsOf, type ChartSpec, fromJSON, sheetsOf, sizeOf, type SpreadsheetJSON } from '@/lib/sheets/model';
import { mergesOf } from '@/lib/sheets/operations';
import { type Selection, single } from '@/lib/sheets/selection';
import { changedCells } from '@/lib/sheets/versions';
import { cn } from '@/lib/utils';
import { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';

const nothing = () => undefined;
const READ_ONLY_ACTIONS: GridActions = {
    commit: nothing,
    clear: nothing,
    toggleStyle: nothing,
    undo: nothing,
    redo: nothing,
    copy: () => ({ text: '', cells: '' }),
    paste: nothing,
    resizeColumn: nothing,
    resizeRow: nothing,
    clearFormat: nothing,
    fill: nothing,
    autoFill: nothing,
};
const NO_ROWS = new Set<number>();

/** One version of a spreadsheet, read-only, with the cells changed since the version before tinted. */
export function SheetVersionPreview({ content, previous }: { content: SpreadsheetJSON; previous: SpreadsheetJSON | null }) {
    const doc = useMemo(() => {
        const snapshot = new Y.Doc();
        fromJSON(snapshot, content);
        return snapshot;
    }, [content]);
    const [engine, setEngine] = useState<FormulaEngine | null>(null);
    const [activeId, setActiveId] = useState(content.sheets[0]?.id ?? '');
    const [selection, setSelection] = useState<Selection>(single({ row: 0, col: 0 }));

    useEffect(() => {
        const next = new FormulaEngine(doc);
        setEngine(next);
        return () => next.destroy();
    }, [doc]);

    const sheets = sheetsOf(doc).toArray();
    const sheet = sheets.find((candidate) => candidate.get('id') === activeId) ?? sheets[0];
    const sheetId = (sheet?.get('id') as string | undefined) ?? '';
    const changed = useMemo(() => changedCells(content, previous, sheetId), [content, previous, sheetId]);

    if (!sheet || !engine) return null;

    const readChart = (chart: ChartSpec) => {
        const range = parseChartRange(chart.range);
        if (!range) return { labels: [], series: [] };
        return chartData(range, chart.headers, (row, col) => ({
            text: engine.display(sheetId, row, col, cellsOf(sheet).get(cellKey(row, col))?.st).text,
            value: engine.value(sheetId, row, col),
        }));
    };

    return (
        <div className="bg-background m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
            <Grid
                key={sheetId}
                sheet={sheet}
                sheetId={sheetId}
                engine={engine}
                revision={0}
                readOnly
                selection={selection}
                onSelect={setSelection}
                editing={null}
                onEdit={nothing}
                others={[]}
                actions={READ_ONLY_ACTIONS}
                onContextMenu={nothing}
                frozenRows={(sheet.get('frozenRows') as number | undefined) ?? 0}
                frozenCols={(sheet.get('frozenCols') as number | undefined) ?? 0}
                hiddenRows={NO_ROWS}
                filter={null}
                onFilterMenu={nothing}
                highlightCells={changed}
                merges={mergesOf(sheet)}
                rowCount={sizeOf(sheet).rows}
                colCount={sizeOf(sheet).cols}
                rowHeights={computeRowHeights(sheet, sheetId, engine)}
                decorate={createDecorator(sheet, sheetId, engine)}
                overlay={
                    <ChartLayer
                        charts={[...(chartsOf(sheet)?.values() ?? [])]}
                        dataFor={readChart}
                        selected={null}
                        readOnly
                        onSelect={nothing}
                        onChange={nothing}
                        onEdit={nothing}
                        onDelete={nothing}
                    />
                }
            />
            <nav className="bg-muted/40 flex shrink-0 gap-1 overflow-x-auto border-t px-2 py-1" aria-label="Sheets in this version">
                {sheets.map((tab) => (
                    <button
                        key={tab.get('id') as string}
                        onClick={() => setActiveId(tab.get('id') as string)}
                        aria-current={tab.get('id') === sheetId}
                        className={cn(
                            'rounded px-3 py-1 text-sm',
                            tab.get('id') === sheetId ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-muted text-muted-foreground',
                        )}
                    >
                        {tab.get('name') as string}
                    </button>
                ))}
            </nav>
        </div>
    );
}
