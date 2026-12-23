import { elementsOf, fromJSON, LOCAL, type PresentationJSON, readText, slidesOf, sortedElements, textsOf, toJSON } from '@/lib/slides/model';
import {
    addSlide,
    align,
    applyLayout,
    arrange,
    changeText,
    copyElements,
    deleteSlides,
    distribute,
    duplicateSlides,
    moveSlides,
    pasteElements,
} from '@/lib/slides/operations';
import { allMarked, clearStyleAll, plainText, setMarkAll, textDoc, toggleListAll } from '@/lib/slides/text';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

const deck = (): PresentationJSON => ({
    type: 'presentation',
    theme: 'paper',
    slides: [
        {
            id: 's1',
            layout: 'title',
            background: null,
            hidden: false,
            transition: 'none',
            notes: textDoc('Say hello'),
            elements: [
                {
                    id: 'a',
                    kind: 'text',
                    role: 'title',
                    x: 80,
                    y: 160,
                    w: 800,
                    h: 130,
                    rot: 0,
                    z: 1,
                    text: { size: 44, align: 'center', valign: 'bottom' },
                    doc: textDoc('Quarterly review'),
                },
                { id: 'b', kind: 'shape', shape: 'ellipse', x: 10, y: 10, w: 100, h: 50, rot: 0, z: 2, fill: '#2563eb', doc: null },
                { id: 'c', kind: 'image', x: 500, y: 300, w: 200, h: 100, rot: 15, z: 3, src: '/drive/items/x/download?inline=1' },
            ],
        },
    ],
});

const load = (json = deck()) => {
    const doc = new Y.Doc();
    fromJSON(doc, json);
    return doc;
};

const titles = (doc: Y.Doc) => toJSON(doc).slides.map((slide) => plainText(slide.elements.find((element) => element.role === 'title')?.doc));

describe('slides model', () => {
    it('round-trips JSON with text, notes and stacking order', () => {
        const json = deck();
        expect(toJSON(load(json))).toEqual(json);
        expect(textsOf(load()).has('c')).toBe(false);
    });

    it('survives another copy of the document (as over the collaboration server)', () => {
        const doc = load();
        const copy = new Y.Doc();
        Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
        expect(toJSON(copy)).toEqual(toJSON(doc));
    });

    it('adds, duplicates, moves and deletes slides, keeping at least one', () => {
        const doc = load();
        doc.transact(() => {
            const id = addSlide(doc, 1, 'title_body');
            const [copy] = duplicateSlides(doc, ['s1']);
            moveSlides(doc, [copy], 3);
            expect(toJSON(doc).slides.map((slide) => slide.id)).toEqual(['s1', id, copy]);
        }, LOCAL);
        const slides = toJSON(doc).slides;
        expect(slides[1].elements.map((element) => element.role)).toEqual(['title', 'body']);
        expect(titles(doc)).toEqual(['Quarterly review', '', 'Quarterly review']);
        expect(slides[2].elements[0].id).not.toBe('a');
        expect(plainText(slides[2].notes)).toBe('Say hello');

        doc.transact(() => moveSlides(doc, [slides[2].id], 0));
        expect(toJSON(doc).slides.map((slide) => slide.id)).toEqual([slides[2].id, 's1', slides[1].id]);
        expect(titles(doc)[0]).toBe('Quarterly review');

        doc.transact(() =>
            deleteSlides(
                doc,
                toJSON(doc).slides.map((slide) => slide.id),
            ),
        );
        expect(slidesOf(doc).length).toBe(1);
    });

    it('undoes one action at a time', () => {
        const doc = load();
        const undo = new Y.UndoManager([slidesOf(doc), textsOf(doc)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 });
        doc.transact(() => deleteSlides(doc, ['s1']), LOCAL);
        doc.transact(() => addSlide(doc, 1, 'blank'), LOCAL);
        doc.transact(() => deleteSlides(doc, ['s1']), LOCAL);
        expect(titles(doc)).toEqual(['']);
        undo.undo();
        expect(titles(doc)).toEqual(['Quarterly review', '']);
    });

    it('moves placeholders into a new layout and drops empty ones that have no place', () => {
        const doc = load();
        doc.transact(() => {
            const id = addSlide(doc, 1, 'title');
            applyLayout(doc, slidesOf(doc).get(1), 'title_body');
            expect(slidesOf(doc).get(1).get('id')).toBe(id);
        });
        expect(toJSON(doc).slides[1].elements.map((element) => [element.role, element.y])).toEqual([
            ['title', 30],
            ['body', 130],
        ]);

        doc.transact(() => applyLayout(doc, slidesOf(doc).get(0), 'blank'));
        const kept = toJSON(doc).slides[0].elements.find((element) => element.id === 'a');
        expect([kept?.role, plainText(kept?.doc)]).toEqual([null, 'Quarterly review']);
    });

    it('arranges, aligns and distributes', () => {
        const doc = load();
        const slide = slidesOf(doc).get(0);
        doc.transact(() => arrange(slide, ['c'], 'back'));
        expect(sortedElements(slide).map((element) => element.id)).toEqual(['c', 'a', 'b']);
        doc.transact(() => arrange(slide, ['c'], 'forward'));
        expect(sortedElements(slide).map((element) => element.id)).toEqual(['a', 'c', 'b']);

        doc.transact(() => align(slide, ['b'], 'center'));
        expect(elementsOf(slide).get('b')!.x).toBe(430);
        doc.transact(() => align(slide, ['a', 'b'], 'top'));
        expect([elementsOf(slide).get('a')!.y, elementsOf(slide).get('b')!.y]).toEqual([10, 10]);

        doc.transact(() => distribute(slide, ['a', 'b', 'c'], 'vertical'));
        const tops = ['a', 'b', 'c'].map((id) => elementsOf(slide).get(id)!.y);
        expect(tops).toEqual([10, 195, 300]);
    });

    it('copies and pastes elements with their text', () => {
        const doc = load();
        const slide = slidesOf(doc).get(0);
        const copied = JSON.parse(JSON.stringify(copyElements(doc, slide, ['a', 'c'])));
        let ids: string[] = [];
        doc.transact(() => (ids = pasteElements(doc, slide, copied, 10)));
        expect(ids).toHaveLength(2);
        expect(readText(doc, ids[0])).toEqual(textDoc('Quarterly review'));
        expect(elementsOf(slide).get(ids[1])).toMatchObject({ x: 510, y: 310, kind: 'image' });
        expect(
            sortedElements(slide)
                .slice(-2)
                .map((element) => element.id),
        ).toEqual(ids);
    });

    it('formats all the text in a box', () => {
        const doc = load();
        doc.transact(() => changeText(doc, 'a', (json) => setMarkAll(json, 'bold', true)));
        expect(allMarked(readText(doc, 'a'), 'bold')).toBe(true);

        const styled = {
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'x', marks: [{ type: 'textStyle', attrs: { color: '#f00', fontSize: '20pt', fontFamily: null } }] },
                    ],
                },
            ],
        };
        expect(clearStyleAll(clearStyleAll(styled, 'color'), 'fontSize').content![0].content![0].marks).toEqual([]);
    });
});

describe('box formatting', () => {
    it('turns all of a box into a list and back', () => {
        const json = textDoc('One\nTwo');
        const listed = toggleListAll(json, 'bulletList');
        expect(listed.content?.[0].type).toBe('bulletList');
        expect(plainText(listed)).toBe('One\nTwo');
        expect(toggleListAll(listed, 'bulletList')).toEqual(json);
        expect(toggleListAll(listed, 'orderedList').content?.[0].type).toBe('orderedList');
    });
});

describe('find and replace', () => {
    it('finds text in boxes and notes, and replaces it keeping the formatting', async () => {
        const { findMatches, replaceAll, replaceMatch } = await import('@/lib/slides/find');
        const doc = new Y.Doc();
        fromJSON(doc, {
            type: 'presentation',
            theme: 'paper',
            slides: [
                {
                    id: 's1',
                    layout: 'blank',
                    background: null,
                    hidden: false,
                    transition: 'none',
                    notes: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mention Q3 targets' }] }] },
                    elements: [
                        {
                            id: 'e1',
                            kind: 'text',
                            x: 0,
                            y: 0,
                            w: 100,
                            h: 50,
                            rot: 0,
                            z: 1,
                            doc: {
                                type: 'doc',
                                content: [
                                    {
                                        type: 'paragraph',
                                        content: [
                                            { type: 'text', text: 'Q3 results: ' },
                                            { type: 'text', text: 'q3 rocks', marks: [{ type: 'bold' }] },
                                        ],
                                    },
                                ],
                            },
                        } as never,
                    ],
                },
            ],
        });
        expect(findMatches(doc, 'q3').map((match) => [match.key, match.index])).toEqual([
            ['e1', 0],
            ['e1', 12],
            ['notes:s1', 8],
        ]);
        expect(findMatches(doc, 'Q3', true)).toHaveLength(2);

        replaceMatch(doc, findMatches(doc, 'q3')[1], 'Fourth quarter');
        expect(readText(doc, 'e1')).toEqual({
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'Q3 results: ' },
                        { type: 'text', text: 'Fourth quarter rocks', marks: [{ type: 'bold' }] },
                    ],
                },
            ],
        });
        expect(replaceAll(doc, 'Q3', 'Q4')).toBe(2);
        expect(findMatches(doc, 'q4')).toHaveLength(2);
    });
});
