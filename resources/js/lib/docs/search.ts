import { Extension, type CommandProps } from '@tiptap/core';
import { type Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        search: {
            setSearch: (term: string, caseSensitive?: boolean) => ReturnType;
            goToMatch: (step: 1 | -1) => ReturnType;
            replaceMatch: (replacement: string) => ReturnType;
            replaceAllMatches: (replacement: string) => ReturnType;
        };
    }
}

export interface Match {
    from: number;
    to: number;
}

export interface SearchStorage {
    term: string;
    caseSensitive: boolean;
    matches: Match[];
    current: number;
}

const key = new PluginKey<DecorationSet>('search');

function findMatches(doc: Node, term: string, caseSensitive: boolean): Match[] {
    if (!term) return [];
    const needle = caseSensitive ? term : term.toLowerCase();
    const matches: Match[] = [];

    doc.descendants((block, blockPos) => {
        if (!block.isTextblock) return true;
        // Text offsets equal document positions because every non-text inline node is size 1.
        let text = '';
        block.forEach((child) => (text += child.isText ? child.text : '￼'));
        const haystack = caseSensitive ? text : text.toLowerCase();
        for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
            matches.push({ from: blockPos + 1 + at, to: blockPos + 1 + at + needle.length });
        }
        return false;
    });

    return matches;
}

export const Search = Extension.create<object, SearchStorage>({
    name: 'search',

    addStorage() {
        return { term: '', caseSensitive: false, matches: [], current: 0 };
    },

    addCommands() {
        const storage = () => this.storage;

        const select = ({ tr, dispatch }: CommandProps, match: Match | undefined) => {
            if (!match) return false;
            if (dispatch)
                tr.setSelection(TextSelection.create(tr.doc, match.from, match.to))
                    .scrollIntoView()
                    .setMeta(key, true);
            return true;
        };

        return {
            setSearch:
                (term, caseSensitive = false) =>
                ({ tr, dispatch }) => {
                    Object.assign(storage(), { term, caseSensitive, current: 0 });
                    if (dispatch) tr.setMeta(key, true);
                    return true;
                },
            goToMatch: (step) => (props) => {
                const { matches } = storage();
                if (!matches.length) return false;
                storage().current = (storage().current + step + matches.length) % matches.length;
                return select(props, matches[storage().current]);
            },
            replaceMatch:
                (replacement) =>
                ({ tr, dispatch }) => {
                    const match = storage().matches[storage().current];
                    if (!match) return false;
                    if (dispatch) tr.insertText(replacement, match.from, match.to).setMeta(key, true);
                    return true;
                },
            replaceAllMatches:
                (replacement) =>
                ({ tr, dispatch }) => {
                    const { matches } = storage();
                    if (!matches.length) return false;
                    // Back to front so earlier positions stay valid.
                    if (dispatch) [...matches].reverse().forEach((match) => tr.insertText(replacement, match.from, match.to));
                    tr.setMeta(key, true);
                    return true;
                },
        };
    },

    addProseMirrorPlugins() {
        const storage = this.storage;

        const decorate = (doc: Node) => {
            storage.matches = findMatches(doc, storage.term, storage.caseSensitive);
            storage.current = Math.min(storage.current, Math.max(0, storage.matches.length - 1));
            return DecorationSet.create(
                doc,
                storage.matches.map((match, index) =>
                    Decoration.inline(match.from, match.to, {
                        class: index === storage.current ? 'search-match search-match-current' : 'search-match',
                    }),
                ),
            );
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
                },
            }),
        ];
    },
});
