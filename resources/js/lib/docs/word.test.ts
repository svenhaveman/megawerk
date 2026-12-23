import { buildDocx, readDocx, toMarkdown } from '@/lib/docs/word';
import { type JSONContent } from '@tiptap/core';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

const doc: JSONContent = {
    type: 'doc',
    content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Quarterly report' }] },
        {
            type: 'paragraph',
            attrs: { textAlign: 'center' },
            content: [
                { type: 'text', text: 'Revenue ' },
                { type: 'text', text: 'grew', marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#c00000', fontSize: '14pt' } }] },
                { type: 'text', text: ' removed', marks: [{ type: 'deletion' }] },
                { type: 'text', text: ' — see ' },
                { type: 'text', text: 'the details', marks: [{ type: 'link', attrs: { href: 'https://example.com/q3' } }] },
            ],
        },
        {
            type: 'bulletList',
            content: [
                { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First point' }] }] },
                {
                    type: 'listItem',
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second point', marks: [{ type: 'italic' }] }] }],
                },
            ],
        },
        { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Step one' }] }] }] },
        {
            type: 'table',
            content: [
                {
                    type: 'tableRow',
                    content: [
                        { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Region' }] }] },
                        { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sales' }] }] },
                    ],
                },
                {
                    type: 'tableRow',
                    content: [
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'North' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '42' }] }] },
                    ],
                },
            ],
        },
    ],
};

describe('Word files', () => {
    it('writes a .docx Word opens, and reads it back', async () => {
        const blob = await buildDocx(doc, 'Report', async () => null);
        const buffer = await blob.arrayBuffer();
        const xml = await (await JSZip.loadAsync(buffer)).file('word/document.xml')!.async('string');
        expect(xml).toContain('Quarterly report');
        expect(xml).toContain('w:val="C00000"');
        expect(xml).toContain('w:jc w:val="center"');
        expect(xml).not.toContain('removed');

        const { html } = await readDocx(buffer, async () => null);
        expect(html).toContain('<h1>Quarterly report</h1>');
        expect(html).toContain('<strong>grew</strong>');
        expect(html).toContain('<a href="https://example.com/q3">the details</a>');
        expect(html).toMatch(/<ul><li>First point<\/li><li><em>Second point<\/em><\/li><\/ul>/);
        expect(html).toContain('<ol><li>Step one</li></ol>');
        expect(html).toContain('<td><p>North</p></td>');
    });

    it('exports equations and a table of contents', async () => {
        const withExtras: JSONContent = {
            type: 'doc',
            content: [
                { type: 'tableOfContents' },
                { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Physics' }] },
                { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Energy' }] },
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'Einstein: ' },
                        { type: 'inlineMath', attrs: { latex: 'E = mc^2' } },
                    ],
                },
                { type: 'blockMath', attrs: { latex: '\\sum_{i=1}^n i' } },
            ],
        };
        expect(toMarkdown(withExtras)).toBe('- Physics\n   - Energy\n\n# Physics\n\n## Energy\n\nEinstein: $E = mc^2$\n\n$$\n\\sum_{i=1}^n i\n$$\n');
        const xml = await (await JSZip.loadAsync(await (await buildDocx(withExtras, 'x', async () => null)).arrayBuffer()))
            .file('word/document.xml')!
            .async('string');
        expect(xml).toContain('E = mc^2');
        expect(xml.indexOf('Energy')).toBeLessThan(xml.indexOf('Einstein'));
    });

    it('keeps the page setup and page breaks', async () => {
        const paged = {
            type: 'doc',
            page: { size: 'letter', orientation: 'landscape', margins: { top: 1, bottom: 1, left: 2, right: 2 }, color: '#ffffff' },
            content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'One' }] },
                { type: 'pageBreak' },
                { type: 'paragraph', content: [{ type: 'text', text: 'Two' }] },
            ],
        };
        const xml = await (await JSZip.loadAsync(await (await buildDocx(paged, 'x', async () => null)).arrayBuffer()))
            .file('word/document.xml')!
            .async('string');
        // Letter is 8.5 × 11 in: 12240 × 15840 twips, turned.
        expect(xml).toMatch(/<w:pgSz w:w="15840" w:h="12240" w:orient="landscape"\/>/);
        expect(xml).toContain('w:top="567"');
        expect(xml).toContain('w:left="1134"');
        expect(xml).toContain('<w:br w:type="page"/>');
    });

    it('writes headers, footers and page numbers', async () => {
        const json = {
            type: 'doc',
            page: {
                header: 'Quarterly report',
                headerAlign: 'center',
                footer: 'Confidential',
                pageNumbers: 'footer',
                numbersAlign: 'right',
                numberFirstPage: false,
            },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }],
        };
        const zip = await JSZip.loadAsync(await (await buildDocx(json, 'x', async () => null)).arrayBuffer());
        const files = Object.keys(zip.files);
        const read = async (pattern: RegExp) =>
            Promise.all(files.filter((name) => pattern.test(name)).map((name) => zip.file(name)!.async('string')));
        const headers = (await read(/word\/header\d+\.xml/)).join('');
        const footers = await read(/word\/footer\d+\.xml/);
        expect(headers).toContain('Quarterly report');
        // One footer with the number, one for the first page without.
        expect(footers.filter((xml) => xml.includes('PAGE'))).toHaveLength(1);
        expect(footers.every((xml) => xml.includes('Confidential'))).toBe(true);
        expect(await zip.file('word/document.xml')!.async('string')).toContain('<w:titlePg/>');
    });

    it('writes Title, Subtitle and space around paragraphs', async () => {
        const json = {
            type: 'doc',
            content: [
                { type: 'paragraph', attrs: { paragraphStyle: 'title' }, content: [{ type: 'text', text: 'Plan' }] },
                { type: 'paragraph', attrs: { paragraphStyle: 'subtitle' }, content: [{ type: 'text', text: '2027' }] },
                { type: 'paragraph', attrs: { spaceBefore: 10, spaceAfter: 0 }, content: [{ type: 'text', text: 'Body' }] },
            ],
        };
        const xml = await (await JSZip.loadAsync(await (await buildDocx(json, 'x', async () => null)).arrayBuffer()))
            .file('word/document.xml')!
            .async('string');
        expect(xml).toContain('<w:pStyle w:val="Title"/>');
        expect(xml).toContain('<w:pStyle w:val="Subtitle"/>');
        expect(xml).toContain('<w:spacing w:after="0" w:before="200"/>');
    });

    it('links to headings and bookmarks inside the document', async () => {
        const json = {
            type: 'doc',
            content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'See results', marks: [{ type: 'link', attrs: { href: '#h_results' } }] }] },
                { type: 'heading', attrs: { level: 1, id: 'h_results' }, content: [{ type: 'text', text: 'Results' }] },
                {
                    type: 'paragraph',
                    content: [
                        { type: 'bookmark', attrs: { id: 'b_spot' } },
                        { type: 'text', text: 'Here' },
                    ],
                },
            ],
        };
        const xml = await (await JSZip.loadAsync(await (await buildDocx(json, 'x', async () => null)).arrayBuffer()))
            .file('word/document.xml')!
            .async('string');
        expect(xml).toContain('w:anchor="h_results"');
        expect(xml).toContain('w:name="h_results"');
        expect(xml).toContain('w:name="b_spot"');
    });

    it('gives pictures their alt text', async () => {
        const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) =>
            c.charCodeAt(0),
        );
        const json = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src: 'x.png', alt: 'Sales by region' } }] }] };
        const blob = await buildDocx(json, 'x', async () => ({ type: 'png', data: png.buffer, width: 10, height: 10 }));
        const xml = await (await JSZip.loadAsync(await blob.arrayBuffer())).file('word/document.xml')!.async('string');
        expect(xml).toContain('descr="Sales by region"');
    });

    it('writes footnotes as Word footnotes and Markdown notes', async () => {
        const json = {
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'Revenue grew' },
                        { type: 'footnote', attrs: { id: 'fn_a', text: 'Unaudited.' } },
                        { type: 'text', text: ' again' },
                        { type: 'footnote', attrs: { id: 'fn_b', text: 'See annex.' } },
                    ],
                },
            ],
        };
        expect(toMarkdown(json)).toBe('Revenue grew[^1] again[^2]\n\n[^1]: Unaudited.\n[^2]: See annex.\n');
        const zip = await JSZip.loadAsync(await (await buildDocx(json, 'x', async () => null)).arrayBuffer());
        expect(await zip.file('word/document.xml')!.async('string')).toMatch(/<w:footnoteReference w:id="2"\/>/);
        const footnotes = await zip.file('word/footnotes.xml')!.async('string');
        expect(footnotes).toContain('Unaudited.');
        expect(footnotes).toContain('See annex.');
    });

    it('writes Markdown', () => {
        expect(toMarkdown(doc)).toBe(
            '# Quarterly report\n\nRevenue **grew** — see [the details](https://example.com/q3)\n\n- First point\n- *Second point*\n\n1. Step one\n\n| Region | Sales |\n| --- | --- |\n| North | 42 |\n',
        );
    });
});
