import { type ShapeKind } from './model';

/** Shapes for Insert → Shape, drawn as SVG paths that stretch to the box. */
export const SHAPES: { kind: ShapeKind; name: string }[] = [
    { kind: 'rect', name: 'Rectangle' },
    { kind: 'roundRect', name: 'Rounded rectangle' },
    { kind: 'ellipse', name: 'Oval' },
    { kind: 'triangle', name: 'Triangle' },
    { kind: 'rightTriangle', name: 'Right triangle' },
    { kind: 'diamond', name: 'Diamond' },
    { kind: 'parallelogram', name: 'Parallelogram' },
    { kind: 'trapezoid', name: 'Trapezoid' },
    { kind: 'pentagon', name: 'Pentagon' },
    { kind: 'hexagon', name: 'Hexagon' },
    { kind: 'octagon', name: 'Octagon' },
    { kind: 'star', name: 'Star' },
    { kind: 'arrowRight', name: 'Right arrow' },
    { kind: 'arrowLeft', name: 'Left arrow' },
    { kind: 'arrowUp', name: 'Up arrow' },
    { kind: 'arrowDown', name: 'Down arrow' },
    { kind: 'chevron', name: 'Chevron' },
    { kind: 'plus', name: 'Plus' },
    { kind: 'heart', name: 'Heart' },
    { kind: 'callout', name: 'Speech bubble' },
];

const r = (value: number) => Math.round(value * 100) / 100;

const polygon = (points: [number, number][]) => `M${points.map(([x, y]) => `${r(x)} ${r(y)}`).join('L')}Z`;

/** A regular polygon or star inscribed in the box, starting at the top. */
const regular = (w: number, h: number, corners: number, inner?: number) => {
    const count = inner ? corners * 2 : corners;
    const offset = corners % 2 === 0 && !inner ? Math.PI / corners : 0;
    return polygon(
        Array.from({ length: count }, (_, index) => {
            const angle = -Math.PI / 2 + offset + (index * 2 * Math.PI) / count;
            const radius = inner && index % 2 ? inner : 1;
            return [w / 2 + (Math.cos(angle) * radius * w) / 2, h / 2 + (Math.sin(angle) * radius * h) / 2];
        }),
    );
};

/** A right-pointing arrow in a box of length × breadth, turned to point another way. */
const arrow = (w: number, h: number, direction: 'right' | 'left' | 'up' | 'down') => {
    const [length, breadth] = direction === 'right' || direction === 'left' ? [w, h] : [h, w];
    const head = Math.min(length * 0.5, breadth * 0.8);
    const points: [number, number][] = [
        [0, breadth * 0.25],
        [length - head, breadth * 0.25],
        [length - head, 0],
        [length, breadth / 2],
        [length - head, breadth],
        [length - head, breadth * 0.75],
        [0, breadth * 0.75],
    ];
    const turn = {
        right: ([a, b]: [number, number]): [number, number] => [a, b],
        left: ([a, b]: [number, number]): [number, number] => [w - a, b],
        down: ([a, b]: [number, number]): [number, number] => [b, a],
        up: ([a, b]: [number, number]): [number, number] => [b, h - a],
    }[direction];
    return polygon(points.map(turn));
};

export function shapePath(kind: ShapeKind, width: number, height: number): string {
    const [w, h] = [Math.max(1, width), Math.max(1, height)];
    switch (kind) {
        case 'roundRect': {
            const c = Math.min(w, h) * 0.16;
            return `M${r(c)} 0H${r(w - c)}A${r(c)} ${r(c)} 0 0 1 ${r(w)} ${r(c)}V${r(h - c)}A${r(c)} ${r(c)} 0 0 1 ${r(w - c)} ${r(h)}H${r(c)}A${r(c)} ${r(c)} 0 0 1 0 ${r(h - c)}V${r(c)}A${r(c)} ${r(c)} 0 0 1 ${r(c)} 0Z`;
        }
        case 'ellipse':
            return `M0 ${r(h / 2)}A${r(w / 2)} ${r(h / 2)} 0 1 0 ${r(w)} ${r(h / 2)}A${r(w / 2)} ${r(h / 2)} 0 1 0 0 ${r(h / 2)}Z`;
        case 'triangle':
            return polygon([
                [w / 2, 0],
                [w, h],
                [0, h],
            ]);
        case 'rightTriangle':
            return polygon([
                [0, 0],
                [w, h],
                [0, h],
            ]);
        case 'diamond':
            return polygon([
                [w / 2, 0],
                [w, h / 2],
                [w / 2, h],
                [0, h / 2],
            ]);
        case 'parallelogram':
            return polygon([
                [w * 0.25, 0],
                [w, 0],
                [w * 0.75, h],
                [0, h],
            ]);
        case 'trapezoid':
            return polygon([
                [w * 0.2, 0],
                [w * 0.8, 0],
                [w, h],
                [0, h],
            ]);
        case 'pentagon':
            return regular(w, h, 5);
        case 'hexagon':
            return polygon([
                [w * 0.25, 0],
                [w * 0.75, 0],
                [w, h / 2],
                [w * 0.75, h],
                [w * 0.25, h],
                [0, h / 2],
            ]);
        case 'octagon': {
            const [a, b] = [w * 0.29, h * 0.29];
            return polygon([
                [a, 0],
                [w - a, 0],
                [w, b],
                [w, h - b],
                [w - a, h],
                [a, h],
                [0, h - b],
                [0, b],
            ]);
        }
        case 'star':
            return regular(w, h, 5, 0.4);
        case 'arrowRight':
            return arrow(w, h, 'right');
        case 'arrowLeft':
            return arrow(w, h, 'left');
        case 'arrowUp':
            return arrow(w, h, 'up');
        case 'arrowDown':
            return arrow(w, h, 'down');
        case 'chevron': {
            const d = Math.min(w * 0.4, h * 0.5);
            return polygon([
                [0, 0],
                [w - d, 0],
                [w, h / 2],
                [w - d, h],
                [0, h],
                [d, h / 2],
            ]);
        }
        case 'plus': {
            const [a, b] = [w * 0.33, h * 0.33];
            return polygon([
                [a, 0],
                [w - a, 0],
                [w - a, b],
                [w, b],
                [w, h - b],
                [w - a, h - b],
                [w - a, h],
                [a, h],
                [a, h - b],
                [0, h - b],
                [0, b],
                [a, b],
            ]);
        }
        case 'heart':
            return `M${r(w / 2)} ${r(h)}C${r(w * 0.1)} ${r(h * 0.7)} 0 ${r(h * 0.45)} 0 ${r(h * 0.28)}C0 ${r(h * 0.1)} ${r(w * 0.15)} 0 ${r(w * 0.28)} 0C${r(w * 0.4)} 0 ${r(w * 0.47)} ${r(h * 0.08)} ${r(w / 2)} ${r(h * 0.18)}C${r(w * 0.53)} ${r(h * 0.08)} ${r(w * 0.6)} 0 ${r(w * 0.72)} 0C${r(w * 0.85)} 0 ${r(w)} ${r(h * 0.1)} ${r(w)} ${r(h * 0.28)}C${r(w)} ${r(h * 0.45)} ${r(w * 0.9)} ${r(h * 0.7)} ${r(w / 2)} ${r(h)}Z`;
        case 'callout':
            return polygon([
                [0, 0],
                [w, 0],
                [w, h * 0.75],
                [w * 0.42, h * 0.75],
                [w * 0.2, h],
                [w * 0.25, h * 0.75],
                [0, h * 0.75],
            ]);
        default:
            return polygon([
                [0, 0],
                [w, 0],
                [w, h],
                [0, h],
            ]);
    }
}

/** Where text sits inside a shape, as a share of its box: inset from left, top, right, bottom. */
export function textInset(kind: ShapeKind | undefined): [number, number, number, number] {
    switch (kind) {
        case 'ellipse':
            return [0.15, 0.15, 0.15, 0.15];
        case 'triangle':
            return [0.25, 0.45, 0.25, 0];
        case 'diamond':
            return [0.25, 0.25, 0.25, 0.25];
        case 'callout':
            return [0, 0, 0, 0.25];
        case 'star':
            return [0.3, 0.35, 0.3, 0.2];
        default:
            return [0, 0, 0, 0];
    }
}
