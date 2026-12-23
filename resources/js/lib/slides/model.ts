import { type JSONContent } from '@tiptap/core';
import * as Y from 'yjs';
import { readFragment, writeFragment } from './text';

/**
 * A presentation in Yjs. Slides are maps in an array; each holds its elements in a map keyed by id
 * (plain objects, so two people moving different things merge, and the same thing takes the last
 * change). The text in each box and each slide's speaker notes live apart, in a
 * map of rich-text fragments, so typing merges letter by letter. Slides are 960 × 540 (16:9);
 * the collaboration server uses the same helpers to convert to and from the stored JSON.
 */
export const SLIDE_W = 960;
export const SLIDE_H = 540;

/** The origin of this person's own changes, which undo tracks. */
export const LOCAL = 'local';

export type LayoutKey =
    | 'title'
    | 'section'
    | 'title_body'
    | 'title_two_columns'
    | 'title_only'
    | 'one_column'
    | 'main_point'
    | 'big_number'
    | 'caption'
    | 'blank';

export type PlaceholderRole = 'title' | 'subtitle' | 'body' | 'body2';

export type ShapeKind =
    | 'rect'
    | 'roundRect'
    | 'ellipse'
    | 'triangle'
    | 'rightTriangle'
    | 'diamond'
    | 'parallelogram'
    | 'trapezoid'
    | 'pentagon'
    | 'hexagon'
    | 'octagon'
    | 'star'
    | 'arrowRight'
    | 'arrowLeft'
    | 'arrowUp'
    | 'arrowDown'
    | 'chevron'
    | 'plus'
    | 'heart'
    | 'callout';

export type Align = 'left' | 'center' | 'right' | 'justify';

export type VAlign = 'top' | 'middle' | 'bottom';

/** A box's own text settings; runs of text can override font, size and colour. */
export interface BoxText {
    /** In points, as in the font size box (a slide is 720 points wide). */
    size: number;
    align: Align;
    valign: VAlign;
    font?: string | null;
    color?: string | null;
}

export interface SlideElement {
    id: string;
    kind: 'text' | 'shape' | 'image' | 'line';
    /** Position and size on the slide. A line runs from (x, y) to (x + w, y + h), so w and h can be negative. */
    x: number;
    y: number;
    w: number;
    h: number;
    /** Rotation in degrees, clockwise, around the centre. */
    rot: number;
    /** Stacking order: higher is in front. */
    z: number;
    /** A layout's placeholder this box fills. */
    role?: PlaceholderRole | null;
    shape?: ShapeKind;
    fill?: string | null;
    stroke?: string | null;
    strokeWidth?: number;
    dash?: 'solid' | 'dash' | 'dot';
    arrowStart?: boolean;
    arrowEnd?: boolean;
    src?: string;
    alt?: string;
    text?: BoxText;
    link?: string | null;
    opacity?: number;
    flipX?: boolean;
    flipY?: boolean;
}

export type Transition = 'none' | 'fade' | 'slide';

export interface SlideJSON {
    id: string;
    layout: LayoutKey;
    background: string | null;
    hidden: boolean;
    transition: Transition;
    notes: JSONContent | null;
    elements: (SlideElement & { doc?: JSONContent | null })[];
}

export interface PresentationJSON {
    type: 'presentation';
    theme: string;
    slides: SlideJSON[];
    /** Insert → Slide numbers: left out while they're off. */
    slideNumbers?: SlideNumbers;
}

export interface SlideNumbers {
    on: boolean;
    /** Leave the number off slides with the Title layout. */
    skipTitle: boolean;
}

export const numbersOf = (doc: Y.Doc): SlideNumbers =>
    (metaOf(doc).get('slideNumbers') as SlideNumbers | undefined) ?? { on: false, skipTitle: false };

/** The number a slide shows (its place in the deck), or null when numbers are off or it skips one. */
export function slideNumber(json: Pick<PresentationJSON, 'slideNumbers' | 'slides'>, index: number): number | null {
    const numbers = json.slideNumbers;
    if (!numbers?.on || !json.slides[index]) return null;
    return numbers.skipTitle && json.slides[index].layout === 'title' ? null : index + 1;
}

export const slidesOf = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>('slides');
export const textsOf = (doc: Y.Doc) => doc.getMap<Y.XmlFragment>('texts');
export const metaOf = (doc: Y.Doc) => doc.getMap<unknown>('meta');
export const elementsOf = (slide: Y.Map<unknown>) => slide.get('elements') as Y.Map<SlideElement>;
export const notesKey = (slideId: string) => `notes:${slideId}`;
export const themeOf = (doc: Y.Doc) => (metaOf(doc).get('theme') as string | undefined) ?? 'paper';
export const hasText = (element: SlideElement) => element.kind === 'text' || element.kind === 'shape';

export const sortedElements = (slide: Y.Map<unknown>): SlideElement[] => [...elementsOf(slide).values()].sort((a, b) => a.z - b.z);

/** A box's or the notes' text as JSON, or null when empty. */
export const readText = (doc: Y.Doc, key: string) => readFragment(textsOf(doc).get(key));

export const findSlide = (doc: Y.Doc, id: string) =>
    slidesOf(doc)
        .toArray()
        .find((slide) => slide.get('id') === id);

/** Sets a box's or the notes' text (a fresh fragment; empty when there's none yet, ready to type into). */
export function setText(doc: Y.Doc, key: string, json: JSONContent | null | undefined): void {
    const fragment = new Y.XmlFragment();
    textsOf(doc).set(key, fragment);
    if (json) writeFragment(fragment, json);
}

/** Puts slides in at a position, with their text. Run inside a transaction. */
export function insertSlides(doc: Y.Doc, index: number, slides: SlideJSON[]): void {
    slidesOf(doc).insert(
        index,
        slides.map((json) => {
            const slide = new Y.Map<unknown>();
            slide.set('id', json.id);
            slide.set('layout', json.layout ?? 'blank');
            slide.set('background', json.background ?? null);
            slide.set('hidden', json.hidden ?? false);
            slide.set('transition', json.transition ?? 'none');
            const elements = new Y.Map<SlideElement>();
            json.elements.forEach(({ doc: _text, ...element }) => elements.set(element.id, element)); // eslint-disable-line @typescript-eslint/no-unused-vars
            slide.set('elements', elements);
            return slide;
        }),
    );
    slides.forEach((json) => {
        setText(doc, notesKey(json.id), json.notes);
        json.elements.filter(hasText).forEach((element) => setText(doc, element.id, element.doc));
    });
}

export function fromJSON(doc: Y.Doc, json: PresentationJSON): void {
    doc.transact(() => {
        metaOf(doc).set('theme', json.theme ?? 'paper');
        if (json.slideNumbers?.on) metaOf(doc).set('slideNumbers', json.slideNumbers);
        insertSlides(doc, 0, json.slides);
    });
}

export function slideJSON(doc: Y.Doc, slide: Y.Map<unknown>): SlideJSON {
    const id = slide.get('id') as string;
    const texts = textsOf(doc);
    return {
        id,
        layout: (slide.get('layout') as LayoutKey | undefined) ?? 'blank',
        background: (slide.get('background') as string | null | undefined) ?? null,
        hidden: (slide.get('hidden') as boolean | undefined) ?? false,
        transition: (slide.get('transition') as Transition | undefined) ?? 'none',
        notes: readFragment(texts.get(notesKey(id))),
        elements: sortedElements(slide).map((element) => (hasText(element) ? { ...element, doc: readFragment(texts.get(element.id)) } : element)),
    };
}

export function toJSON(doc: Y.Doc): PresentationJSON {
    const numbers = numbersOf(doc);
    return {
        type: 'presentation',
        theme: themeOf(doc),
        ...(numbers.on ? { slideNumbers: numbers } : {}),
        slides: slidesOf(doc)
            .toArray()
            .map((slide) => slideJSON(doc, slide)),
    };
}
