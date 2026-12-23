import { buildPptx, presentationText, textRuns } from '@/components/slides/export';
import { type PresentationJSON } from '@/lib/slides/model';
import { textDoc } from '@/lib/slides/text';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

const deck: PresentationJSON = {
    type: 'presentation',
    theme: 'paper',
    slides: [
        {
            id: 's1',
            layout: 'title_body',
            background: '#fef3c7',
            hidden: false,
            transition: 'none',
            notes: textDoc('Thank the team'),
            elements: [
                {
                    id: 'a',
                    kind: 'text',
                    role: 'title',
                    x: 60,
                    y: 30,
                    w: 840,
                    h: 80,
                    rot: 0,
                    z: 1,
                    text: { size: 32, align: 'left', valign: 'bottom' },
                    doc: textDoc('Results'),
                },
                {
                    id: 'b',
                    kind: 'text',
                    role: 'body',
                    x: 60,
                    y: 130,
                    w: 840,
                    h: 370,
                    rot: 0,
                    z: 2,
                    doc: {
                        type: 'doc',
                        content: [
                            {
                                type: 'bulletList',
                                content: [
                                    {
                                        type: 'listItem',
                                        content: [
                                            {
                                                type: 'paragraph',
                                                content: [
                                                    {
                                                        type: 'text',
                                                        text: 'Up 12%',
                                                        marks: [
                                                            { type: 'bold' },
                                                            { type: 'textStyle', attrs: { color: '#dc2626', fontSize: '24pt' } },
                                                        ],
                                                    },
                                                ],
                                            },
                                        ],
                                    },
                                    {
                                        type: 'listItem',
                                        content: [
                                            {
                                                type: 'paragraph',
                                                content: [
                                                    { type: 'text', text: 'Docs', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
                                                ],
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                },
                { id: 'c', kind: 'shape', shape: 'star', x: 700, y: 300, w: 160, h: 160, rot: 15, z: 3, fill: '#2563eb', doc: null },
                { id: 'd', kind: 'line', x: 100, y: 500, w: 300, h: -100, rot: 0, z: 4, stroke: '#000000', arrowEnd: true },
            ],
        },
        { id: 's2', layout: 'blank', background: null, hidden: true, transition: 'fade', notes: null, elements: [] },
    ],
};

describe('PowerPoint export', () => {
    it('turns rich text into runs with bullets and safe links only', () => {
        const runs = textRuns(deck.slides[0].elements[1].doc);
        expect(runs.map((run) => run.text)).toEqual(['Up 12%', 'Docs']);
        expect(runs[0].options).toMatchObject({ bold: true, color: 'DC2626', fontSize: 24, bullet: true, indentLevel: 1, breakLine: true });
        expect(runs[1].options?.hyperlink).toBeUndefined();
        expect(runs[1].options?.breakLine).toBe(false);
    });

    it('writes a deck PowerPoint can open: text, shapes, notes and skipped slides', async () => {
        const pptx = await buildPptx(deck, 'Results');
        const zip = await JSZip.loadAsync((await pptx.write({ outputType: 'uint8array' })) as Uint8Array);
        const slide = await zip.file('ppt/slides/slide1.xml')!.async('string');
        expect(slide).toContain('Results');
        expect(slide).toContain('Up 12%');
        expect(slide).toContain('prst="star5"');
        expect(slide).toContain('FEF3C7');
        expect(await zip.file('ppt/notesSlides/notesSlide1.xml')!.async('string')).toContain('Thank the team');
        expect(await zip.file('ppt/slides/slide2.xml')!.async('string')).toContain('show="0"');
    });

    it('exports plain text slide by slide', () => {
        expect(presentationText(deck)).toContain('Slide 1\n\nResults\n\nUp 12%\nDocs\n\nNotes: Thank the team');
    });

    it('numbers slides, skipping title slides when asked', async () => {
        const numbered: PresentationJSON = {
            ...deck,
            slideNumbers: { on: true, skipTitle: true },
            slides: [{ ...deck.slides[0], id: 't', layout: 'title' }, deck.slides[0]],
        };
        const zip = await JSZip.loadAsync((await (await buildPptx(numbered, 'Deck')).write({ outputType: 'arraybuffer' })) as ArrayBuffer);
        const slide = async (n: number) => zip.file(`ppt/slides/slide${n}.xml`)!.async('string');
        expect(await slide(1)).not.toContain('type="slidenum"');
        expect(await slide(2)).toContain('type="slidenum"');
    });
});
