import { AnchorLinks, Bookmark, HeadingIds } from '@/lib/docs/anchors';
import { Footnote } from '@/lib/docs/footnotes';
import { DocImage } from '@/lib/docs/image';
import { Indent } from '@/lib/docs/indent';
import { PageBreak } from '@/lib/docs/page-setup';
import { LineSpacing } from '@/lib/docs/paragraph';
import { Search } from '@/lib/docs/search';
import { SuggestMode, suggestionMarks } from '@/lib/docs/suggestions';
import { TableOfContents } from '@/lib/docs/table-of-contents';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { Document } from '@tiptap/extension-document';
import { Highlight } from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Mathematics } from '@tiptap/extension-mathematics';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { TableKit } from '@tiptap/extension-table';
import { TextAlign } from '@tiptap/extension-text-align';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { CharacterCount } from '@tiptap/extensions';
import { StarterKit } from '@tiptap/starter-kit';
import { common, createLowlight } from 'lowlight';

/**
 * The editor's extensions, which also define the document schema. The
 * collaboration server (collab/server.ts) builds its schema from this list too.
 * With collaboration on, undo history comes from Yjs instead of StarterKit.
 */
export const createExtensions = ({
    collaborative = false,
    onEquation,
}: {
    collaborative?: boolean;
    /** Clicking an equation: edit its LaTeX. */
    onEquation?: (latex: string, pos: number, kind: 'inline' | 'block') => void;
} = {}) => [
    StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
        undoRedo: collaborative ? false : undefined,
        document: false,
        // Code blocks come with syntax highlighting below (lowlight, MIT; highlight.js, BSD-3).
        codeBlock: false,
    }),
    CodeBlockLowlight.configure({ lowlight: createLowlight(common) }),
    // Paragraphs can carry suggestion marks, for suggested new or deleted paragraphs.
    Document.extend({ marks: 'insertion modification deletion' }),
    ...suggestionMarks,
    SuggestMode,
    TextStyleKit.configure({ lineHeight: false }),
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Subscript,
    Superscript,
    // Drag the corners to resize; the shape is kept.
    DocImage.configure({ resize: { enabled: true, alwaysPreserveAspectRatio: true, minWidth: 40, minHeight: 40 } }),
    Mathematics.configure({
        katexOptions: { throwOnError: false },
        inlineOptions: { onClick: (node, pos) => onEquation?.(node.attrs.latex, pos, 'inline') },
        blockOptions: { onClick: (node, pos) => onEquation?.(node.attrs.latex, pos, 'block') },
    }),
    TableOfContents,
    PageBreak,
    HeadingIds,
    Bookmark,
    Footnote,
    AnchorLinks,
    TableKit.configure({ table: { resizable: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    CharacterCount,
    Indent,
    LineSpacing,
    Search,
];
