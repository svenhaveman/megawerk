import { SlideView } from '@/components/slides/slide-view';
import { type PresentationJSON, type ShapeKind, type SlideElement, slideNumber } from '@/lib/slides/model';
import { bounds } from '@/lib/slides/operations';
import { plainText } from '@/lib/slides/text';
import { textDefaults, type Theme, themeByKey } from '@/lib/slides/themes';
import { type JSONContent } from '@tiptap/core';
import type PptxGenJS from 'pptxgenjs';
import { renderToStaticMarkup } from 'react-dom/server';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** Print, or save as PDF from the print dialog: one slide per 16:9 page. */
export function printPresentation(json: PresentationJSON, title: string): void {
    const theme = themeByKey(json.theme);
    const styles = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((node) => node.outerHTML).join('');
    const slides = json.slides
        .map((slide, index) => [slide, slideNumber(json, index)] as const)
        .filter(([slide]) => !slide.hidden)
        .map(([slide, number]) => `<section>${renderToStaticMarkup(<SlideView slide={slide} theme={theme} width={960} number={number} />)}</section>`)
        .join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${styles}<style>
@page { size: 10in 5.625in; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
section { width: 960px; height: 540px; overflow: hidden; break-after: page; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body>${slides}</body></html>`;

    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(frame);
    const view = frame.contentWindow!;
    view.document.open();
    view.document.write(html);
    view.document.close();
    // Wait for images and fonts, so every slide prints complete.
    const ready = Promise.all([...view.document.images].map((image) => image.decode().catch(() => undefined)));
    Promise.all([ready, view.document.fonts?.ready]).then(() =>
        window.setTimeout(() => {
            view.focus();
            view.print();
            window.setTimeout(() => frame.remove(), 1000);
        }, 50),
    );
}

/** File → Download → Plain text: each slide's text, then its notes. */
export function presentationText(json: PresentationJSON): string {
    return json.slides
        .map((slide, index) => {
            const text = slide.elements
                .map((element) => plainText(element.doc))
                .filter(Boolean)
                .join('\n\n');
            const notes = plainText(slide.notes);
            return [`Slide ${index + 1}`, text, notes && `Notes: ${notes}`].filter(Boolean).join('\n\n');
        })
        .join('\n\n\n');
}

const SHAPE_TYPES: Record<ShapeKind, string> = {
    rect: 'rect',
    roundRect: 'roundRect',
    ellipse: 'ellipse',
    triangle: 'triangle',
    rightTriangle: 'rtTriangle',
    diamond: 'diamond',
    parallelogram: 'parallelogram',
    trapezoid: 'trapezoid',
    pentagon: 'pentagon',
    hexagon: 'hexagon',
    octagon: 'octagon',
    star: 'star5',
    arrowRight: 'rightArrow',
    arrowLeft: 'leftArrow',
    arrowUp: 'upArrow',
    arrowDown: 'downArrow',
    chevron: 'chevron',
    plus: 'plus',
    heart: 'heart',
    callout: 'wedgeRectCallout',
};

const inches = (px: number) => px / 96;
const hex = (color: string | null | undefined) => (color ?? '#000000').replace('#', '').slice(0, 6).toUpperCase();
const DASH = { solid: 'solid', dash: 'dash', dot: 'sysDot' } as const;

/** A CSS size from the text style ("24pt", "18px") in points. */
const points = (size: unknown): number | undefined => {
    const match = /^([\d.]+)(pt|px)?$/.exec(String(size ?? ''));
    if (!match) return undefined;
    return match[2] === 'px' ? Number(match[1]) * 0.75 : Number(match[1]);
};

type Run = PptxGenJS.TextProps;

/** Rich text as PowerPoint runs: marks become run options, list items bullets. */
export function textRuns(doc: JSONContent | null | undefined): Run[] {
    const runs: Run[] = [];
    const paragraph = (block: JSONContent, list: { ordered: boolean; level: number } | null) => {
        const align = block.attrs?.textAlign ?? undefined;
        const shared: PptxGenJS.TextPropsOptions = {
            ...(align ? { align } : {}),
            ...(list ? { bullet: list.ordered ? { type: 'number' } : true, indentLevel: list.level } : {}),
        };
        const pieces = (block.content ?? []).filter((node) => node.type === 'text' || node.type === 'hardBreak');
        if (!pieces.length) runs.push({ text: '', options: { ...shared, breakLine: true } });
        pieces.forEach((node, index) => {
            const options: PptxGenJS.TextPropsOptions = { ...shared };
            if (node.type === 'hardBreak') {
                runs.push({ text: '', options: { ...options, softBreakBefore: true } });
                return;
            }
            for (const mark of node.marks ?? []) {
                if (mark.type === 'bold') options.bold = true;
                if (mark.type === 'italic') options.italic = true;
                if (mark.type === 'underline') options.underline = { style: 'sng' };
                if (mark.type === 'strike') options.strike = 'sngStrike';
                if (mark.type === 'superscript') options.superscript = true;
                if (mark.type === 'subscript') options.subscript = true;
                if (mark.type === 'highlight') options.highlight = hex(mark.attrs?.color ?? '#ffff00');
                if (mark.type === 'link' && /^(https?:|mailto:)/i.test(mark.attrs?.href ?? '')) options.hyperlink = { url: mark.attrs!.href };
                if (mark.type === 'textStyle') {
                    if (mark.attrs?.color) options.color = hex(mark.attrs.color);
                    if (mark.attrs?.fontFamily) options.fontFace = String(mark.attrs.fontFamily).split(',')[0].replace(/["']/g, '');
                    if (points(mark.attrs?.fontSize)) options.fontSize = points(mark.attrs?.fontSize);
                }
            }
            if (index === pieces.length - 1) options.breakLine = true;
            runs.push({ text: node.text ?? '', options });
        });
    };
    const walk = (blocks: JSONContent[], list: { ordered: boolean; level: number } | null) => {
        for (const block of blocks) {
            if (block.type === 'paragraph') paragraph(block, list);
            else if (block.type === 'bulletList' || block.type === 'orderedList') {
                const level = list ? list.level + 1 : 1;
                for (const item of block.content ?? []) walk(item.content ?? [], { ordered: block.type === 'orderedList', level });
            }
        }
    };
    walk(doc?.content ?? [], null);
    // The last paragraph needs no break after it.
    if (runs.length) runs[runs.length - 1] = { ...runs[runs.length - 1], options: { ...runs[runs.length - 1].options, breakLine: false } };
    return runs;
}

async function dataUrl(src: string): Promise<string | null> {
    try {
        const response = await fetch(src, { credentials: 'same-origin' });
        if (!response.ok) return null;
        const blob = await response.blob();
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

function textBox(element: SlideElement, theme: Theme): PptxGenJS.TextPropsOptions {
    const defaults = textDefaults(theme, element);
    return {
        fontFace: element.text?.font ?? defaults.font,
        fontSize: element.text?.size ?? 18,
        color: hex(element.text?.color ?? defaults.color),
        align: element.text?.align ?? (element.kind === 'shape' ? 'center' : 'left'),
        valign: element.text?.valign ?? (element.kind === 'shape' ? 'middle' : 'top'),
        margin: [3, 7, 3, 7],
    };
}

/** File → Download → Microsoft PowerPoint. */
export async function downloadPptx(json: PresentationJSON, name: string): Promise<void> {
    const pptx = await buildPptx(json, name);
    await pptx.writeFile({ fileName: `${name || 'Presentation'}.pptx` });
}

/** The presentation as a PowerPoint deck: text stays editable text, shapes stay shapes. */
export async function buildPptx(json: PresentationJSON, name: string): Promise<PptxGenJS> {
    const { default: Pptx } = await import('pptxgenjs');
    const pptx = new Pptx();
    pptx.layout = 'LAYOUT_16x9';
    pptx.title = name;
    const theme = themeByKey(json.theme);

    for (const [index, slide] of json.slides.entries()) {
        const page = pptx.addSlide();
        page.background = { color: hex(slide.background ?? theme.background) };
        // PowerPoint's own slide number field, where the slide shows one.
        if (slideNumber(json, index) !== null)
            page.slideNumber = { x: 9.2, y: 5.2, w: 0.5, h: 0.3, fontSize: 10, color: hex(theme.text), align: 'right' };
        if (slide.hidden) page.hidden = true;
        for (const element of slide.elements) {
            const place = {
                x: inches(element.x),
                y: inches(element.y),
                w: inches(element.w),
                h: inches(element.h),
                rotate: element.rot || undefined,
            };
            const line = element.stroke
                ? { color: hex(element.stroke), width: (element.strokeWidth ?? 2) * 0.75, dashType: DASH[element.dash ?? 'solid'] }
                : undefined;
            if (element.kind === 'line') {
                const box = bounds(element);
                const swap = element.h < 0;
                page.addShape('line' as PptxGenJS.ShapeType, {
                    x: inches(box.left),
                    y: inches(box.top),
                    w: inches(box.right - box.left),
                    h: inches(box.bottom - box.top),
                    flipH: element.w < 0 !== element.h < 0,
                    line: {
                        color: hex(element.stroke ?? theme.text),
                        width: (element.strokeWidth ?? 2) * 0.75,
                        dashType: DASH[element.dash ?? 'solid'],
                        beginArrowType: (swap ? element.arrowEnd : element.arrowStart) ? 'triangle' : undefined,
                        endArrowType: (swap ? element.arrowStart : element.arrowEnd) ? 'triangle' : undefined,
                    },
                });
            } else if (element.kind === 'image' && element.src) {
                const data = await dataUrl(element.src);
                if (data) page.addImage({ data, ...place, flipH: element.flipX, flipV: element.flipY, altText: element.alt });
            } else {
                const shape = element.kind === 'shape' ? (SHAPE_TYPES[element.shape ?? 'rect'] as PptxGenJS.ShapeType) : undefined;
                const fill = element.fill ? { color: hex(element.fill) } : undefined;
                const runs = textRuns(element.doc);
                if (runs.length)
                    page.addText(runs, { ...place, ...textBox(element, theme), shape, fill, line, flipH: element.flipX, flipV: element.flipY });
                else if (shape) page.addShape(shape, { ...place, fill, line, flipH: element.flipX, flipV: element.flipY });
                else if (fill || line) page.addShape('rect' as PptxGenJS.ShapeType, { ...place, fill, line });
            }
        }
        const notes = plainText(slide.notes);
        if (notes) page.addNotes(notes);
    }
    return pptx;
}
