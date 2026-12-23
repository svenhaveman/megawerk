import { elementFrameStyle, SlideView } from '@/components/slides/slide-view';
import { TextEditor } from '@/components/slides/text-editor';
import { hasText, type ShapeKind, SLIDE_H, SLIDE_W, type SlideElement, type SlideJSON, textsOf } from '@/lib/slides/model';
import { addElement, bounds, newId, updateElements } from '@/lib/slides/operations';
import { type Theme } from '@/lib/slides/themes';
import { type HocuspocusProvider } from '@hocuspocus/provider';
import { type Editor } from '@tiptap/core';
import { MessageSquareText } from 'lucide-react';
import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Y from 'yjs';

export type Tool = { kind: 'text' } | { kind: 'shape'; shape: ShapeKind } | { kind: 'line'; arrow: boolean } | { kind: 'comment' } | null;

/** Someone else on this slide and what they have selected. */
export interface Remote {
    clientId: number;
    name: string;
    color: string;
    ids: string[];
}

interface Props {
    doc: Y.Doc;
    slide: Y.Map<unknown>;
    json: SlideJSON;
    /** Its slide number, when slide numbers are on. */
    number?: number | null;
    theme: Theme;
    readOnly: boolean;
    /** Fit the window, or a zoom factor. */
    zoom: number | 'fit';
    selected: string[];
    onSelect: (ids: string[]) => void;
    editing: string | null;
    onEdit: (id: string | null) => void;
    tool: Tool;
    onToolDone: () => void;
    write: (change: () => void) => void;
    others: Remote[];
    provider: HocuspocusProvider | null;
    user: { id: number; name: string; color: string };
    onEditor: (editor: Editor | null) => void;
    onContextMenu: (event: ReactMouseEvent) => void;
    commented: Map<string, number>;
    onOpenComments: (elementId: string) => void;
}

type Point = { x: number; y: number };
type Patch = Record<string, Partial<SlideElement>>;

type Gesture =
    | { kind: 'move'; start: Point; ids: string[]; origin: SlideElement[]; moved: boolean; clicked: string; wasSelected: boolean }
    | { kind: 'resize'; start: Point; origin: SlideElement; handle: [number, number] }
    | { kind: 'rotate'; origin: SlideElement }
    | { kind: 'line-end'; origin: SlideElement; end: 'start' | 'end' }
    | { kind: 'marquee'; start: Point; base: string[] }
    | { kind: 'draw'; start: Point; tool: NonNullable<Tool> };

const HANDLES: [string, number, number][] = [
    ['nw', -1, -1],
    ['n', 0, -1],
    ['ne', 1, -1],
    ['e', 1, 0],
    ['se', 1, 1],
    ['s', 0, 1],
    ['sw', -1, 1],
    ['w', -1, 0],
];

const rotate = (point: Point, degrees: number): Point => {
    const radians = (degrees * Math.PI) / 180;
    return { x: point.x * Math.cos(radians) - point.y * Math.sin(radians), y: point.x * Math.sin(radians) + point.y * Math.cos(radians) };
};

/** A new size from dragging a handle, keeping the opposite side (or corner) in place, also when rotated. */
export function resized(origin: SlideElement, [hx, hy]: [number, number], delta: Point, keepRatio: boolean): Partial<SlideElement> {
    const local = rotate(delta, -origin.rot);
    let w = hx ? Math.max(8, origin.w + hx * local.x) : origin.w;
    let h = hy ? Math.max(8, origin.h + hy * local.y) : origin.h;
    if (keepRatio && hx && hy) {
        const scale = Math.max(w / origin.w, h / origin.h);
        [w, h] = [Math.max(8, origin.w * scale), Math.max(8, origin.h * scale)];
    }
    const center = { x: origin.x + origin.w / 2, y: origin.y + origin.h / 2 };
    const anchor = rotate({ x: (-hx * origin.w) / 2, y: (-hy * origin.h) / 2 }, origin.rot);
    const fixed = { x: center.x + anchor.x, y: center.y + anchor.y };
    const offset = rotate({ x: (-hx * w) / 2, y: (-hy * h) / 2 }, origin.rot);
    const next = { x: fixed.x - offset.x, y: fixed.y - offset.y };
    return { x: Math.round(next.x - w / 2), y: Math.round(next.y - h / 2), w: Math.round(w), h: Math.round(h) };
}

/** Snaps a moving outline to the slide's edges and centre and to other elements; returns the shift and guides. */
export function snap(
    box: ReturnType<typeof bounds>,
    others: ReturnType<typeof bounds>[],
    threshold: number,
): { dx: number; dy: number; guides: { x: number[]; y: number[] } } {
    const xs = [0, SLIDE_W / 2, SLIDE_W, ...others.flatMap((other) => [other.left, (other.left + other.right) / 2, other.right])];
    const ys = [0, SLIDE_H / 2, SLIDE_H, ...others.flatMap((other) => [other.top, (other.top + other.bottom) / 2, other.bottom])];
    const best = (edges: number[], lines: number[]) => {
        let found: { shift: number; line: number } | null = null;
        for (const edge of edges) {
            for (const line of lines) {
                const shift = line - edge;
                if (Math.abs(shift) <= threshold && (!found || Math.abs(shift) < Math.abs(found.shift))) found = { shift, line };
            }
        }
        return found;
    };
    const x = best([box.left, (box.left + box.right) / 2, box.right], xs);
    const y = best([box.top, (box.top + box.bottom) / 2, box.bottom], ys);
    return { dx: x?.shift ?? 0, dy: y?.shift ?? 0, guides: { x: x ? [x.line] : [], y: y ? [y.line] : [] } };
}

const union = (boxes: ReturnType<typeof bounds>[]) => ({
    left: Math.min(...boxes.map((box) => box.left)),
    top: Math.min(...boxes.map((box) => box.top)),
    right: Math.max(...boxes.map((box) => box.right)),
    bottom: Math.max(...boxes.map((box) => box.bottom)),
});

/** The slide being edited: select, move, resize and rotate things, draw new ones, and type in boxes. */
export function SlideCanvas(props: Props) {
    const { doc, slide, json, theme, readOnly, zoom, selected, onSelect, editing, onEdit, tool, onToolDone, write, others, commented } = props;
    const area = useRef<HTMLDivElement>(null);
    const surface = useRef<HTMLDivElement>(null);
    const gesture = useRef<Gesture | null>(null);
    // Where a drawing drag ended (after Shift's constraints); state may not have re-rendered by pointer-up.
    const drawEnd = useRef<Point | null>(null);
    // What the last press landed on: later mouse events go to the canvas itself while it holds the pointer.
    const pressed = useRef<string | null>(null);
    const [preview, setPreview] = useState<Patch | null>(null);
    const [marquee, setMarquee] = useState<{ a: Point; b: Point } | null>(null);
    const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
    const [space, setSpace] = useState({ width: 960, height: 540 });

    useLayoutEffect(() => {
        const element = area.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setSpace({ width: element.clientWidth, height: element.clientHeight }));
        observer.observe(element);
        setSpace({ width: element.clientWidth, height: element.clientHeight });
        return () => observer.disconnect();
    }, []);

    const width = zoom === 'fit' ? Math.max(240, Math.min(space.width - 64, ((space.height - 64) * SLIDE_W) / SLIDE_H)) : SLIDE_W * zoom;
    const scale = width / SLIDE_W;

    // A box being typed in needs its text fragment (older content may lack one).
    const fragment = editing ? textsOf(doc).get(editing) : undefined;
    useEffect(() => {
        if (editing && !fragment && !readOnly) write(() => textsOf(doc).set(editing, new Y.XmlFragment()));
    }, [editing, fragment]); // eslint-disable-line react-hooks/exhaustive-deps

    const shown = preview ? json.elements.map((element) => (preview[element.id] ? { ...element, ...preview[element.id] } : element)) : json.elements;
    const byId = new Map(shown.map((element) => [element.id, element]));

    const toSlide = (event: { clientX: number; clientY: number }): Point => {
        const rect = surface.current!.getBoundingClientRect();
        return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
    };

    const hit = (target: EventTarget | null) => (target as HTMLElement | null)?.closest?.('[data-element]')?.getAttribute('data-element') ?? null;

    const onPointerDown = (event: ReactPointerEvent) => {
        const point = toSlide(event);
        const id = hit(event.target);
        pressed.current = id;
        if (event.button !== 0) {
            if (id && !selected.includes(id)) onSelect([id]);
            return;
        }
        const handle = (event.target as HTMLElement).closest('[data-handle]')?.getAttribute('data-handle');
        if (handle && !readOnly && selected.length) {
            const origin = json.elements.find((element) => element.id === selected[0]);
            if (!origin) return;
            if (handle === 'rotate') gesture.current = { kind: 'rotate', origin };
            else if (handle === 'start' || handle === 'end') gesture.current = { kind: 'line-end', origin, end: handle };
            else {
                const [, hx, hy] = HANDLES.find(([name]) => name === handle)!;
                gesture.current = { kind: 'resize', start: point, origin, handle: [hx, hy] };
            }
        } else if (tool && !readOnly) {
            gesture.current = { kind: 'draw', start: point, tool };
            drawEnd.current = point;
            setMarquee({ a: point, b: point });
        } else if (id) {
            if (editing && editing !== id) onEdit(null);
            const additive = event.shiftKey || event.metaKey || event.ctrlKey;
            const wasSelected = selected.includes(id);
            const next = additive ? (wasSelected ? selected.filter((other) => other !== id) : [...selected, id]) : wasSelected ? selected : [id];
            onSelect(next);
            gesture.current =
                readOnly || !next.includes(id)
                    ? null
                    : {
                          kind: 'move',
                          start: point,
                          ids: next,
                          origin: json.elements.filter((element) => next.includes(element.id)),
                          moved: false,
                          clicked: id,
                          wasSelected,
                      };
        } else {
            if (editing) onEdit(null);
            const additive = event.shiftKey || event.metaKey || event.ctrlKey;
            if (!additive) onSelect([]);
            gesture.current = { kind: 'marquee', start: point, base: additive ? selected : [] };
            setMarquee({ a: point, b: point });
        }
        if (gesture.current) (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    };

    const cancel = () => {
        gesture.current = null;
        setPreview(null);
        setGuides({ x: [], y: [] });
        setMarquee(null);
    };

    const onPointerMove = (event: ReactPointerEvent) => {
        const current = gesture.current;
        if (!current) return;
        // The button came up somewhere we didn't hear about (a menu closing, another window): drop the gesture.
        if (event.buttons === 0) return cancel();
        const point = toSlide(event);
        switch (current.kind) {
            case 'move': {
                let [dx, dy] = [point.x - current.start.x, point.y - current.start.y];
                if (!current.moved && Math.hypot(dx, dy) * scale < 3) return;
                current.moved = true;
                if (event.shiftKey) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy];
                let lines = { x: [] as number[], y: [] as number[] };
                if (!event.altKey) {
                    const box = union(current.origin.map(bounds));
                    const snapped = snap(
                        { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy },
                        json.elements.filter((element) => !current.ids.includes(element.id)).map(bounds),
                        6 / scale,
                    );
                    [dx, dy, lines] = [dx + snapped.dx, dy + snapped.dy, snapped.guides];
                }
                setGuides(lines);
                setPreview(
                    Object.fromEntries(
                        current.origin.map((element) => [element.id, { x: Math.round(element.x + dx), y: Math.round(element.y + dy) }]),
                    ),
                );
                break;
            }
            case 'resize': {
                const keepRatio = current.origin.kind === 'image' ? !event.shiftKey : event.shiftKey;
                setPreview({
                    [current.origin.id]: resized(
                        current.origin,
                        current.handle,
                        { x: point.x - current.start.x, y: point.y - current.start.y },
                        keepRatio,
                    ),
                });
                break;
            }
            case 'rotate': {
                const { origin } = current;
                const center = { x: origin.x + origin.w / 2, y: origin.y + origin.h / 2 };
                let angle = (Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI + 90;
                angle = event.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle);
                angle = ((angle % 360) + 360) % 360;
                if ([0, 90, 180, 270, 360].some((right) => Math.abs(angle - right) <= 3)) angle = (Math.round(angle / 90) * 90) % 360;
                setPreview({ [origin.id]: { rot: angle } });
                break;
            }
            case 'line-end': {
                const { origin } = current;
                const [fixedX, fixedY] = current.end === 'start' ? [origin.x + origin.w, origin.y + origin.h] : [origin.x, origin.y];
                let [px, py] = [point.x, point.y];
                if (event.shiftKey) {
                    const angle = Math.round(Math.atan2(py - fixedY, px - fixedX) / (Math.PI / 4)) * (Math.PI / 4);
                    const length = Math.hypot(px - fixedX, py - fixedY);
                    [px, py] = [fixedX + Math.cos(angle) * length, fixedY + Math.sin(angle) * length];
                }
                [px, py] = [Math.round(px), Math.round(py)];
                setPreview({
                    [origin.id]: current.end === 'start' ? { x: px, y: py, w: fixedX - px, h: fixedY - py } : { w: px - origin.x, h: py - origin.y },
                });
                break;
            }
            case 'marquee':
            case 'draw': {
                let b = point;
                if (current.kind === 'draw' && event.shiftKey) {
                    const size = Math.max(Math.abs(point.x - current.start.x), Math.abs(point.y - current.start.y));
                    b =
                        current.tool.kind === 'line'
                            ? Math.abs(point.x - current.start.x) > Math.abs(point.y - current.start.y)
                                ? { x: point.x, y: current.start.y }
                                : { x: current.start.x, y: point.y }
                            : {
                                  x: current.start.x + Math.sign(point.x - current.start.x || 1) * size,
                                  y: current.start.y + Math.sign(point.y - current.start.y || 1) * size,
                              };
                }
                setMarquee({ a: current.start, b });
                drawEnd.current = b;
                if (current.kind === 'marquee') {
                    const box = {
                        left: Math.min(current.start.x, b.x),
                        right: Math.max(current.start.x, b.x),
                        top: Math.min(current.start.y, b.y),
                        bottom: Math.max(current.start.y, b.y),
                    };
                    const inside = json.elements.filter((element) => {
                        const outline = bounds(element);
                        return outline.left >= box.left && outline.right <= box.right && outline.top >= box.top && outline.bottom <= box.bottom;
                    });
                    onSelect([...new Set([...current.base, ...inside.map((element) => element.id)])]);
                }
                break;
            }
        }
    };

    const finishDraw = (current: Extract<Gesture, { kind: 'draw' }>, end: Point) => {
        const tiny = Math.abs(end.x - current.start.x) < 4 && Math.abs(end.y - current.start.y) < 4;
        const id = newId('el');
        const box = {
            x: Math.round(Math.min(current.start.x, end.x)),
            y: Math.round(Math.min(current.start.y, end.y)),
            w: Math.round(Math.abs(end.x - current.start.x)),
            h: Math.round(Math.abs(end.y - current.start.y)),
        };
        let element: SlideElement;
        if (current.tool.kind === 'line') {
            element = {
                id,
                kind: 'line',
                x: Math.round(current.start.x),
                y: Math.round(current.start.y),
                w: tiny ? 200 : Math.round(end.x - current.start.x),
                h: tiny ? 0 : Math.round(end.y - current.start.y),
                rot: 0,
                z: 0,
                stroke: theme.text,
                strokeWidth: 2,
                arrowEnd: current.tool.arrow,
            };
        } else if (current.tool.kind === 'shape') {
            element = {
                id,
                kind: 'shape',
                shape: current.tool.shape,
                ...box,
                ...(tiny ? { w: 160, h: 100 } : {}),
                rot: 0,
                z: 0,
                fill: theme.accent[0],
                stroke: null,
                text: { size: 14, align: 'center', valign: 'middle' },
            };
        } else {
            element = {
                id,
                kind: 'text',
                ...box,
                ...(tiny ? { w: 300, h: 60 } : {}),
                rot: 0,
                z: 0,
                text: { size: 18, align: 'left', valign: 'top' },
            };
        }
        write(() => addElement(doc, slide, element));
        onSelect([id]);
        onToolDone();
        if (element.kind === 'text') onEdit(id);
    };

    const onPointerUp = (event: ReactPointerEvent) => {
        const current = gesture.current;
        gesture.current = null;
        const patch = preview;
        setPreview(null);
        setGuides({ x: [], y: [] });
        setMarquee(null);
        if (!current) return;
        if (current.kind === 'draw') {
            if (current.tool.kind === 'comment') return;
            finishDraw(current, drawEnd.current ?? toSlide(event));
            return;
        }
        if (current.kind === 'move' && !current.moved) {
            // A second click on a selected box starts typing in it.
            const element = json.elements.find((candidate) => candidate.id === current.clicked);
            if (current.wasSelected && selected.length === 1 && element && hasText(element) && !event.shiftKey) onEdit(element.id);
            return;
        }
        if (patch) write(() => Object.entries(patch).forEach(([id, change]) => updateElements(slide, [id], change)));
    };

    const onDoubleClick = (event: ReactMouseEvent) => {
        const id = hit(event.target) ?? pressed.current;
        const element = id ? json.elements.find((candidate) => candidate.id === id) : null;
        if (element && hasText(element) && !readOnly) {
            onSelect([element.id]);
            onEdit(element.id);
        }
    };

    const line = 1.5 / scale;
    const handleSize = 9 / scale;
    const editingElement = editing ? byId.get(editing) : undefined;

    return (
        <div ref={area} className="relative min-h-0 flex-1 overflow-auto" onContextMenu={props.onContextMenu}>
            <div className="flex min-h-full min-w-full items-center justify-center p-8" style={{ width: zoom === 'fit' ? undefined : width + 64 }}>
                <div
                    ref={surface}
                    className="relative shrink-0 shadow-sm ring-1 ring-black/10 select-none"
                    style={{ width, cursor: tool ? 'crosshair' : undefined, touchAction: 'none' }}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={cancel}
                    onDoubleClick={onDoubleClick}
                    data-testid="slide-canvas"
                >
                    <SlideView
                        slide={{ ...json, elements: shown }}
                        theme={theme}
                        width={width}
                        hints={!readOnly}
                        editing={editing}
                        clip={false}
                        number={props.number}
                    >
                        {/* Thin lines are hard to hit: give them a wider invisible target. */}
                        <svg className="pointer-events-none absolute inset-0 overflow-visible" width={SLIDE_W} height={SLIDE_H}>
                            {shown
                                .filter((element) => element.kind === 'line')
                                .map((element) => (
                                    <line
                                        key={element.id}
                                        data-element={element.id}
                                        x1={element.x}
                                        y1={element.y}
                                        x2={element.x + element.w}
                                        y2={element.y + element.h}
                                        stroke="transparent"
                                        strokeWidth={14 / scale}
                                        className="pointer-events-auto cursor-move"
                                    />
                                ))}
                        </svg>
                        {editingElement && fragment && (
                            <div style={elementFrameStyle(editingElement)} data-element={editingElement.id}>
                                <TextEditor
                                    key={editingElement.id}
                                    fragment={fragment}
                                    element={editingElement}
                                    theme={theme}
                                    provider={props.provider}
                                    user={props.user}
                                    editable={!readOnly}
                                    onEditor={props.onEditor}
                                    onDone={() => onEdit(null)}
                                />
                            </div>
                        )}
                        {others.flatMap((other) =>
                            other.ids
                                .map((id) => byId.get(id))
                                .filter((element): element is SlideElement => !!element)
                                .map((element) => (
                                    <div
                                        key={`${other.clientId}-${element.id}`}
                                        className="pointer-events-none"
                                        style={{ ...elementFrameStyle(element), outline: `${line * 1.5}px solid ${other.color}` }}
                                    >
                                        <span
                                            className="absolute -top-px left-0 -translate-y-full rounded-t px-1 text-white"
                                            style={{ background: other.color, fontSize: 11 / scale, lineHeight: 1.4 }}
                                        >
                                            {other.name}
                                        </span>
                                    </div>
                                )),
                        )}
                        {selected
                            .map((id) => byId.get(id))
                            .filter((element): element is SlideElement => !!element)
                            .map((element) =>
                                element.kind === 'line' ? (
                                    <div key={element.id} className="pointer-events-none absolute inset-0">
                                        {selected.length === 1 &&
                                            !readOnly &&
                                            (['start', 'end'] as const).map((end) => (
                                                <div
                                                    key={end}
                                                    data-handle={end}
                                                    className="border-primary pointer-events-auto absolute cursor-crosshair rounded-full border bg-white"
                                                    style={{
                                                        width: handleSize,
                                                        height: handleSize,
                                                        borderWidth: line,
                                                        left: (end === 'start' ? element.x : element.x + element.w) - handleSize / 2,
                                                        top: (end === 'start' ? element.y : element.y + element.h) - handleSize / 2,
                                                    }}
                                                />
                                            ))}
                                        {selected.length > 1 && (
                                            <svg className="absolute inset-0 overflow-visible" width={SLIDE_W} height={SLIDE_H}>
                                                <line
                                                    x1={element.x}
                                                    y1={element.y}
                                                    x2={element.x + element.w}
                                                    y2={element.y + element.h}
                                                    stroke="var(--primary)"
                                                    strokeWidth={line}
                                                    strokeDasharray={`${4 / scale}`}
                                                />
                                            </svg>
                                        )}
                                    </div>
                                ) : (
                                    <div
                                        key={element.id}
                                        className="pointer-events-none"
                                        style={{ ...elementFrameStyle(element), opacity: 1, outline: `${line}px solid var(--primary)` }}
                                    >
                                        {selected.length === 1 && !readOnly && editing !== element.id && (
                                            <>
                                                {HANDLES.map(([name, hx, hy]) => (
                                                    <div
                                                        key={name}
                                                        data-handle={name}
                                                        className="border-primary pointer-events-auto absolute bg-white"
                                                        style={{
                                                            width: handleSize,
                                                            height: handleSize,
                                                            border: `${line}px solid var(--primary)`,
                                                            left: `calc(${((hx + 1) / 2) * 100}% - ${handleSize / 2}px)`,
                                                            top: `calc(${((hy + 1) / 2) * 100}% - ${handleSize / 2}px)`,
                                                            cursor: `${name}-resize`,
                                                        }}
                                                    />
                                                ))}
                                                <div
                                                    className="bg-primary absolute left-1/2"
                                                    style={{ width: line, height: 18 / scale, top: -18 / scale }}
                                                />
                                                <div
                                                    data-handle="rotate"
                                                    title="Rotate"
                                                    className="pointer-events-auto absolute left-1/2 cursor-grab rounded-full bg-white"
                                                    style={{
                                                        width: handleSize * 1.2,
                                                        height: handleSize * 1.2,
                                                        top: -18 / scale - handleSize * 1.2,
                                                        marginLeft: (-handleSize * 1.2) / 2,
                                                        border: `${line}px solid var(--primary)`,
                                                    }}
                                                />
                                            </>
                                        )}
                                    </div>
                                ),
                            )}
                        {[...commented.entries()].map(([id, count]) => {
                            const element = byId.get(id);
                            if (!element) return null;
                            const box = bounds(element);
                            return (
                                <button
                                    key={`comment-${id}`}
                                    type="button"
                                    className="absolute flex items-center gap-0.5 rounded-full bg-amber-300 px-1 text-amber-950 shadow"
                                    style={{ left: box.right - 10 / scale, top: box.top - 10 / scale, fontSize: 11 / scale, height: 20 / scale }}
                                    title={`${count} comment${count === 1 ? '' : 's'}`}
                                    onPointerDown={(event) => event.stopPropagation()}
                                    onClick={() => props.onOpenComments(id)}
                                >
                                    <MessageSquareText style={{ width: 12 / scale, height: 12 / scale }} />
                                    {count}
                                </button>
                            );
                        })}
                        {guides.x.map((x) => (
                            <div
                                key={`gx${x}`}
                                className="pointer-events-none absolute top-0 bg-pink-500"
                                style={{ left: x, width: line, height: SLIDE_H }}
                            />
                        ))}
                        {guides.y.map((y) => (
                            <div
                                key={`gy${y}`}
                                className="pointer-events-none absolute left-0 bg-pink-500"
                                style={{ top: y, height: line, width: SLIDE_W }}
                            />
                        ))}
                        {marquee &&
                            (gesture.current?.kind === 'draw' && gesture.current.tool.kind === 'line' ? (
                                <svg className="pointer-events-none absolute inset-0 overflow-visible" width={SLIDE_W} height={SLIDE_H}>
                                    <line
                                        x1={marquee.a.x}
                                        y1={marquee.a.y}
                                        x2={marquee.b.x}
                                        y2={marquee.b.y}
                                        stroke="var(--primary)"
                                        strokeWidth={2}
                                    />
                                </svg>
                            ) : (
                                <div
                                    className="border-primary bg-primary/10 pointer-events-none absolute border"
                                    style={{
                                        left: Math.min(marquee.a.x, marquee.b.x),
                                        top: Math.min(marquee.a.y, marquee.b.y),
                                        width: Math.abs(marquee.b.x - marquee.a.x),
                                        height: Math.abs(marquee.b.y - marquee.a.y),
                                        borderWidth: line,
                                    }}
                                />
                            ))}
                    </SlideView>
                </div>
            </div>
        </div>
    );
}
