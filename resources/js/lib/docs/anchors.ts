import { type Editor, Extension, mergeAttributes, Node } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        bookmark: {
            /** Insert → Bookmark: a place in the document links can point at. */
            insertBookmark: () => ReturnType;
        };
    }
}

const newId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 10)}`;

/** Headings get an id of their own (kept when their text changes), so links can point at them. */
export const HeadingIds = Extension.create({
    name: 'headingIds',

    addGlobalAttributes() {
        return [
            {
                types: ['heading'],
                attributes: {
                    id: {
                        default: null,
                        keepOnSplit: false,
                        parseHTML: (element) => element.id || null,
                        renderHTML: (attributes) => (attributes.id ? { id: attributes.id } : {}),
                    },
                },
            },
        ];
    },

    addProseMirrorPlugins() {
        return [
            new Plugin({
                key: new PluginKey('headingIds'),
                appendTransaction: (transactions, _old, state) => {
                    // Only for changes made here: everyone giving the same heading an id at once would fight over it.
                    if (!transactions.some((tr) => tr.docChanged && !tr.getMeta('y-sync$'))) return null;
                    const seen = new Set<string>();
                    const tr = state.tr;
                    state.doc.descendants((node, pos) => {
                        if (node.type.name !== 'heading') return true;
                        const id = node.attrs.id as string | null;
                        if (!id || seen.has(id)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, id: newId('h') });
                        else seen.add(id);
                        return false;
                    });
                    return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
                },
            }),
        ];
    },
});

/** A bookmark: a small flag at a place in the text that links can point at. */
export const Bookmark = Node.create({
    name: 'bookmark',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,

    addAttributes() {
        return { id: { default: null, parseHTML: (element) => element.id || null } };
    },

    parseHTML() {
        return [{ tag: 'span[data-bookmark]' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['span', mergeAttributes(HTMLAttributes, { 'data-bookmark': '', class: 'doc-bookmark', title: 'Bookmark' })];
    },

    addCommands() {
        return {
            insertBookmark:
                () =>
                ({ commands }) =>
                    commands.insertContent({ type: this.name, attrs: { id: newId('b') } }),
        };
    },
});

export interface Anchor {
    id: string;
    kind: 'heading' | 'bookmark';
    label: string;
    level: number;
}

/** The document's headings and bookmarks, in order, for the link dialog. */
export function anchorsOf(editor: Editor): Anchor[] {
    const anchors: Anchor[] = [];
    editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading' && node.attrs.id && node.textContent.trim()) {
            anchors.push({ id: node.attrs.id, kind: 'heading', label: node.textContent.trim(), level: node.attrs.level });
            return false;
        }
        if (node.type.name === 'bookmark' && node.attrs.id) {
            const $pos = editor.state.doc.resolve(pos);
            const text = $pos.parent.textContent.trim();
            anchors.push({ id: node.attrs.id, kind: 'bookmark', label: text ? `Bookmark: ${text.slice(0, 60)}` : 'Bookmark', level: 0 });
        }
        return true;
    });
    return anchors;
}

/** Jump to a heading or bookmark in the editor. */
export function goToAnchor(editor: Editor, id: string): boolean {
    let target: number | null = null;
    editor.state.doc.descendants((node, pos) => {
        if (target === null && (node.type.name === 'heading' || node.type.name === 'bookmark') && node.attrs.id === id) target = pos;
        return target === null;
    });
    if (target === null) return false;
    const { view } = editor;
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(target + 1))).scrollIntoView());
    (view.nodeDOM(target) as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
}

/** ⌘/Ctrl-click on a link to a heading or bookmark (or any click while viewing) goes there. */
export const AnchorLinks = Extension.create({
    name: 'anchorLinks',

    addProseMirrorPlugins() {
        const editor = this.editor;
        return [
            new Plugin({
                key: new PluginKey('anchorLinks'),
                props: {
                    // The browser mustn't follow the link itself (or open it in a new tab).
                    handleDOMEvents: {
                        click: (_view, event) => {
                            if ((event.target as HTMLElement).closest('a[href^="#"]')) event.preventDefault();
                            return false;
                        },
                    },
                    handleClick: (view, _pos, event) => {
                        const link = (event.target as HTMLElement).closest('a[href^="#"]');
                        if (!link || (view.editable && !event.metaKey && !event.ctrlKey)) return false;
                        event.preventDefault();
                        return goToAnchor(editor, decodeURIComponent(link.getAttribute('href')!.slice(1)));
                    },
                },
            }),
        ];
    },
});
