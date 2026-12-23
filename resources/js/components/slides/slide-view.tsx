import { SLIDE_H, SLIDE_W, type SlideElement, type SlideJSON } from '@/lib/slides/model';
import { bounds } from '@/lib/slides/operations';
import { shapePath, textInset } from '@/lib/slides/shapes';
import { createTextExtensions } from '@/lib/slides/text';
import { PLACEHOLDER_HINTS, textDefaults, type Theme } from '@/lib/slides/themes';
import { cn } from '@/lib/utils';
import { generateHTML, type JSONContent } from '@tiptap/core';
import { type CSSProperties, memo, type ReactNode } from 'react';

const extensions = createTextExtensions();
const htmlCache = new Map<string, string>();

/** Rich text as HTML. It comes from the schema's own rendering, so only known marks and attributes get through. */
export function textHtml(json: JSONContent): string {
    const key = JSON.stringify(json);
    let html = htmlCache.get(key);
    if (html === undefined) {
        try {
            html = generateHTML(json, extensions);
        } catch {
            html = '';
        }
        if (htmlCache.size > 2000) htmlCache.clear();
        htmlCache.set(key, html);
    }
    return html;
}

const justify = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const;

/** Where a box's text goes, and how it looks by default: shared by the slide, the editor and the slideshow. */
export function textBoxStyle(element: SlideElement, theme: Theme): CSSProperties {
    const defaults = textDefaults(theme, element);
    const [left, top, right, bottom] = element.kind === 'shape' ? textInset(element.shape) : [0, 0, 0, 0];
    return {
        position: 'absolute',
        left: `${left * 100}%`,
        top: `${top * 100}%`,
        right: `${right * 100}%`,
        bottom: `${bottom * 100}%`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: justify[element.text?.valign ?? (element.kind === 'shape' ? 'middle' : 'top')],
        padding: '6px 10px',
        fontSize: `${element.text?.size ?? 18}pt`,
        fontFamily: element.text?.font ?? defaults.font,
        color: element.text?.color ?? defaults.color,
        textAlign: element.text?.align ?? (element.kind === 'shape' ? 'center' : 'left'),
        lineHeight: 1.2,
        overflowWrap: 'break-word',
    };
}

export function elementFrameStyle(element: SlideElement): CSSProperties {
    if (element.kind === 'line') {
        const box = bounds(element);
        return {
            position: 'absolute',
            left: box.left,
            top: box.top,
            width: Math.max(1, box.right - box.left),
            height: Math.max(1, box.bottom - box.top),
        };
    }
    return {
        position: 'absolute',
        left: element.x,
        top: element.y,
        width: element.w,
        height: element.h,
        transform: element.rot ? `rotate(${element.rot}deg)` : undefined,
        opacity: element.opacity ?? 1,
    };
}

const dashes = { solid: undefined, dash: '4 3', dot: '1 2' };

function Line({ element, theme }: { element: SlideElement; theme: Theme }) {
    const box = bounds(element);
    const color = element.stroke ?? theme.text;
    const width = element.strokeWidth ?? 2;
    const marker = (end: 'start' | 'end') => `slide-arrow-${element.id}-${end}`;
    const dash = dashes[element.dash ?? 'solid'];
    return (
        <svg className="absolute inset-0 overflow-visible" width="100%" height="100%">
            <defs>
                {(['start', 'end'] as const).map((end) => (
                    <marker
                        key={end}
                        id={marker(end)}
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="5"
                        markerHeight="5"
                        orient="auto-start-reverse"
                    >
                        <path d="M0 0L10 5L0 10Z" fill={color} />
                    </marker>
                ))}
            </defs>
            <line
                x1={element.x - box.left}
                y1={element.y - box.top}
                x2={element.x + element.w - box.left}
                y2={element.y + element.h - box.top}
                stroke={color}
                strokeWidth={width}
                strokeDasharray={dash
                    ?.split(' ')
                    .map((part) => Number(part) * width)
                    .join(' ')}
                strokeLinecap="round"
                markerStart={element.arrowStart ? `url(#${marker('start')})` : undefined}
                markerEnd={element.arrowEnd ? `url(#${marker('end')})` : undefined}
            />
        </svg>
    );
}

interface ElementProps {
    element: SlideElement & { doc?: JSONContent | null };
    theme: Theme;
    /** Show "Click to add title" in empty placeholders (while editing, not presenting). */
    hints?: boolean;
    /** The box is being typed in: the editor draws its text. */
    hideText?: boolean;
}

export function ElementView({ element, theme, hints, hideText }: ElementProps) {
    const flip = element.flipX || element.flipY ? `scale(${element.flipX ? -1 : 1}, ${element.flipY ? -1 : 1})` : undefined;
    const dash = dashes[element.dash ?? 'solid'];
    const strokeWidth = element.stroke ? (element.strokeWidth ?? 2) : 0;
    const empty = !element.doc;
    let text: ReactNode = null;
    if (!hideText && (element.kind === 'text' || element.kind === 'shape')) {
        if (!empty) {
            text = (
                <div style={textBoxStyle(element, theme)}>
                    <div className="slide-text" dangerouslySetInnerHTML={{ __html: textHtml(element.doc!) }} />
                </div>
            );
        } else if (hints && element.role) {
            text = (
                <div style={{ ...textBoxStyle(element, theme), opacity: 0.5 }}>
                    <div className="slide-text">
                        <p>{PLACEHOLDER_HINTS[element.role]}</p>
                    </div>
                </div>
            );
        }
    }

    return (
        <div style={elementFrameStyle(element)} data-element={element.id}>
            {element.kind === 'line' && <Line element={element} theme={theme} />}
            {element.kind === 'image' && element.src && (
                <img
                    src={element.src}
                    alt={element.alt ?? ''}
                    draggable={false}
                    className="size-full select-none"
                    style={{ objectFit: 'fill', transform: flip }}
                />
            )}
            {element.kind === 'shape' && (
                <svg className="absolute inset-0 overflow-visible" width="100%" height="100%" style={{ transform: flip }}>
                    <path
                        d={shapePath(element.shape ?? 'rect', element.w, element.h)}
                        fill={element.fill ?? 'none'}
                        stroke={element.stroke ?? 'none'}
                        strokeWidth={strokeWidth}
                        strokeDasharray={dash
                            ?.split(' ')
                            .map((part) => Number(part) * strokeWidth)
                            .join(' ')}
                        strokeLinejoin="round"
                    />
                </svg>
            )}
            {element.kind === 'text' && (element.fill || element.stroke) && (
                <div
                    className="absolute inset-0"
                    style={{
                        background: element.fill ?? undefined,
                        border: element.stroke
                            ? `${strokeWidth}px ${element.dash === 'dot' ? 'dotted' : element.dash === 'dash' ? 'dashed' : 'solid'} ${element.stroke}`
                            : undefined,
                    }}
                />
            )}
            {text}
        </div>
    );
}

interface SlideViewProps {
    slide: SlideJSON;
    theme: Theme;
    /** Width on screen; the slide scales to it. */
    width: number;
    hints?: boolean;
    /** The box being typed in, whose text the editor draws. */
    editing?: string | null;
    className?: string;
    /** Cut off what hangs over the slide's edges (everywhere but the editing canvas, where it stays visible). */
    clip?: boolean;
    /** Drawn over the slide, in slide coordinates (960 × 540). */
    children?: ReactNode;
    /** Its slide number, in the bottom right corner (Insert → Slide numbers). */
    number?: number | null;
}

function SlideViewInner({ slide, theme, width, hints, editing, className, clip = true, children, number }: SlideViewProps) {
    return (
        <div
            className={cn('relative', clip && 'overflow-hidden', className)}
            style={{ width, height: (width * SLIDE_H) / SLIDE_W, background: slide.background ?? theme.background }}
        >
            <div
                className="absolute top-0 left-0"
                style={{ width: SLIDE_W, height: SLIDE_H, transform: `scale(${width / SLIDE_W})`, transformOrigin: '0 0' }}
            >
                {slide.elements.map((element) => (
                    <ElementView key={element.id} element={element} theme={theme} hints={hints} hideText={editing === element.id} />
                ))}
                {number != null && (
                    <div
                        className="pointer-events-none absolute"
                        style={{ right: 28, bottom: 16, fontSize: 14, color: theme.text, opacity: 0.7, fontFamily: theme.bodyFont }}
                    >
                        {number}
                    </div>
                )}
                {children}
            </div>
        </div>
    );
}

/** A slide drawn at any size: thumbnails, the editing canvas, the slideshow, print and version previews. */
export const SlideView = memo(
    SlideViewInner,
    (before, after) =>
        !before.children &&
        !after.children &&
        before.width === after.width &&
        before.theme === after.theme &&
        before.hints === after.hints &&
        before.editing === after.editing &&
        before.number === after.number &&
        before.className === after.className &&
        JSON.stringify(before.slide) === JSON.stringify(after.slide),
);
