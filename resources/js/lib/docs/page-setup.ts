import { mergeAttributes, Node } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import type * as Y from 'yjs';

/** File → Page setup: paper, orientation, margins and page colour, kept with the document. */
export interface PageSetup {
    size: PaperSize;
    orientation: 'portrait' | 'landscape';
    /** Centimetres. */
    margins: { top: number; bottom: number; left: number; right: number };
    color: string;
    /** Insert → Headers & footers: a line of text at the top and bottom of every page. */
    header: string;
    headerAlign: Align;
    footer: string;
    footerAlign: Align;
    /** Insert → Page numbers: where they go, and whether the first page shows one. */
    pageNumbers: 'none' | 'header' | 'footer';
    numbersAlign: Align;
    numberFirstPage: boolean;
}

export type Align = 'left' | 'center' | 'right';
const ALIGNS: Align[] = ['left', 'center', 'right'];

export type PaperSize = 'a4' | 'letter' | 'legal' | 'a3' | 'a5' | 'tabloid' | 'executive' | 'b5';

/** Width × height in millimetres, portrait. */
export const PAPER: Record<PaperSize, { name: string; mm: [number, number] }> = {
    letter: { name: 'Letter (21.6 cm x 27.9 cm)', mm: [215.9, 279.4] },
    tabloid: { name: 'Tabloid (27.9 cm x 43.2 cm)', mm: [279.4, 431.8] },
    legal: { name: 'Legal (21.6 cm x 35.6 cm)', mm: [215.9, 355.6] },
    executive: { name: 'Executive (18.4 cm x 26.7 cm)', mm: [184.2, 266.7] },
    a3: { name: 'A3 (29.7 cm x 42 cm)', mm: [297, 420] },
    a4: { name: 'A4 (21 cm x 29.7 cm)', mm: [210, 297] },
    a5: { name: 'A5 (14.8 cm x 21 cm)', mm: [148, 210] },
    b5: { name: 'B5 (17.6 cm x 25 cm)', mm: [176, 250] },
};

export const DEFAULT_SETUP: PageSetup = {
    size: 'a4',
    orientation: 'portrait',
    margins: { top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 },
    color: '#ffffff',
    header: '',
    headerAlign: 'left',
    footer: '',
    footerAlign: 'left',
    pageNumbers: 'none',
    numbersAlign: 'right',
    numberFirstPage: true,
};

const clampMargin = (value: unknown, fallback: number) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(10, Math.max(0, Math.round(number * 100) / 100)) : fallback;
};

/** A page setup from stored JSON (or nothing), with anything missing or odd set to the default. */
export function readSetup(value: unknown): PageSetup {
    const raw = (value && typeof value === 'object' ? value : {}) as Partial<PageSetup> & { margins?: Partial<PageSetup['margins']> };
    const margins: Partial<PageSetup['margins']> = raw.margins ?? {};
    return {
        size: raw.size && raw.size in PAPER ? raw.size : DEFAULT_SETUP.size,
        orientation: raw.orientation === 'landscape' ? 'landscape' : 'portrait',
        margins: {
            top: clampMargin(margins.top, DEFAULT_SETUP.margins.top),
            bottom: clampMargin(margins.bottom, DEFAULT_SETUP.margins.bottom),
            left: clampMargin(margins.left, DEFAULT_SETUP.margins.left),
            right: clampMargin(margins.right, DEFAULT_SETUP.margins.right),
        },
        color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : DEFAULT_SETUP.color,
        header: typeof raw.header === 'string' ? raw.header.slice(0, 500) : '',
        headerAlign: align(raw.headerAlign, 'left'),
        footer: typeof raw.footer === 'string' ? raw.footer.slice(0, 500) : '',
        footerAlign: align(raw.footerAlign, 'left'),
        pageNumbers: raw.pageNumbers === 'header' || raw.pageNumbers === 'footer' ? raw.pageNumbers : 'none',
        numbersAlign: align(raw.numbersAlign, 'right'),
        numberFirstPage: raw.numberFirstPage !== false,
    };
}

const align = (value: unknown, fallback: Align): Align => (ALIGNS.includes(value as Align) ? (value as Align) : fallback);

/** What goes in each of the six boxes around the page: header and footer text, and the page number. */
export function marginBoxes(setup: PageSetup): {
    top: Record<Align, { text: string; number: boolean }>;
    bottom: Record<Align, { text: string; number: boolean }>;
} {
    const empty = () => ({ left: { text: '', number: false }, center: { text: '', number: false }, right: { text: '', number: false } });
    const boxes = { top: empty(), bottom: empty() };
    if (setup.header.trim()) boxes.top[setup.headerAlign].text = setup.header.trim();
    if (setup.footer.trim()) boxes.bottom[setup.footerAlign].text = setup.footer.trim();
    if (setup.pageNumbers !== 'none') boxes[setup.pageNumbers === 'header' ? 'top' : 'bottom'][setup.numbersAlign].number = true;
    return boxes;
}

/** A CSS string literal. */
const cssString = (text: string) =>
    `"${text
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/[\r\n]+/g, ' ')
        .replace(/</g, '\\3C ')}"`;

export const isDefault = (setup: PageSetup) => JSON.stringify(setup) === JSON.stringify(DEFAULT_SETUP);

/** The paper's width and height in millimetres, turned for landscape. */
export function paperMm(setup: PageSetup): [number, number] {
    const [width, height] = PAPER[setup.size].mm;
    return setup.orientation === 'landscape' ? [height, width] : [width, height];
}

/** CSS variables for the page on screen (see .doc-page in app.css). */
export function pageStyle(setup: PageSetup): Record<string, string> {
    const [width, height] = paperMm(setup);
    const { top, bottom, left, right } = setup.margins;
    return {
        '--page-width': `${width}mm`,
        '--page-height': `${height}mm`,
        '--page-margin-top': `${top}cm`,
        '--page-margin-bottom': `${bottom}cm`,
        '--page-margin-left': `${left}cm`,
        '--page-margin-right': `${right}cm`,
        '--page-color': setup.color,
    };
}

/** The @page rule for printing and saving as PDF. */
export function printCss(setup: PageSetup): string {
    const [width, height] = paperMm(setup);
    const { top, bottom, left, right } = setup.margins;
    // Headers, footers and page numbers in the page's margin boxes (Chrome and Edge print them).
    const boxes = marginBoxes(setup);
    const rules: string[] = [];
    const firstRules: string[] = [];
    (['top', 'bottom'] as const).forEach((edge) =>
        ALIGNS.forEach((side) => {
            const box = boxes[edge][side];
            if (!box.text && !box.number) return;
            const name = `@${edge}-${side === 'center' ? 'center' : side}`;
            const content = [box.text && cssString(box.text), box.text && box.number && '"  "', box.number && 'counter(page)']
                .filter(Boolean)
                .join(' ');
            rules.push(`${name} { content: ${content}; font: 9pt Arial, sans-serif; color: #444; }`);
            if (box.number && !setup.numberFirstPage) firstRules.push(`${name} { content: ${box.text ? cssString(box.text) : 'none'}; }`);
        }),
    );
    return `@page { size: ${width}mm ${height}mm; margin: ${top}cm ${right}cm ${bottom}cm ${left}cm; ${rules.join(' ')} }${
        firstRules.length ? ` @page :first { ${firstRules.join(' ')} }` : ''
    }${
        setup.color.toLowerCase() !== '#ffffff'
            ? ` html, body { background: ${setup.color} !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }`
            : ''
    }`;
}

/** In a shared document the setup lives in the Yjs document, so everyone sees a change at once. */
export const setupMap = (document: Y.Doc) => document.getMap<unknown>('page');

/** A page break: what follows starts on a new page when printed or downloaded. Ctrl/⌘+Enter. */
export const PageBreak = Node.create({
    name: 'pageBreak',
    // Ahead of the line break, which also answers to Mod-Enter.
    priority: 200,
    group: 'block',
    atom: true,
    selectable: true,

    parseHTML() {
        return [
            { tag: 'div[data-page-break]' },
            {
                tag: 'div',
                getAttrs: (element) => (/page-break-after:\s*always|break-after:\s*page/i.test(element.getAttribute('style') ?? '') ? null : false),
            },
        ];
    },

    renderHTML({ HTMLAttributes }) {
        return ['div', mergeAttributes(HTMLAttributes, { 'data-page-break': '', class: 'page-break', style: 'break-after: page' })];
    },

    addCommands() {
        return {
            // Typing goes on below the break, on a new line if there's none.
            setPageBreak:
                () =>
                ({ chain }) =>
                    chain()
                        .insertContent({ type: this.name })
                        .command(({ tr, dispatch }) => {
                            const after = tr.selection.to;
                            if (!tr.doc.resolve(after).nodeAfter) tr.insert(after, this.editor.schema.nodes.paragraph.create());
                            if (dispatch) tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1)));
                            return true;
                        })
                        .run(),
        };
    },

    addKeyboardShortcuts() {
        return { 'Mod-Enter': () => this.editor.commands.setPageBreak() };
    },
});

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        pageBreak: { setPageBreak: () => ReturnType };
    }
}
