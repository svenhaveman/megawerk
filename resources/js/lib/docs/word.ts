import { marginBoxes, type PageSetup, paperMm, readSetup } from '@/lib/docs/page-setup';
import { type JSONContent } from '@tiptap/core';
import {
    AlignmentType,
    Bookmark,
    BorderStyle,
    Document,
    ExternalHyperlink,
    Footer,
    FootnoteReferenceRun,
    Header,
    HeadingLevel,
    ImageRun,
    InternalHyperlink,
    LevelFormat,
    Packer,
    PageBreak,
    PageNumber,
    PageOrientation,
    Paragraph,
    type ParagraphChild,
    ShadingType,
    Tab,
    Table,
    TableCell,
    TableRow,
    TabStopType,
    TextRun,
    WidthType,
} from 'docx';

/**
 * Word documents (.docx) both ways. Writing uses docx (MIT): headings, paragraphs with alignment,
 * lists (numbered ones restart per list), tables, images, links and text formatting. Reading uses
 * mammoth (BSD-2) in the browser, which gives clean HTML the editor's schema then takes in.
 */

type Mark = NonNullable<JSONContent['marks']>[number];

/** The document's footnotes in order, as Word and Markdown number them. */
const footnotesIn = (json: JSONContent): { id: string; text: string }[] => {
    const notes: { id: string; text: string }[] = [];
    const walk = (node: JSONContent) => {
        if (node.type === 'footnote') notes.push({ id: String(node.attrs?.id ?? notes.length), text: String(node.attrs?.text ?? '') });
        (node.content ?? []).forEach(walk);
    };
    walk(json);
    return notes;
};

const textOf = (node: JSONContent): string => (node.type === 'text' ? (node.text ?? '') : (node.content ?? []).map(textOf).join(''));

/** The document's headings, for a table of contents. */
const headingsOf = (json: JSONContent): { level: number; text: string }[] =>
    (json.content ?? [])
        .flatMap((node) => (node.type === 'heading' ? [{ level: Number(node.attrs?.level ?? 1), text: textOf(node) }] : []))
        .filter((heading) => heading.text.trim());

const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED } as const;
const HEADINGS = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
];
const hex = (color: unknown) => (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1).toUpperCase() : undefined);

/** "12pt" or "16px" as Word's half-points. */
const halfPoints = (size: unknown): number | undefined => {
    const match = /^([\d.]+)(pt|px)$/.exec(String(size ?? ''));
    if (!match) return undefined;
    return Math.round(Number(match[1]) * (match[2] === 'px' ? 0.75 : 1) * 2);
};

/** Images are fetched (they're in Drive, signed in) and sized to fit the page width. */
export type ImageLoader = (src: string) => Promise<{ data: ArrayBuffer; width: number; height: number; type: 'png' | 'jpg' | 'gif' | 'bmp' } | null>;

export const browserImages: ImageLoader = async (src) => {
    try {
        const response = await fetch(src, { credentials: 'same-origin' });
        if (!response.ok) return null;
        const blob = await response.blob();
        const type = blob.type === 'image/png' ? 'png' : blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/gif' ? 'gif' : null;
        if (!type) return null;
        const bitmap = await createImageBitmap(blob);
        const scale = Math.min(1, 600 / bitmap.width);
        return { data: await blob.arrayBuffer(), width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale), type };
    } catch {
        return null;
    }
};

function runs(nodes: JSONContent[] = []): ParagraphChild[] {
    const children: ParagraphChild[] = [];
    for (const node of nodes) {
        if (node.type === 'hardBreak') {
            children.push(new TextRun({ text: '', break: 1 }));
            continue;
        }
        if (node.type === 'inlineMath') {
            children.push(new TextRun({ text: String(node.attrs?.latex ?? ''), font: 'Cambria Math' }));
            continue;
        }
        if (node.type !== 'text' || !node.text) continue;
        const marks = node.marks ?? [];
        // A suggested deletion isn't in the document yet.
        if (marks.some((mark) => mark.type === 'deletion')) continue;
        const has = (type: string) => marks.some((mark) => mark.type === type);
        const style = marks.find((mark) => mark.type === 'textStyle')?.attrs ?? {};
        const highlight = marks.find((mark) => mark.type === 'highlight');
        const run = new TextRun({
            text: node.text,
            bold: has('bold') || undefined,
            italics: has('italic') || undefined,
            underline: has('underline') ? {} : undefined,
            strike: has('strike') || undefined,
            superScript: has('superscript') || undefined,
            subScript: has('subscript') || undefined,
            color: hex(style.color),
            font: has('code')
                ? 'Courier New'
                : typeof style.fontFamily === 'string'
                  ? style.fontFamily.split(',')[0].replace(/["']/g, '')
                  : undefined,
            size: halfPoints(style.fontSize),
            shading: highlight ? { type: ShadingType.CLEAR, fill: hex(highlight.attrs?.color) ?? 'FFFF00', color: 'auto' } : undefined,
        });
        const link = marks.find((mark: Mark) => mark.type === 'link')?.attrs?.href;
        children.push(
            typeof link === 'string' && /^(https?:|mailto:)/i.test(link)
                ? new ExternalHyperlink({ link, children: [run] })
                : // A link to a heading or bookmark: Word's internal hyperlink to its bookmark.
                  typeof link === 'string' && /^#[\w-]+$/.test(link)
                  ? new InternalHyperlink({ anchor: link.slice(1), children: [run] })
                  : run,
        );
    }
    return children;
}

/** Header and footer lines: left, centre and right parts on tab stops, with the page number where it was put. */
function section(json: JSONContent) {
    const setup = readSetup((json as JSONContent & { page?: unknown }).page);
    const boxes = marginBoxes(setup);
    const [width] = paperMm(setup);
    const textWidth = Math.round(((width / 10 - setup.margins.left - setup.margins.right) * 1440) / 2.54);
    const line = (edge: 'top' | 'bottom', numbers: boolean) => {
        const parts = (['left', 'center', 'right'] as const).map((side) => {
            const box = boxes[edge][side];
            const runs = [box.text, box.text && box.number && numbers ? '  ' : '']
                .filter(Boolean)
                .map((text) => new TextRun({ text, size: 18, color: '444444' }));
            return box.number && numbers ? [...runs, new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '444444' })] : runs;
        });
        if (!parts.some((part) => part.length)) return null;
        return new Paragraph({
            tabStops: [
                { type: TabStopType.CENTER, position: Math.round(textWidth / 2) },
                { type: TabStopType.RIGHT, position: textWidth },
            ],
            children: [...parts[0], new TextRun({ children: [new Tab()] }), ...parts[1], new TextRun({ children: [new Tab()] }), ...parts[2]],
        });
    };
    const wrap = (edge: 'top' | 'bottom', numbers: boolean) => {
        const paragraph = line(edge, numbers);
        if (!paragraph) return undefined;
        return edge === 'top' ? new Header({ children: [paragraph] }) : new Footer({ children: [paragraph] });
    };
    // No number on the first page: Word's "different first page".
    const firstDiffers = setup.pageNumbers !== 'none' && !setup.numberFirstPage;
    const edges = (edge: 'top' | 'bottom') => ({
        default: wrap(edge, true),
        ...(firstDiffers ? { first: wrap(edge, false) ?? (edge === 'top' ? new Header({ children: [] }) : new Footer({ children: [] })) } : {}),
    });
    return {
        properties: { page: pageProperties(setup), titlePage: firstDiffers },
        headers: edges('top'),
        footers: edges('bottom'),
    };
}

/** The document's page setup in Word's units: twentieths of a point (1440 to the inch). */
function pageProperties(setup: PageSetup) {
    // Word takes the portrait size and turns it for landscape itself.
    const [width, height] = setup.orientation === 'landscape' ? paperMm(setup).reverse() : paperMm(setup);
    const twips = (cm: number) => Math.round((cm * 1440) / 2.54);
    return {
        size: {
            width: twips(width / 10),
            height: twips(height / 10),
            orientation: setup.orientation === 'landscape' ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
        },
        margin: {
            top: twips(setup.margins.top),
            bottom: twips(setup.margins.bottom),
            left: twips(setup.margins.left),
            right: twips(setup.margins.right),
        },
    };
}

/** The document as a .docx file. */
export async function buildDocx(json: JSONContent, title: string, images: ImageLoader = browserImages): Promise<Blob> {
    let lists = 0;
    // Word's own footnotes, numbered from 1 in the order they appear.
    const notes = footnotesIn(json);
    const footnoteNumber = (id: unknown) => notes.findIndex((note) => note.id === String(id)) + 1;
    const paragraph = async (node: JSONContent, extra: Record<string, unknown> = {}): Promise<Paragraph> => {
        const align = ALIGN[node.attrs?.textAlign as keyof typeof ALIGN];
        const children: ParagraphChild[] = [];
        for (const child of node.content ?? []) {
            if (child.type === 'image' && typeof child.attrs?.src === 'string') {
                const image = await images(child.attrs.src);
                // A resized image keeps the size it was given in the document.
                const width = Number(child.attrs.width) > 0 ? Math.min(600, Number(child.attrs.width)) : image?.width;
                if (image && width)
                    children.push(
                        new ImageRun({
                            type: image.type,
                            data: image.data,
                            transformation: { width, height: Math.round((image.height / image.width) * width) },
                            // Alt text, for screen readers in Word too.
                            ...(child.attrs.alt
                                ? { altText: { name: 'Picture', title: String(child.attrs.alt), description: String(child.attrs.alt) } }
                                : {}),
                        }),
                    );
            } else if (child.type === 'footnote') {
                children.push(new FootnoteReferenceRun(footnoteNumber(child.attrs?.id)));
            } else if (child.type === 'bookmark' && child.attrs?.id) {
                children.push(new Bookmark({ id: String(child.attrs.id), children: [] }));
            } else children.push(...runs([child]));
        }
        // A heading with an id is a bookmark too, so links can point at it.
        if (node.type === 'heading' && typeof node.attrs?.id === 'string')
            children.splice(0, children.length, new Bookmark({ id: node.attrs.id, children: [...children] as TextRun[] }));
        // Space before and after, in points (Word counts twentieths of a point).
        const before = node.attrs?.spaceBefore;
        const after = node.attrs?.spaceAfter;
        const spacing =
            before != null || after != null
                ? { spacing: { ...(before != null ? { before: before * 20 } : {}), ...(after != null ? { after: after * 20 } : {}) } }
                : {};
        return new Paragraph({ alignment: align, children, ...spacing, ...extra });
    };

    const blocks = async (
        nodes: JSONContent[] = [],
        list?: { reference: string; level: number; instance: number },
    ): Promise<(Paragraph | Table)[]> => {
        const out: (Paragraph | Table)[] = [];
        for (const node of nodes) {
            switch (node.type) {
                case 'paragraph':
                    out.push(
                        await paragraph(node, {
                            ...(list ? { numbering: list } : {}),
                            // Word's own Title and Subtitle styles.
                            ...(node.attrs?.paragraphStyle === 'title' ? { heading: HeadingLevel.TITLE } : {}),
                            ...(node.attrs?.paragraphStyle === 'subtitle' ? { style: 'Subtitle' } : {}),
                        }),
                    );
                    break;
                case 'heading':
                    out.push(await paragraph(node, { heading: HEADINGS[Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1))) - 1] }));
                    break;
                case 'bulletList':
                case 'orderedList':
                case 'taskList': {
                    const reference = node.type === 'orderedList' ? 'numbers' : 'bullets';
                    const level = list ? Math.min(5, list.level + 1) : 0;
                    const instance = node.type === 'orderedList' && !list ? ++lists : (list?.instance ?? 0);
                    for (const item of node.content ?? []) {
                        const [first, ...rest] = item.content ?? [];
                        if (node.type === 'taskList' && first?.type === 'paragraph') {
                            first.content = [{ type: 'text', text: item.attrs?.checked ? '☑ ' : '☐ ' }, ...(first.content ?? [])];
                        }
                        out.push(...(await blocks(first ? [first] : [], { reference, level, instance })));
                        out.push(...(await blocks(rest, { reference, level, instance })));
                    }
                    break;
                }
                case 'blockquote':
                    out.push(...(await blocks(node.content, list)));
                    break;
                case 'codeBlock':
                    out.push(
                        new Paragraph({ children: (node.content ?? []).map((text) => new TextRun({ text: text.text ?? '', font: 'Courier New' })) }),
                    );
                    break;
                case 'horizontalRule':
                    out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'auto', space: 1 } } }));
                    break;
                case 'pageBreak':
                    out.push(new Paragraph({ children: [new PageBreak()] }));
                    break;
                case 'blockMath':
                    out.push(
                        new Paragraph({
                            alignment: AlignmentType.CENTER,
                            children: [new TextRun({ text: String(node.attrs?.latex ?? ''), font: 'Cambria Math' })],
                        }),
                    );
                    break;
                case 'tableOfContents':
                    for (const heading of headingsOf(json))
                        out.push(new Paragraph({ indent: { left: 360 * (heading.level - 1) }, children: [new TextRun(heading.text)] }));
                    break;
                case 'image':
                    out.push(await paragraph({ type: 'paragraph', content: [node] }));
                    break;
                case 'table':
                    out.push(
                        new Table({
                            width: { size: 100, type: WidthType.PERCENTAGE },
                            rows: await Promise.all(
                                (node.content ?? []).map(
                                    async (row) =>
                                        new TableRow({
                                            children: await Promise.all(
                                                (row.content ?? []).map(async (cell) => {
                                                    const inside = await blocks(cell.content);
                                                    return new TableCell({
                                                        columnSpan: (cell.attrs?.colspan ?? 1) > 1 ? cell.attrs?.colspan : undefined,
                                                        rowSpan: (cell.attrs?.rowspan ?? 1) > 1 ? cell.attrs?.rowspan : undefined,
                                                        children: inside.length ? inside : [new Paragraph('')],
                                                    });
                                                }),
                                            ),
                                        }),
                                ),
                            ),
                        }),
                    );
                    break;
                default:
                    if (node.content) out.push(...(await blocks(node.content, list)));
            }
        }
        return out;
    };

    const levels = (format: 'bullet' | 'decimal') =>
        Array.from({ length: 6 }, (_, level) => ({
            level,
            format: format === 'bullet' ? LevelFormat.BULLET : LevelFormat.DECIMAL,
            text: format === 'bullet' ? ['•', '◦', '▪'][level % 3] : `%${level + 1}.`,
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
        }));

    const document = new Document({
        title,
        creator: 'MegaWerk Docs',
        numbering: {
            config: [
                { reference: 'bullets', levels: levels('bullet') },
                { reference: 'numbers', levels: levels('decimal') },
            ],
        },
        footnotes: Object.fromEntries(notes.map((note, index) => [index + 1, { children: [new Paragraph(note.text)] }])),
        sections: [{ ...section(json), children: await blocks(json.content) }],
    });
    return Packer.toBlob(document);
}

/** A .docx as HTML for the editor, with its images handed to `upload` (which returns where each is kept). */
export async function readDocx(
    file: ArrayBuffer,
    upload: (image: Blob, type: string) => Promise<string | null>,
): Promise<{ html: string; warnings: number }> {
    const mammoth = await import('mammoth');
    const result = await mammoth.convertToHtml(
        // The browser build takes an ArrayBuffer; under Node (tests) it wants a Buffer.
        typeof Buffer !== 'undefined' ? { buffer: Buffer.from(file) } : { arrayBuffer: file },
        {
            // Word's Title and Subtitle become Docs' own.
            styleMap: ["p[style-name='Title'] => p.doc-title:fresh", "p[style-name='Subtitle'] => p.doc-subtitle:fresh"],
            convertImage: mammoth.images.imgElement(async (image) => {
                const bytes = await image.readAsArrayBuffer();
                const src = await upload(new Blob([bytes], { type: image.contentType }), image.contentType);
                return src ? { src } : { src: '' };
            }),
        },
    );
    return { html: result.value, warnings: result.messages.filter((message) => message.type === 'warning').length };
}

/** The document as Markdown. */
export function toMarkdown(json: JSONContent): string {
    const notes = footnotesIn(json);
    const inline = (nodes: JSONContent[] = []) =>
        nodes
            .map((node) => {
                if (node.type === 'hardBreak') return '  \n';
                if (node.type === 'footnote') return `[^${notes.findIndex((note) => note.id === node.attrs?.id) + 1}]`;
                if (node.type === 'inlineMath') return `$${node.attrs?.latex ?? ''}$`;
                if (node.type === 'image') return `![${node.attrs?.alt ?? ''}](${node.attrs?.src ?? ''})`;
                if (node.type !== 'text') return '';
                const marks = node.marks ?? [];
                if (marks.some((mark) => mark.type === 'deletion')) return '';
                let text = (node.text ?? '').replace(/([*_`[\]\\])/g, '\\$1');
                const has = (type: string) => marks.some((mark) => mark.type === type);
                if (has('code')) text = `\`${node.text}\``;
                if (has('bold')) text = `**${text}**`;
                if (has('italic')) text = `*${text}*`;
                if (has('strike')) text = `~~${text}~~`;
                const link = marks.find((mark) => mark.type === 'link')?.attrs?.href;
                return link ? `[${text}](${link})` : text;
            })
            .join('');
    const blocks = (nodes: JSONContent[] = [], indent = ''): string[] =>
        nodes.flatMap((node): string[] => {
            switch (node.type) {
                case 'heading':
                    return [`${'#'.repeat(Number(node.attrs?.level ?? 1))} ${inline(node.content)}`];
                case 'paragraph':
                    return [indent + inline(node.content)];
                case 'bulletList':
                case 'orderedList':
                case 'taskList':
                    return [
                        (node.content ?? [])
                            .map((item, index) => {
                                const [first, ...rest] = item.content ?? [];
                                const marker =
                                    node.type === 'orderedList'
                                        ? `${index + 1}.`
                                        : node.type === 'taskList'
                                          ? `- [${item.attrs?.checked ? 'x' : ' '}]`
                                          : '-';
                                return [`${indent}${marker} ${inline(first?.content)}`, ...blocks(rest, indent + '   ')].join('\n');
                            })
                            .join('\n'),
                    ];
                case 'blockquote':
                    return blocks(node.content).map((line) => `> ${line}`);
                case 'codeBlock':
                    return ['```' + (node.attrs?.language ?? '') + '\n' + (node.content ?? []).map((text) => text.text).join('') + '\n```'];
                case 'horizontalRule':
                    return ['---'];
                case 'pageBreak':
                    return ['<div style="page-break-after: always"></div>'];
                case 'blockMath':
                    return [`$$\n${node.attrs?.latex ?? ''}\n$$`];
                case 'tableOfContents':
                    return [
                        headingsOf(json)
                            .map((heading) => `${'   '.repeat(heading.level - 1)}- ${heading.text}`)
                            .join('\n'),
                    ];
                case 'table': {
                    const rows = (node.content ?? []).map((row) =>
                        (row.content ?? []).map((cell) => blocks(cell.content).join(' ').replace(/\|/g, '\\|')),
                    );
                    if (!rows.length) return [];
                    return [
                        [
                            `| ${rows[0].join(' | ')} |`,
                            `| ${rows[0].map(() => '---').join(' | ')} |`,
                            ...rows.slice(1).map((row) => `| ${row.join(' | ')} |`),
                        ].join('\n'),
                    ];
                }
                default:
                    return node.content ? blocks(node.content, indent) : [];
            }
        });
    const definitions = notes.map((note, index) => `[^${index + 1}]: ${note.text}`).join('\n');
    return blocks(json.content).join('\n\n') + '\n' + (definitions ? `\n${definitions}\n` : '');
}

const IMAGE_EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

/** Open a Word file from Drive in Docs: returns the document to go to. */
export async function openWordFile(itemId: string): Promise<{ url: string; warnings: number }> {
    const { postJson, putFile, requestJson } = await import('@/lib/drive');
    const created = await postJson<{ existing: boolean; url: string; id?: string; version?: number; file?: string }>(route('docs.import', itemId));
    if (created.existing) return { url: created.url, warnings: 0 };

    const file = await (await fetch(created.file!, { credentials: 'same-origin' })).arrayBuffer();
    let images = 0;
    const { html, warnings } = await readDocx(file, async (image, type) => {
        const extension = IMAGE_EXTENSIONS[type];
        if (!extension) return null;
        const name = `image-${++images}.${extension}`;
        const { id, upload_url, src } = await postJson<{ id: string; upload_url: string; src: string }>(route('docs.images.store', created.id!), {
            name,
            size: image.size,
            mime_type: type,
        });
        await putFile(upload_url, new File([image], name, { type }), () => {});
        await postJson(route('drive.uploads.complete', id));
        return src;
    });
    const content = await htmlToContent(html.replace(/<img src=""[^>]*>/g, ''));
    await requestJson('PUT', route('docs.update', created.id!), { content, version: created.version });
    return { url: created.url, warnings };
}

/**
 * HTML into the editor's JSON. Parsed as an inert document (nothing in it loads or runs), then by
 * ProseMirror with the document schema, which keeps the spaces between differently formatted words
 * (TipTap's generateJSON trims them).
 */
export async function htmlToContent(html: string): Promise<JSONContent> {
    const [{ getSchema }, { DOMParser: SchemaParser }, { createExtensions }] = await Promise.all([
        import('@tiptap/core'),
        import('@tiptap/pm/model'),
        import('@/lib/docs/editor'),
    ]);
    const inert = new window.DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html');
    return SchemaParser.fromSchema(getSchema(createExtensions())).parse(inert.body).toJSON() as JSONContent;
}
