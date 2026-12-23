import { DEFAULT_FONT_SIZE, fontSizes } from '@/lib/docs/constants';
import { Extension, type Editor } from '@tiptap/core';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        lineSpacing: {
            setLineSpacing: (value: string) => ReturnType;
            /** Space before and after paragraphs, in points; null goes back to the style's own. */
            setParagraphSpacing: (spacing: { before?: number | null; after?: number | null }) => ReturnType;
            /** Normal text, Title, Subtitle or a heading level. */
            setTextStyle: (style: TextStyleName) => ReturnType;
        };
    }
}

export type TextStyleName = 'normal' | 'title' | 'subtitle' | 1 | 2 | 3 | 4;

const points = (value: string) => {
    const number = parseFloat(value);
    return Number.isFinite(number) ? (value.endsWith('px') ? Math.round(number * 0.75) : number) : null;
};

const TYPES = ['paragraph', 'heading'];

/** Line spacing per paragraph (the TextStyle variant only applies to spans of text). */
export const LineSpacing = Extension.create({
    name: 'lineSpacing',
    // Ahead of Paragraph's own ⌘⌥0, which would leave a Title or Subtitle as it is.
    priority: 1001,

    addKeyboardShortcuts() {
        return { 'Mod-Alt-0': () => this.editor.commands.setTextStyle('normal') };
    },

    addGlobalAttributes() {
        return [
            {
                types: TYPES,
                attributes: {
                    lineSpacing: {
                        default: null,
                        parseHTML: (element) => element.style.lineHeight || null,
                        renderHTML: (attributes) => (attributes.lineSpacing ? { style: `line-height: ${attributes.lineSpacing}` } : {}),
                    },
                    spaceBefore: {
                        default: null,
                        parseHTML: (element) => (element.style.marginTop ? points(element.style.marginTop) : null),
                        renderHTML: (attributes) => (attributes.spaceBefore != null ? { style: `margin-top: ${attributes.spaceBefore}pt` } : {}),
                    },
                    spaceAfter: {
                        default: null,
                        parseHTML: (element) => (element.style.marginBottom ? points(element.style.marginBottom) : null),
                        renderHTML: (attributes) => (attributes.spaceAfter != null ? { style: `margin-bottom: ${attributes.spaceAfter}pt` } : {}),
                    },
                },
            },
            {
                // Title and Subtitle are paragraphs with a style of their own.
                types: ['paragraph'],
                attributes: {
                    paragraphStyle: {
                        default: null,
                        // Enter after a Title goes on in Normal text.
                        keepOnSplit: false,
                        parseHTML: (element) =>
                            element.getAttribute('data-paragraph-style') ||
                            (element.classList.contains('doc-title') ? 'title' : element.classList.contains('doc-subtitle') ? 'subtitle' : null),
                        renderHTML: (attributes) =>
                            attributes.paragraphStyle
                                ? { 'data-paragraph-style': attributes.paragraphStyle, class: `doc-${attributes.paragraphStyle}` }
                                : {},
                    },
                },
            },
        ];
    },

    addCommands() {
        return {
            setLineSpacing:
                (value) =>
                ({ commands }) =>
                    TYPES.map((type) => commands.updateAttributes(type, { lineSpacing: value })).some(Boolean),
            setParagraphSpacing:
                ({ before, after }) =>
                ({ commands }) => {
                    const change = {
                        ...(before !== undefined ? { spaceBefore: before } : {}),
                        ...(after !== undefined ? { spaceAfter: after } : {}),
                    };
                    return TYPES.map((type) => commands.updateAttributes(type, change)).some(Boolean);
                },
            setTextStyle:
                (style) =>
                ({ chain }) =>
                    typeof style === 'number'
                        ? chain().setHeading({ level: style }).run()
                        : chain()
                              .setParagraph()
                              .updateAttributes('paragraph', { paragraphStyle: style === 'normal' ? null : style })
                              .run(),
        };
    },
});

/** Point sizes the heading styles render at (see .doc-content in app.css). */
const HEADING_SIZES: Record<number, number> = { 1: 20, 2: 16, 3: 14, 4: 12 };

/** The style of the paragraph at the cursor. */
export function currentTextStyle(editor: Editor): TextStyleName {
    const level = [1, 2, 3, 4].find((level) => editor.isActive('heading', { level }));
    if (level) return level as TextStyleName;
    const style = editor.getAttributes('paragraph').paragraphStyle;
    return style === 'title' || style === 'subtitle' ? style : 'normal';
}

export function currentFontSize(editor: Editor): number {
    const explicit = parseFloat(editor.getAttributes('textStyle').fontSize);
    if (explicit) return explicit;
    const style = editor.getAttributes('paragraph').paragraphStyle;
    if (style === 'title') return 26;
    if (style === 'subtitle') return 15;

    const level = [1, 2, 3, 4].find((level) => editor.isActive('heading', { level }));
    return level ? HEADING_SIZES[level] : DEFAULT_FONT_SIZE;
}

/** Step to the next preset size up or down, for the − and + buttons. */
export function stepFontSize(editor: Editor, direction: 1 | -1): boolean {
    const size = currentFontSize(editor);
    const next =
        direction > 0
            ? (fontSizes.find((preset) => preset > size) ?? size + 1)
            : ([...fontSizes].reverse().find((preset) => preset < size) ?? size - 1);

    return editor
        .chain()
        .focus()
        .setFontSize(`${Math.min(400, Math.max(1, next))}pt`)
        .run();
}

/** Keyboard shortcuts people expect in a word processor that TipTap doesn't ship. */
interface ShortcutOptions {
    onComment: () => void;
    onToggleSuggesting: () => void;
    onHistory: () => void;
    onLink: () => void;
    onFind: () => void;
    onWordCount: () => void;
    onShortcuts: () => void;
}

export const Shortcuts = Extension.create<ShortcutOptions>({
    name: 'docsShortcuts',

    addOptions() {
        return {
            onComment: () => {},
            onToggleSuggesting: () => {},
            onHistory: () => {},
            onLink: () => {},
            onFind: () => {},
            onWordCount: () => {},
            onShortcuts: () => {},
        };
    },

    addKeyboardShortcuts() {
        return {
            'Mod-k': () => (this.options.onLink(), true),
            'Mod-Alt-m': () => (this.options.onComment(), true),
            'Mod-Alt-Shift-x': () => (this.options.onToggleSuggesting(), true),
            'Mod-Alt-Shift-h': () => (this.options.onHistory(), true),
            'Mod-h': () => (this.options.onFind(), true),
            'Mod-f': () => (this.options.onFind(), true),
            'Mod-Shift-c': () => (this.options.onWordCount(), true),
            'Mod-/': () => (this.options.onShortcuts(), true),
            'Mod-Shift-x': () => this.editor.commands.toggleStrike(),
            'Mod-\\': () => this.editor.chain().unsetAllMarks().clearNodes().run(),
            'Mod-Shift-.': () => stepFontSize(this.editor, 1),
            'Mod-Shift-,': () => stepFontSize(this.editor, -1),
        };
    },
});
