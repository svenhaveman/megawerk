import { type ChartData, histogram, trend } from '@/lib/sheets/charts';
import { type ChartSpec } from '@/lib/sheets/model';
import {
    Area,
    Bar,
    CartesianGrid,
    Cell,
    ComposedChart,
    Legend,
    Line,
    Pie,
    PieChart,
    ResponsiveContainer,
    Scatter,
    ScatterChart,
    Tooltip,
    XAxis,
    YAxis,
    ZAxis,
} from 'recharts';

type Options = Pick<ChartSpec, 'type' | 'stacked' | 'xTitle' | 'yTitle' | 'colors' | 'trendline' | 'legend'>;

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 });
const formatValue = (value: unknown) => (typeof value === 'number' ? full.format(value) : String(value ?? ''));

const axisTick = { fill: 'var(--muted-foreground)', fontSize: 11 };
const axisLabel = (value: string | undefined, position: 'insideBottom' | 'insideLeft') =>
    value
        ? {
              value,
              position,
              angle: position === 'insideLeft' ? -90 : 0,
              offset: position === 'insideLeft' ? 10 : -2,
              fill: 'var(--muted-foreground)',
              fontSize: 11,
          }
        : undefined;
const tooltipProps = {
    contentStyle: {
        background: 'var(--popover)',
        border: '1px solid var(--border)',
        borderRadius: 8,
        fontSize: 12,
        color: 'var(--popover-foreground)',
    },
    labelStyle: { color: 'var(--popover-foreground)', fontWeight: 500 },
    itemStyle: { color: 'var(--popover-foreground)', padding: 0 },
    formatter: formatValue,
    cursor: { fill: 'var(--muted)', opacity: 0.5, stroke: 'var(--border)' },
    isAnimationActive: false,
};

function legendFor(position: Options['legend'], count: number) {
    if (position === 'none' || ((position ?? 'auto') === 'auto' && count < 2)) return null;
    const place = position === 'top' ? 'top' : position === 'right' ? 'right' : 'bottom';
    // Legend text stays in the text colour; the swatch beside it carries the series colour.
    return (
        <Legend
            iconType="circle"
            iconSize={8}
            verticalAlign={place === 'right' ? 'middle' : place}
            align={place === 'right' ? 'right' : 'center'}
            layout={place === 'right' ? 'vertical' : 'horizontal'}
            wrapperStyle={{ fontSize: 12 }}
            formatter={(value) => <span className="text-foreground/80">{value}</span>}
        />
    );
}

export function ChartView({ type, data, options = {} }: { type: ChartSpec['type']; data: ChartData; options?: Partial<Options> }) {
    if (data.series.length === 0) {
        return (
            <p className="text-muted-foreground flex h-full items-center justify-center p-4 text-center text-sm">
                Choose a range with numbers to chart.
            </p>
        );
    }

    // Categorical colours in fixed order, so a series keeps its colour; a colour picked in the editor wins.
    const color = (index: number) => options.colors?.[index] ?? `var(--viz-${(index % 8) + 1})`;
    const margin = { top: 8, right: 12, bottom: options.xTitle ? 14 : 0, left: options.yTitle ? 8 : 0 };
    const legend = legendFor(options.legend, type === 'pie' ? 2 : data.series.length);
    const valueFormat = (value: number) => (options.stacked === 'percent' ? percent.format(value) : compact.format(value));

    if (type === 'pie') {
        const slices = data.labels
            .map((label, index) => ({ label, value: data.series[0].values[index] }))
            .filter((slice): slice is { label: string; value: number } => (slice.value ?? 0) > 0);
        return (
            <ResponsiveContainer width="100%" height="100%">
                <PieChart margin={margin}>
                    <Tooltip {...tooltipProps} />
                    {legend}
                    <Pie
                        data={slices}
                        dataKey="value"
                        nameKey="label"
                        name={data.series[0].name}
                        outerRadius="80%"
                        stroke="var(--background)"
                        strokeWidth={2}
                        isAnimationActive={false}
                    >
                        {slices.map((slice, index) => (
                            <Cell key={slice.label + index} fill={color(index)} />
                        ))}
                    </Pie>
                </PieChart>
            </ResponsiveContainer>
        );
    }

    if (type === 'scatter') {
        const many = data.series.length > 1;
        const xs = many ? data.series[0].values : data.labels.map((_, index) => index + 1);
        const ys = many ? data.series.slice(1) : data.series;
        return (
            <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={margin}>
                    <CartesianGrid stroke="var(--border)" strokeOpacity={0.7} />
                    <XAxis
                        type="number"
                        dataKey="x"
                        name={many ? data.series[0].name : 'Point'}
                        tick={axisTick}
                        tickLine={false}
                        axisLine={{ stroke: 'var(--border)' }}
                        tickFormatter={valueFormat}
                        label={axisLabel(options.xTitle, 'insideBottom')}
                    />
                    <YAxis
                        type="number"
                        dataKey="y"
                        tick={axisTick}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={valueFormat}
                        width={44}
                        label={axisLabel(options.yTitle, 'insideLeft')}
                    />
                    <ZAxis range={[64, 64]} />
                    <Tooltip {...tooltipProps} cursor={{ strokeDasharray: '3 3', stroke: 'var(--muted-foreground)' }} />
                    {legendFor(options.legend, ys.length)}
                    {ys.map((series, s) => (
                        <Scatter
                            key={s}
                            name={series.name}
                            data={series.values.map((y, index) => ({ x: xs[index], y })).filter((point) => point.x !== null && point.y !== null)}
                            fill={color(s)}
                            stroke="var(--background)"
                            strokeWidth={2}
                            isAnimationActive={false}
                            line={options.trendline ? false : undefined}
                        />
                    ))}
                    {options.trendline &&
                        ys.map((series, s) => {
                            const fit = trend(series.values, xs as (number | null)[]);
                            const present = (xs as (number | null)[]).filter((x): x is number => x !== null);
                            if (!fit || !present.length) return null;
                            const [low, high] = [Math.min(...present), Math.max(...present)];
                            return (
                                <Scatter
                                    key={`t${s}`}
                                    name={`Trendline (${series.name})`}
                                    data={[low, high].map((x) => ({ x, y: fit.intercept + fit.slope * x }))}
                                    line={{ stroke: color(s), strokeDasharray: '5 4', strokeWidth: 1.5 }}
                                    shape={() => <g />}
                                    legendType="none"
                                    isAnimationActive={false}
                                />
                            );
                        })}
                </ScatterChart>
            </ResponsiveContainer>
        );
    }

    const isHistogram = type === 'histogram';
    const buckets = isHistogram ? histogram(data.series.flatMap((series) => series.values.filter((value): value is number => value !== null))) : [];
    const series = isHistogram ? [{ name: 'Count', values: buckets.map((bucket) => bucket.count) }] : data.series;
    const labels = isHistogram ? buckets.map((bucket) => bucket.label) : data.labels;

    const fits = options.trendline && !isHistogram ? series.map((each) => trend(each.values)) : [];
    const rows = labels.map((label, index) => ({
        label,
        ...Object.fromEntries(series.map((each, s) => [`s${s}`, each.values[index]])),
        ...Object.fromEntries(fits.map((fit, s) => [`t${s}`, fit ? fit.intercept + fit.slope * index : null])),
    }));
    const horizontal = type === 'bar';
    const stack = options.stacked && options.stacked !== 'none' && ['column', 'bar', 'area'].includes(type) ? 'stack' : undefined;
    const kindOf = (index: number) => (type === 'line' || (type === 'combo' && index > 0) ? 'line' : type === 'area' ? 'area' : 'bar');

    const categoryAxis = horizontal ? (
        <YAxis
            type="category"
            dataKey="label"
            tick={axisTick}
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            width={72}
            label={axisLabel(options.xTitle, 'insideLeft')}
        />
    ) : (
        <XAxis
            dataKey="label"
            tick={axisTick}
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            minTickGap={8}
            label={axisLabel(options.xTitle, 'insideBottom')}
        />
    );
    const valueAxis = horizontal ? (
        <XAxis
            type="number"
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            tickFormatter={valueFormat}
            label={axisLabel(options.yTitle, 'insideBottom')}
        />
    ) : (
        <YAxis
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            tickFormatter={valueFormat}
            width={44}
            label={axisLabel(options.yTitle, 'insideLeft')}
        />
    );

    return (
        <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
                data={rows}
                layout={horizontal ? 'vertical' : 'horizontal'}
                margin={margin}
                barGap={2}
                barCategoryGap={isHistogram ? 1 : '20%'}
                stackOffset={options.stacked === 'percent' ? 'expand' : undefined}
            >
                <CartesianGrid stroke="var(--border)" strokeOpacity={0.7} vertical={horizontal} horizontal={!horizontal} />
                {categoryAxis}
                {valueAxis}
                <Tooltip {...tooltipProps} />
                {legendFor(options.legend, series.length)}
                {series.map((each, s) => {
                    const kind = kindOf(s);
                    const common = { key: s, dataKey: `s${s}`, name: each.name, isAnimationActive: false, stackId: stack };
                    if (kind === 'line')
                        return (
                            <Line
                                {...common}
                                stroke={color(s)}
                                strokeWidth={2}
                                dot={rows.length <= 30 ? { r: 4, strokeWidth: 0, fill: color(s) } : false}
                                activeDot={{ r: 5, stroke: 'var(--background)', strokeWidth: 2 }}
                                connectNulls
                            />
                        );
                    if (kind === 'area')
                        return (
                            <Area
                                {...common}
                                stroke={color(s)}
                                strokeWidth={2}
                                fill={color(s)}
                                fillOpacity={stack ? 0.6 : 0.15}
                                activeDot={{ r: 5, stroke: 'var(--background)', strokeWidth: 2 }}
                                connectNulls
                            />
                        );
                    // Round only the outer end, and only of the topmost bar in a stack.
                    const outer = !stack || s === series.length - 1;
                    return (
                        <Bar
                            {...common}
                            fill={color(s)}
                            radius={outer ? (horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]) : 0}
                            maxBarSize={isHistogram ? undefined : horizontal ? 32 : 48}
                        />
                    );
                })}
                {fits.map((fit, s) =>
                    fit ? (
                        <Line
                            key={`t${s}`}
                            dataKey={`t${s}`}
                            name={`Trendline (${series[s].name})`}
                            stroke={color(s)}
                            strokeWidth={1.5}
                            strokeDasharray="5 4"
                            dot={false}
                            activeDot={false}
                            legendType="none"
                            isAnimationActive={false}
                        />
                    ) : null,
                )}
            </ComposedChart>
        </ResponsiveContainer>
    );
}
