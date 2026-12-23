import { Extension } from '@tiptap/core';
import { type Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { diffWordsWithSpace } from 'diff';
import { textIndex } from './text-index';

/**
 * Marks what changed since the previous version: added words are highlighted
 * in place, removed words are shown struck through where they used to be.
 * Compares text only; formatting-only changes are not marked.
 */
export function changeDecorations(current: Node, previous: Node): DecorationSet {
    const now = textIndex(current);
    const before = textIndex(previous);
    const decorations: Decoration[] = [];
    let index = 0; // Offset into the current text.

    // A position for showing removed text: just before the current character, or the end of the last block.
    const anchorAt = (at: number) => {
        for (let i = at; i < now.positions.length; i++) if (now.positions[i] !== -1) return now.positions[i];
        for (let i = Math.min(at, now.positions.length) - 1; i >= 0; i--) if (now.positions[i] !== -1) return now.positions[i] + 1;
        return 1;
    };

    for (const part of diffWordsWithSpace(before.text, now.text)) {
        if (part.removed) {
            const removed = document.createElement('span');
            removed.className = 'version-removed';
            removed.textContent = part.value.replace(/\n/g, ' ¶ ');
            decorations.push(Decoration.widget(anchorAt(index), removed, { side: -1 }));
            continue;
        }

        if (part.added) {
            // One highlight per run of characters inside a single block.
            let from: number | null = null;
            let last = -1;
            for (let i = index; i < index + part.value.length; i++) {
                const pos = now.positions[i];
                if (pos === -1 || (from !== null && pos !== last + 1)) {
                    if (from !== null) decorations.push(Decoration.inline(from, last + 1, { class: 'version-added' }));
                    from = null;
                }
                if (pos !== -1) {
                    from ??= pos;
                    last = pos;
                }
            }
            if (from !== null) decorations.push(Decoration.inline(from, last + 1, { class: 'version-added' }));
        }

        index += part.value.length;
    }

    return DecorationSet.create(current, decorations);
}

/** Shows `changeDecorations` against a fixed previous version in a read-only preview. */
export const VersionChanges = Extension.create<{ previous: Node | null }>({
    name: 'versionChanges',

    addOptions() {
        return { previous: null };
    },

    addProseMirrorPlugins() {
        const previous = this.options.previous;
        if (!previous) return [];

        const key = new PluginKey<DecorationSet>('versionChanges');

        return [
            new Plugin({
                key,
                state: {
                    init: (_, state) => changeDecorations(state.doc, previous),
                    apply: (tr, value) => (tr.docChanged ? changeDecorations(tr.doc, previous) : value),
                },
                props: { decorations: (state) => key.getState(state) },
            }),
        ];
    },
});
