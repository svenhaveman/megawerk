import { ChartView } from '@/components/sheets/chart-view';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { type ChartData } from '@/lib/sheets/charts';
import { type ChartSpec } from '@/lib/sheets/model';
import { cn } from '@/lib/utils';
import { MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useState } from 'react';

const MIN_WIDTH = 240;
const MIN_HEIGHT = 160;

interface Props {
    charts: ChartSpec[];
    dataFor: (chart: ChartSpec) => ChartData;
    selected: string | null;
    readOnly: boolean;
    onSelect: (id: string | null) => void;
    onChange: (id: string, patch: Partial<ChartSpec>) => void;
    onEdit: (id: string) => void;
    onDelete: (id: string) => void;
}

/** Charts float over the cells: click to select, drag to move, pull the corner to resize. */
export function ChartLayer({ charts, dataFor, selected, readOnly, onSelect, onChange, onEdit, onDelete }: Props) {
    return (
        <>
            {charts.map((chart) => (
                <ChartFrame
                    key={chart.id}
                    chart={chart}
                    data={dataFor(chart)}
                    selected={selected === chart.id}
                    readOnly={readOnly}
                    onSelect={() => onSelect(chart.id)}
                    onChange={(patch) => onChange(chart.id, patch)}
                    onEdit={() => onEdit(chart.id)}
                    onDelete={() => onDelete(chart.id)}
                />
            ))}
        </>
    );
}

interface FrameProps {
    chart: ChartSpec;
    data: ChartData;
    selected: boolean;
    readOnly: boolean;
    onSelect: () => void;
    onChange: (patch: Partial<ChartSpec>) => void;
    onEdit: () => void;
    onDelete: () => void;
}

function ChartFrame({ chart, data, selected, readOnly, onSelect, onChange, onEdit, onDelete }: FrameProps) {
    // While dragging, the frame follows the pointer locally; the shared document is written once, on release.
    const [draft, setDraft] = useState<Pick<ChartSpec, 'x' | 'y' | 'w' | 'h'> | null>(null);
    const box = draft ?? chart;
    const title = chart.title || (data.series.length === 1 ? data.series[0].name : '');

    const track = (event: ReactPointerEvent, mode: 'move' | 'resize') => {
        if (event.button !== 0) return;
        event.stopPropagation();
        onSelect();
        if (readOnly) return;

        const start = { x: event.clientX, y: event.clientY };
        const origin = { x: chart.x, y: chart.y, w: chart.w, h: chart.h };
        let latest = origin;
        const move = (moved: PointerEvent) => {
            const dx = moved.clientX - start.x;
            const dy = moved.clientY - start.y;
            latest =
                mode === 'move'
                    ? { ...origin, x: Math.max(0, Math.round(origin.x + dx)), y: Math.max(0, Math.round(origin.y + dy)) }
                    : { ...origin, w: Math.max(MIN_WIDTH, Math.round(origin.w + dx)), h: Math.max(MIN_HEIGHT, Math.round(origin.h + dy)) };
            setDraft(latest);
        };
        const stop = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', stop);
            setDraft(null);
            if (latest !== origin) onChange(latest);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', stop);
    };

    return (
        <div
            role="figure"
            aria-label={title || 'Chart'}
            tabIndex={0}
            className={cn(
                'bg-background absolute z-10 flex flex-col rounded-lg border shadow-sm outline-none select-none',
                selected && 'ring-primary ring-2',
                !readOnly && 'cursor-move',
            )}
            style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
            onPointerDown={(event) => track(event, 'move')}
            onMouseDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => {
                event.stopPropagation();
                if (!readOnly) onEdit();
            }}
            onKeyDown={(event) => {
                event.stopPropagation();
                if (!readOnly && (event.key === 'Delete' || event.key === 'Backspace')) onDelete();
                if (event.key === 'Escape') (event.currentTarget as HTMLElement).blur();
            }}
        >
            <div className="flex min-h-9 items-center gap-2 px-3 pt-2">
                <p className="min-w-0 flex-1 truncate text-sm font-medium">{title}</p>
                {selected && !readOnly && (
                    <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                aria-label="Chart actions"
                                onPointerDown={(event) => event.stopPropagation()}
                            >
                                <MoreVertical />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={onEdit}>
                                <Pencil /> Edit chart
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={onDelete}>
                                <Trash2 /> Delete chart
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
            <div className="min-h-0 flex-1 px-2 pb-2">
                <ChartView type={chart.type} data={data} options={chart} />
            </div>
            {selected && !readOnly && (
                <div
                    aria-hidden
                    className="bg-background border-primary absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border-2"
                    onPointerDown={(event) => track(event, 'resize')}
                />
            )}
        </div>
    );
}
