import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CHART_TYPES, parseChartRange } from '@/lib/sheets/charts';
import { type ChartSpec, type ChartType } from '@/lib/sheets/model';
import { cn } from '@/lib/utils';
import {
    ChartArea,
    ChartBar,
    ChartColumn,
    ChartColumnStacked,
    ChartLine,
    ChartNoAxesCombined,
    ChartPie,
    ChartScatter,
    Trash2,
    X,
} from 'lucide-react';
import { useState } from 'react';

/** The light-mode series colours, as starting points for the colour pickers. */
const DEFAULT_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];

const ICONS: Record<ChartType, typeof ChartColumn> = {
    column: ChartColumn,
    bar: ChartBar,
    line: ChartLine,
    area: ChartArea,
    combo: ChartNoAxesCombined,
    histogram: ChartColumnStacked,
    pie: ChartPie,
    scatter: ChartScatter,
};

interface Props {
    chart: ChartSpec;
    /** Series names, for picking their colours. */
    series: string[];
    onChange: (patch: Partial<ChartSpec>) => void;
    onDelete: () => void;
    onClose: () => void;
}

/** The side panel for one chart: type, data range, title and headers. */
export function ChartEditor({ chart, series, onChange, onDelete, onClose }: Props) {
    const [range, setRange] = useState(chart.range);
    const [title, setTitle] = useState(chart.title);
    const rangeError = parseChartRange(range) ? null : 'Enter a range like A1:C10.';

    const commitRange = () => {
        const parsed = parseChartRange(range);
        if (parsed) onChange({ range: range.trim().toUpperCase() });
    };

    return (
        <aside className="bg-background flex w-72 shrink-0 flex-col border-l" aria-label="Chart editor">
            <div className="flex items-center gap-2 border-b px-4 py-3">
                <h2 className="flex-1 text-sm font-semibold">Chart editor</h2>
                <Button variant="ghost" size="icon" className="size-7" onClick={onClose} aria-label="Close chart editor">
                    <X />
                </Button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto p-4">
                <fieldset className="space-y-2">
                    <legend className="mb-2 text-sm font-medium">Chart type</legend>
                    <div className="grid grid-cols-3 gap-2">
                        {CHART_TYPES.map(({ type, label }) => {
                            const Icon = ICONS[type];
                            return (
                                <button
                                    key={type}
                                    type="button"
                                    aria-pressed={chart.type === type}
                                    onClick={() => onChange({ type })}
                                    className={cn(
                                        'hover:bg-muted flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-xs',
                                        chart.type === type && 'border-primary bg-primary/5 text-primary',
                                    )}
                                >
                                    <Icon className="size-5" />
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                </fieldset>

                <div className="space-y-2">
                    <Label htmlFor="chart-range">Data range</Label>
                    <Input
                        id="chart-range"
                        value={range}
                        onChange={(event) => setRange(event.target.value)}
                        onBlur={commitRange}
                        onKeyDown={(event) => event.key === 'Enter' && commitRange()}
                        aria-invalid={rangeError !== null}
                    />
                    {rangeError && <p className="text-xs text-red-600">{rangeError}</p>}
                </div>

                <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={chart.headers} onCheckedChange={(checked) => onChange({ headers: checked === true })} />
                    Use the first row as headers
                </label>

                <div className="space-y-2">
                    <Label htmlFor="chart-title">Title</Label>
                    <Input
                        id="chart-title"
                        value={title}
                        placeholder="Chart title"
                        onChange={(event) => setTitle(event.target.value)}
                        onBlur={() => title !== chart.title && onChange({ title: title.slice(0, 200) })}
                        onKeyDown={(event) => event.key === 'Enter' && onChange({ title: title.slice(0, 200) })}
                    />
                </div>

                {!['pie', 'histogram'].includes(chart.type) && (
                    <div className="grid grid-cols-2 gap-2">
                        {(['xTitle', 'yTitle'] as const).map((key) => (
                            <div key={key} className="space-y-1">
                                <Label htmlFor={`chart-${key}`} className="text-xs">
                                    {key === 'xTitle' ? 'Horizontal axis title' : 'Vertical axis title'}
                                </Label>
                                <Input
                                    id={`chart-${key}`}
                                    defaultValue={chart[key] ?? ''}
                                    onBlur={(event) => onChange({ [key]: event.target.value.slice(0, 100) || undefined })}
                                    className="h-8"
                                />
                            </div>
                        ))}
                    </div>
                )}

                {['column', 'bar', 'area'].includes(chart.type) && (
                    <div className="space-y-2">
                        <Label htmlFor="chart-stacking">Stacking</Label>
                        <select
                            id="chart-stacking"
                            value={chart.stacked ?? 'none'}
                            onChange={(event) => onChange({ stacked: event.target.value as ChartSpec['stacked'] })}
                            className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                        >
                            <option value="none">None</option>
                            <option value="normal">Standard</option>
                            <option value="percent">100%</option>
                        </select>
                    </div>
                )}

                <div className="space-y-2">
                    <Label htmlFor="chart-legend">Legend</Label>
                    <select
                        id="chart-legend"
                        value={chart.legend ?? 'auto'}
                        onChange={(event) => onChange({ legend: event.target.value as ChartSpec['legend'] })}
                        className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                    >
                        <option value="auto">Auto</option>
                        <option value="bottom">Bottom</option>
                        <option value="top">Top</option>
                        <option value="right">Right</option>
                        <option value="none">None</option>
                    </select>
                </div>

                {!['pie', 'histogram'].includes(chart.type) && (
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={!!chart.trendline} onCheckedChange={(on) => onChange({ trendline: on === true || undefined })} />
                        Trendline
                    </label>
                )}

                {chart.type !== 'histogram' && series.length > 0 && (
                    <div className="space-y-2">
                        <p className="text-sm font-medium">{chart.type === 'pie' ? 'Slice colours' : 'Series colours'}</p>
                        {series.map((name, index) => (
                            <label key={`${name}-${index}`} className="flex items-center justify-between gap-2 text-sm">
                                <span className="min-w-0 truncate">{name}</span>
                                <span className="flex items-center gap-1">
                                    {chart.colors?.[index] && (
                                        <button
                                            type="button"
                                            className="text-muted-foreground text-xs hover:underline"
                                            onClick={() => {
                                                const colors = [...(chart.colors ?? [])];
                                                colors[index] = null;
                                                onChange({ colors });
                                            }}
                                        >
                                            Reset
                                        </button>
                                    )}
                                    <input
                                        type="color"
                                        aria-label={`Colour of ${name}`}
                                        value={chart.colors?.[index] ?? DEFAULT_COLORS[index % DEFAULT_COLORS.length]}
                                        onChange={(event) => {
                                            const colors = [...(chart.colors ?? [])];
                                            colors[index] = event.target.value;
                                            onChange({ colors });
                                        }}
                                        className="h-7 w-10 cursor-pointer rounded border"
                                    />
                                </span>
                            </label>
                        ))}
                    </div>
                )}
            </div>
            <div className="border-t p-4">
                <Button variant="outline" className="w-full text-red-600" onClick={onDelete}>
                    <Trash2 /> Delete chart
                </Button>
            </div>
        </aside>
    );
}
