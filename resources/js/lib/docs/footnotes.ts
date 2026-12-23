import { type Editor, mergeAttributes, Node } from '@tiptap/core';
import { type Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        footnote: {
            /** Insert → Footnote: a number in the text, and a note to write at the end. */
            insertFootnote: () => ReturnType;
        };
    }
}

export interface FootnoteNote {
    id: string;
    text: string;
    pos: number;
}

/** The document's footnotes in order (numbered 1, 2, 3 … as they appear). */
export function footnotesOf(doc: PMNode): FootnoteNote[] {
    const notes: FootnoteNote[] = [];
    doc.descendants((node, pos) => {
        if (node.type.name === 'footnote') notes.push({ id: node.attrs.id, text: node.attrs.text ?? '', pos });
        return true;
    });
    return notes;
}

const key = new PluginKey<{ focus: string | null }>('footnotes');

function setText(view: EditorView, id: string, text: string) {
    const note = footnotesOf(view.state.doc).find((each) => each.id === id);
    if (!note) return;
    const node = view.state.doc.nodeAt(note.pos);
    if (node) view.dispatch(view.state.tr.setNodeMarkup(note.pos, undefined, { ...node.attrs, text }));
}

/** The Footnotes section after the text: a box per note, numbered by CSS in the same order as the markers. */
function section(view: EditorView, notes: FootnoteNote[]): HTMLElement {
    const dom = document.createElement('section');
    dom.className = 'doc-footnotes';
    dom.contentEditable = 'false';
    dom.setAttribute('aria-label', 'Footnotes');
    const list = document.createElement('ol');
    for (const note of notes) {
        const item = document.createElement('li');
        const box = document.createElement('textarea');
        box.rows = 1;
        box.value = note.text;
        box.placeholder = 'Footnote';
        box.dataset.footnoteInput = note.id;
        box.readOnly = !view.editable;
        box.setAttribute('aria-label', 'Footnote text');
        const fit = () => {
            box.style.height = 'auto';
            box.style.height = `${box.scrollHeight}px`;
        };
        box.addEventListener('input', () => {
            fit();
            setText(view, note.id, box.value);
        });
        requestAnimationFrame(fit);
        item.append(box);
        list.append(item);
    }
    dom.append(list);
    return dom;
}

/** A footnote marker: a superscript number in the text (numbered by CSS), with its note kept beside it. */
export const Footnote = Node.create({
    name: 'footnote',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,

    addAttributes() {
        return {
            id: { default: null, parseHTML: (element) => element.getAttribute('data-id'), renderHTML: () => ({}) },
            text: {
                default: '',
                parseHTML: (element) => element.getAttribute('data-text') ?? element.getAttribute('title') ?? '',
                renderHTML: () => ({}),
            },
        };
    },

    parseHTML() {
        return [{ tag: 'sup[data-footnote]' }];
    },

    renderHTML({ node, HTMLAttributes }) {
        return [
            'sup',
            mergeAttributes(HTMLAttributes, {
                'data-footnote': '',
                'data-id': node.attrs.id,
                'data-text': node.attrs.text,
                title: node.attrs.text,
                class: 'doc-footnote-ref',
            }),
        ];
    },

    addCommands() {
        return {
            insertFootnote:
                () =>
                ({ commands, editor }) => {
                    const id = `fn_${Math.random().toString(36).slice(2, 10)}`;
                    const done = commands.insertContent({ type: this.name, attrs: { id, text: '' } });
                    // Then write the note.
                    if (done)
                        setTimeout(() => (editor.view.dom.querySelector(`[data-footnote-input="${id}"]`) as HTMLTextAreaElement | null)?.focus(), 30);
                    return done;
                },
        };
    },

    addKeyboardShortcuts() {
        return { 'Mod-Alt-f': () => this.editor.commands.insertFootnote() };
    },

    addProseMirrorPlugins() {
        return [
            new Plugin({
                key,
                // Words changed elsewhere (by a collaborator, undo) show in the note boxes, except the one being typed in.
                view: () => ({
                    update: (view) => {
                        for (const note of footnotesOf(view.state.doc)) {
                            const box = view.dom.querySelector(`[data-footnote-input="${note.id}"]`) as HTMLTextAreaElement | null;
                            if (box && box !== document.activeElement && box.value !== note.text) box.value = note.text;
                            if (box) box.readOnly = !view.editable;
                        }
                    },
                }),
                props: {
                    decorations: (state) => {
                        const notes = footnotesOf(state.doc);
                        if (!notes.length) return DecorationSet.empty;
                        // Redrawn only when notes come, go or move; their words are kept up to date below.
                        return DecorationSet.create(state.doc, [
                            Decoration.widget(state.doc.content.size, (view) => section(view, notes), {
                                side: 1,
                                key: `footnotes:${notes.map((note) => note.id).join('|')}`,
                                stopEvent: () => true,
                                ignoreSelection: true,
                            }),
                        ]);
                    },
                    // Clicking a marker goes to its note.
                    handleClickOn: (view, _pos, node) => {
                        if (node.type.name !== 'footnote') return false;
                        (view.dom.querySelector(`[data-footnote-input="${node.attrs.id}"]`) as HTMLTextAreaElement | null)?.focus();
                        return false;
                    },
                },
            }),
        ];
    },
});

/** For exports: the notes in order, numbered. */
export const numberedFootnotes = (editor: Editor) => footnotesOf(editor.state.doc).map((note, index) => ({ ...note, number: index + 1 }));
