import { type JSONContent } from '@tiptap/core';
import type * as Y from 'yjs';
import {
    elementsOf,
    hasText,
    insertSlides,
    type LayoutKey,
    notesKey,
    readText,
    setText,
    SLIDE_H,
    SLIDE_W,
    type SlideElement,
    slideJSON,
    type SlideJSON,
    slidesOf,
    sortedElements,
    textsOf,
} from './model';
import { writeFragment } from './text';
import { layoutByKey } from './themes';

/** Everything below runs inside the caller's transaction, so one action is one undo step. */

export const newId = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-3)}`;

export type ElementWithText = SlideElement & { doc?: JSONContent | null };

/** A new slide's placeholders for a layout. */
export function layoutElements(layout: LayoutKey): SlideElement[] {
    return layoutByKey(layout).placeholders.map((placeholder, index) => ({
        id: newId('el'),
        kind: 'text',
        role: placeholder.role,
        x: placeholder.x,
        y: placeholder.y,
        w: placeholder.w,
        h: placeholder.h,
        rot: 0,
        z: index + 1,
        text: { ...placeholder.text },
    }));
}

export function addSlide(doc: Y.Doc, index: number, layout: LayoutKey): string {
    const id = newId('slide');
    insertSlides(doc, index, [{ id, layout, background: null, hidden: false, transition: 'none', notes: null, elements: layoutElements(layout) }]);
    return id;
}

const indexOf = (doc: Y.Doc, id: string) =>
    slidesOf(doc)
        .toArray()
        .findIndex((slide) => slide.get('id') === id);

/** Copies slides with new ids for them and their elements; returns the copies' JSON. */
export function copySlides(slides: SlideJSON[]): SlideJSON[] {
    return slides.map((slide) => ({ ...slide, id: newId('slide'), elements: slide.elements.map((element) => ({ ...element, id: newId('el') })) }));
}

/** Duplicates slides right after the last of them; returns the copies' ids. */
export function duplicateSlides(doc: Y.Doc, ids: string[]): string[] {
    const slides = slidesOf(doc).toArray();
    const chosen = slides.filter((slide) => ids.includes(slide.get('id') as string));
    if (!chosen.length) return [];
    const copies = copySlides(chosen.map((slide) => slideJSON(doc, slide)));
    insertSlides(doc, Math.max(...chosen.map((slide) => slides.indexOf(slide))) + 1, copies);
    return copies.map((copy) => copy.id);
}

/** Deletes slides and their text; a presentation keeps at least one slide. */
export function deleteSlides(doc: Y.Doc, ids: string[]): void {
    const array = slidesOf(doc);
    if (array.length - ids.length < 1) ids = ids.slice(0, array.length - 1);
    for (const id of ids) {
        const index = indexOf(doc, id);
        if (index < 0) continue;
        const slide = array.get(index);
        elementsOf(slide).forEach((_element, elementId) => textsOf(doc).delete(elementId));
        textsOf(doc).delete(notesKey(id));
        array.delete(index, 1);
    }
}

/** Moves slides (kept in their order) to sit before the slide now at `to`; their text stays where it is. */
export function moveSlides(doc: Y.Doc, ids: string[], to: number): void {
    const array = slidesOf(doc);
    const all = array.toArray();
    const moving = all.filter((slide) => ids.includes(slide.get('id') as string));
    if (!moving.length) return;
    const before = all.slice(0, to).filter((slide) => !moving.includes(slide)).length;
    const clones = moving.map((slide) => slide.clone());
    [...moving].reverse().forEach((slide) => array.delete(array.toArray().indexOf(slide), 1));
    array.insert(Math.min(before, array.length), clones);
}

/** Applies a layout: placeholders move into the new layout's places; empty ones that don't fit go. */
export function applyLayout(doc: Y.Doc, slide: Y.Map<unknown>, layout: LayoutKey): void {
    const elements = elementsOf(slide);
    const placeholders = layoutByKey(layout).placeholders;
    const top = Math.max(0, ...sortedElements(slide).map((element) => element.z));
    for (const element of [...elements.values()].filter((element) => element.role)) {
        const place = placeholders.find((placeholder) => placeholder.role === element.role);
        if (place) {
            elements.set(element.id, {
                ...element,
                x: place.x,
                y: place.y,
                w: place.w,
                h: place.h,
                rot: 0,
                text: { ...element.text, ...place.text },
            });
        } else if (readText(doc, element.id) === null) {
            deleteElements(doc, slide, [element.id]);
        } else {
            elements.set(element.id, { ...element, role: null });
        }
    }
    placeholders
        .filter((placeholder) => ![...elements.values()].some((element) => element.role === placeholder.role))
        .forEach((placeholder, index) => {
            const element: SlideElement = {
                id: newId('el'),
                kind: 'text',
                role: placeholder.role,
                x: placeholder.x,
                y: placeholder.y,
                w: placeholder.w,
                h: placeholder.h,
                rot: 0,
                z: top + index + 1,
                text: { ...placeholder.text },
            };
            addElement(doc, slide, element);
        });
    slide.set('layout', layout);
}

/** Adds an element in front of the others; text boxes and shapes get their text. */
export function addElement(doc: Y.Doc, slide: Y.Map<unknown>, element: SlideElement, text: JSONContent | null = null): void {
    const top = Math.max(0, ...sortedElements(slide).map((other) => other.z));
    const placed = { ...element, z: element.z > top ? element.z : top + 1 };
    elementsOf(slide).set(placed.id, placed);
    if (hasText(placed)) setText(doc, placed.id, text);
}

export function updateElements(
    slide: Y.Map<unknown>,
    ids: string[],
    change: Partial<SlideElement> | ((element: SlideElement) => Partial<SlideElement>),
): void {
    const elements = elementsOf(slide);
    for (const id of ids) {
        const element = elements.get(id);
        if (element) elements.set(id, { ...element, ...(typeof change === 'function' ? change(element) : change) });
    }
}

export function deleteElements(doc: Y.Doc, slide: Y.Map<unknown>, ids: string[]): void {
    for (const id of ids) {
        elementsOf(slide).delete(id);
        textsOf(doc).delete(id);
    }
}

/** Arrange → Order. */
export function arrange(slide: Y.Map<unknown>, ids: string[], how: 'front' | 'forward' | 'backward' | 'back'): void {
    const order = sortedElements(slide).map((element) => element.id);
    const chosen = order.filter((id) => ids.includes(id));
    const rest = order.filter((id) => !ids.includes(id));
    let next: string[];
    if (how === 'front') next = [...rest, ...chosen];
    else if (how === 'back') next = [...chosen, ...rest];
    else {
        next = [...order];
        const step = how === 'forward' ? 1 : -1;
        const sequence = step === 1 ? [...chosen].reverse() : chosen;
        for (const id of sequence) {
            const index = next.indexOf(id);
            const target = index + step;
            if (target < 0 || target >= next.length || chosen.includes(next[target])) continue;
            [next[index], next[target]] = [next[target], next[index]];
        }
    }
    const elements = elementsOf(slide);
    next.forEach((id, index) => {
        const element = elements.get(id)!;
        if (element.z !== index + 1) elements.set(id, { ...element, z: index + 1 });
    });
}

/** An element's outline on the slide, ignoring rotation (lines can run in any direction). */
export function bounds(element: Pick<SlideElement, 'x' | 'y' | 'w' | 'h'>): { left: number; top: number; right: number; bottom: number } {
    return {
        left: Math.min(element.x, element.x + element.w),
        top: Math.min(element.y, element.y + element.h),
        right: Math.max(element.x, element.x + element.w),
        bottom: Math.max(element.y, element.y + element.h),
    };
}

export type AlignHow = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** Arrange → Align: to each other when several are selected, to the slide for one. */
export function align(slide: Y.Map<unknown>, ids: string[], how: AlignHow): void {
    const chosen = ids.map((id) => elementsOf(slide).get(id)).filter((element): element is SlideElement => !!element);
    if (!chosen.length) return;
    const boxes = chosen.map(bounds);
    const area =
        chosen.length === 1
            ? { left: 0, top: 0, right: SLIDE_W, bottom: SLIDE_H }
            : {
                  left: Math.min(...boxes.map((box) => box.left)),
                  top: Math.min(...boxes.map((box) => box.top)),
                  right: Math.max(...boxes.map((box) => box.right)),
                  bottom: Math.max(...boxes.map((box) => box.bottom)),
              };
    updateElements(slide, ids, (element) => {
        const box = bounds(element);
        const shift = {
            left: [area.left - box.left, 0],
            center: [(area.left + area.right) / 2 - (box.left + box.right) / 2, 0],
            right: [area.right - box.right, 0],
            top: [0, area.top - box.top],
            middle: [0, (area.top + area.bottom) / 2 - (box.top + box.bottom) / 2],
            bottom: [0, area.bottom - box.bottom],
        }[how];
        return { x: element.x + shift[0], y: element.y + shift[1] };
    });
}

/** Arrange → Distribute: equal gaps between three or more elements. */
export function distribute(slide: Y.Map<unknown>, ids: string[], axis: 'horizontal' | 'vertical'): void {
    const chosen = ids.map((id) => elementsOf(slide).get(id)).filter((element): element is SlideElement => !!element);
    if (chosen.length < 3) return;
    const [start, end] = axis === 'horizontal' ? (['left', 'right'] as const) : (['top', 'bottom'] as const);
    const sorted = [...chosen].sort((a, b) => bounds(a)[start] - bounds(b)[start]);
    const size = (element: SlideElement) => bounds(element)[end] - bounds(element)[start];
    const span = bounds(sorted[sorted.length - 1])[end] - bounds(sorted[0])[start];
    const gap = (span - sorted.reduce((sum, element) => sum + size(element), 0)) / (sorted.length - 1);
    let at = bounds(sorted[0])[start];
    for (const element of sorted) {
        const shift = at - bounds(element)[start];
        updateElements(slide, [element.id], axis === 'horizontal' ? { x: element.x + shift } : { y: element.y + shift });
        at += size(element) + gap;
    }
}

/** Copies elements with their text, for the clipboard. */
export function copyElements(doc: Y.Doc, slide: Y.Map<unknown>, ids: string[]): ElementWithText[] {
    return sortedElements(slide)
        .filter((element) => ids.includes(element.id))
        .map((element) => (hasText(element) ? { ...element, doc: readText(doc, element.id) } : element));
}

/** Pastes copied elements in front, with new ids; returns them. */
export function pasteElements(doc: Y.Doc, slide: Y.Map<unknown>, items: ElementWithText[], offset: number): string[] {
    return items.map(({ doc: text, ...element }) => {
        const id = newId('el');
        addElement(doc, slide, { ...element, id, z: 0, x: element.x + offset, y: element.y + offset }, text ?? null);
        return id;
    });
}

/** Rewrites a box's text through a change to its JSON (formatting a whole box), merging with any typing. */
export function changeText(doc: Y.Doc, id: string, change: (json: JSONContent) => JSONContent): void {
    const fragment = textsOf(doc).get(id);
    const json = readText(doc, id);
    if (fragment && json) writeFragment(fragment, change(json));
}
