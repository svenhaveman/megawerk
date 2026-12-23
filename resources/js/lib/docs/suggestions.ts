import { colorFor } from '@/lib/colors';
import { deletion, insertion, modification, suggestChanges } from '@handlewithcare/prosemirror-suggest-changes';
import { Extension, Mark } from '@tiptap/core';
import { type Node } from '@tiptap/pm/model';

/**
 * Suggesting mode. Edits become insertion and deletion marks (and
 * modification marks for formatting) instead of changing the text; anyone
 * who can edit accepts or rejects them. The tracking itself comes from
 * @handlewithcare/prosemirror-suggest-changes.
 *
 * A suggestion id is "u{userId}.{time}.{random}", so every suggestion
 * carries its author and when it was made without extra attributes.
 */
type SuggestionKind = 'insertion' | 'deletion' | 'modification';
type Spec = typeof insertion;

const KINDS: SuggestionKind[] = ['insertion', 'deletion', 'modification'];

export function suggestionIdFor(userId: number) {
    // Starts with a letter so the library never parses it as a number.
    return () => `u${userId}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`;
}

export function parseSuggestionId(id: unknown): { author: number | null; at: Date | null } {
    const match = typeof id === 'string' ? id.match(/^u(\d+)\.([0-9a-z]+)\./) : null;
    return match ? { author: Number(match[1]), at: new Date(parseInt(match[2], 36)) } : { author: null, at: null };
}

const suggestionMark = (name: SuggestionKind, spec: Spec) =>
    Mark.create({
        name,
        inclusive: false,
        excludes: spec.excludes,

        addAttributes() {
            return Object.fromEntries(
                Object.entries(spec.attrs ?? {}).map(([attribute, config]) => [
                    attribute,
                    { default: (config as { default?: unknown }).default ?? null, rendered: false },
                ]),
            );
        },

        parseHTML() {
            return spec.parseDOM ?? [];
        },

        renderHTML({ mark }) {
            const [tag, attributes] = spec.toDOM!(mark, true) as [string, Record<string, string>];
            const { author } = parseSuggestionId(mark.attrs.id);
            return [tag, { ...attributes, style: author !== null ? `--suggestion-color: ${colorFor(author)}` : '' }, 0];
        },
    });

export const suggestionMarks = [
    suggestionMark('insertion', insertion),
    suggestionMark('deletion', deletion),
    suggestionMark('modification', modification as Spec),
];

/** Tracks whether suggesting is on, and marks inserted or deleted paragraph breaks. */
export const SuggestMode = Extension.create({
    name: 'suggestMode',

    addProseMirrorPlugins() {
        return [suggestChanges()];
    },
});

export interface Suggestion {
    id: string | number;
    author: number | null;
    at: Date | null;
    inserted: string;
    deleted: string;
    formatted: boolean;
    from: number;
}

/** Every open suggestion in the document, in reading order. */
export function collectSuggestions(doc: Node): Suggestion[] {
    const found = new Map<string | number, Suggestion>();

    doc.descendants((node, pos) => {
        for (const mark of node.marks) {
            const kind = mark.type.name as SuggestionKind;
            if (!KINDS.includes(kind)) continue;

            const id = mark.attrs.id as string | number;
            const suggestion = found.get(id) ?? { id, ...parseSuggestionId(id), inserted: '', deleted: '', formatted: false, from: pos };
            const text = node.isText ? node.text! : '¶';
            if (kind === 'insertion') suggestion.inserted += text;
            if (kind === 'deletion') suggestion.deleted += text;
            if (kind === 'modification') suggestion.formatted = true;
            suggestion.from = Math.min(suggestion.from, pos);
            found.set(id, suggestion);
        }
        return true;
    });

    return [...found.values()].sort((a, b) => a.from - b.from);
}
