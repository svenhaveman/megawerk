import { Extension } from '@tiptap/core';
import { type Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { textIndex, type TextIndex } from './text-index';

/**
 * Comments are anchored by the text they quote plus a little context either
 * side, then found again in the document after every change. That works for
 * commenters (who can't write to the document) and survives edits elsewhere;
 * if the quoted text itself is deleted, the thread is reported as detached.
 */
export interface Anchor {
    exact: string;
    prefix?: string | null;
    suffix?: string | null;
}

export interface AnchoredThread {
    id: string;
    anchor: Anchor;
    /** Resolved threads are still located (for the margin) but not highlighted. */
    resolved?: boolean;
}

export interface Range {
    from: number;
    to: number;
}

export interface CommentsStorage {
    threads: AnchoredThread[];
    active: string | null;
    draft: Range | null;
    /** Where each thread currently is; null when its text is gone. */
    ranges: Record<string, Range | null>;
}

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        comments: {
            setCommentThreads: (threads: AnchoredThread[]) => ReturnType;
            setActiveComment: (id: string | null) => ReturnType;
            setCommentDraft: (range: Range | null) => ReturnType;
        };
    }
}

const CONTEXT = 32;
const key = new PluginKey<DecorationSet>('comments');

export function createAnchor(doc: Node, { from, to }: Range): Anchor | null {
    const { text, positions } = textIndex(doc);
    const start = positions.findIndex((pos) => pos >= from);
    let end = -1;
    for (let i = positions.length - 1; i >= 0; i--) {
        if (positions[i] !== -1 && positions[i] < to) {
            end = i;
            break;
        }
    }
    if (start === -1 || end < start) return null;

    return {
        exact: text.slice(start, end + 1),
        prefix: text.slice(Math.max(0, start - CONTEXT), start),
        suffix: text.slice(end + 1, end + 1 + CONTEXT),
    };
}

/** Length of the common run where `a` ends and `b` ends (or starts, for suffixes). */
const overlap = (a: string, b: string, fromEnd: boolean) => {
    let n = 0;
    while (n < a.length && n < b.length && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n++;
    return n;
};

function locate({ text, positions }: TextIndex, anchor: Anchor): Range | null {
    if (!anchor.exact) return null;

    let best: { index: number; score: number } | null = null;
    for (let index = text.indexOf(anchor.exact); index !== -1; index = text.indexOf(anchor.exact, index + 1)) {
        const score =
            overlap(text.slice(Math.max(0, index - CONTEXT), index), anchor.prefix ?? '', true) +
            overlap(text.slice(index + anchor.exact.length, index + anchor.exact.length + CONTEXT), anchor.suffix ?? '', false);
        if (!best || score > best.score) best = { index, score };
    }
    if (!best) return null;

    const first = positions.slice(best.index).find((pos) => pos !== -1);
    const last = positions
        .slice(best.index, best.index + anchor.exact.length)
        .filter((pos) => pos !== -1)
        .pop();

    return first !== undefined && last !== undefined ? { from: first, to: last + 1 } : null;
}

export const Comments = Extension.create<{ onActivate: (id: string | null) => void }, CommentsStorage>({
    name: 'comments',

    addOptions() {
        return { onActivate: () => {} };
    },

    addStorage() {
        return { threads: [], active: null, draft: null, ranges: {} };
    },

    addCommands() {
        const update =
            (changes: Partial<CommentsStorage>) =>
            ({ tr, dispatch }: { tr: import('@tiptap/pm/state').Transaction; dispatch?: unknown }) => {
                Object.assign(this.storage, changes);
                if (dispatch) tr.setMeta(key, true);
                return true;
            };

        return {
            setCommentThreads: (threads) => update({ threads }),
            setActiveComment: (active) => update({ active }),
            setCommentDraft: (draft) => update({ draft }),
        };
    },

    addProseMirrorPlugins() {
        const storage = this.storage;
        const options = this.options;

        const decorate = (doc: Node) => {
            const index = storage.threads.length ? textIndex(doc) : null;
            storage.ranges = Object.fromEntries(storage.threads.map((thread) => [thread.id, index && locate(index, thread.anchor)]));

            const open = new Set(storage.threads.filter((thread) => !thread.resolved).map((thread) => thread.id));
            const decorations = Object.entries(storage.ranges)
                .filter((entry): entry is [string, Range] => entry[1] !== null && open.has(entry[0]))
                .map(([id, range]) =>
                    Decoration.inline(range.from, range.to, {
                        class: id === storage.active ? 'comment-highlight comment-active' : 'comment-highlight',
                        'data-comment-id': id,
                    }),
                );
            if (storage.draft && storage.draft.to <= doc.content.size) {
                decorations.push(Decoration.inline(storage.draft.from, storage.draft.to, { class: 'comment-highlight comment-active' }));
            }

            return DecorationSet.create(doc, decorations);
        };

        return [
            new Plugin({
                key,
                state: {
                    init: (_, state) => decorate(state.doc),
                    apply: (tr, previous) => (tr.docChanged || tr.getMeta(key) ? decorate(tr.doc) : previous),
                },
                props: {
                    decorations: (state) => key.getState(state),
                    // Clicking highlighted text opens its thread.
                    handleClick: (_view, pos) => {
                        const open = storage.threads.filter((thread) => !thread.resolved).map((thread) => thread.id);
                        const hit = Object.entries(storage.ranges).find(
                            ([id, range]) => range && open.includes(id) && pos >= range.from && pos <= range.to,
                        );
                        options.onActivate(hit ? hit[0] : null);
                        return false;
                    },
                },
            }),
        ];
    },
});
