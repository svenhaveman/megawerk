import { type SparklineSpec } from '@/lib/sheets/sparkline';

/** A sparkline drawn to fill its cell. */
export function Sparkline({ spec, values, width, height }: { spec: SparklineSpec; values: number[]; width: number; height: number }) {
    const pad = 3;
    const [w, h] = [Math.max(0, width - pad * 2), Math.max(0, height - pad * 2)];
    if (!values.length || w <= 0 || h <= 0) return null;
    const color = spec.color ?? 'var(--viz-1)';
    const negative = spec.negcolor ?? 'var(--viz-8)';
    const min = spec.ymin ?? Math.min(0, ...values);
    const max = spec.ymax ?? Math.max(...values);
    const span = max - min || 1;
    const y = (value: number) => pad + h - ((Math.min(max, Math.max(min, value)) - min) / span) * h;

    let shapes;
    if (spec.type === 'line') {
        const step = values.length > 1 ? w / (values.length - 1) : 0;
        shapes = (
            <polyline
                fill="none"
                stroke={color}
                strokeWidth={1.5}
                strokeLinejoin="round"
                points={values.map((value, index) => `${pad + index * step},${y(value)}`).join(' ')}
            />
        );
    } else if (spec.type === 'bar') {
        // One bar per value, side by side along the cell, as shares of the total.
        const total = values.reduce((sum, value) => sum + Math.max(0, value), 0) || 1;
        let x = pad;
        shapes = values.map((value, index) => {
            const length = (Math.max(0, value) / total) * w;
            const rect = <rect key={index} x={x} y={pad} width={Math.max(0, length - 1)} height={h} fill={index % 2 ? negative : color} />;
            x += length;
            return rect;
        });
    } else {
        const slot = w / values.length;
        const zero = spec.type === 'winloss' ? pad + h / 2 : y(Math.max(min, 0));
        shapes = values.map((value, index) => {
            const top = spec.type === 'winloss' ? (value >= 0 ? pad : zero) : Math.min(y(value), zero);
            const size = spec.type === 'winloss' ? h / 2 - 1 : Math.abs(zero - y(value));
            return (
                <rect
                    key={index}
                    x={pad + index * slot + slot * 0.1}
                    y={top}
                    width={slot * 0.8}
                    height={Math.max(1, size)}
                    fill={value < 0 ? negative : color}
                    rx={1}
                />
            );
        });
    }

    return (
        <svg width={width} height={height} aria-hidden className="pointer-events-none absolute inset-0">
            {shapes}
        </svg>
    );
}
