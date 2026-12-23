import { elementsOf, hasText, notesKey, slidesOf, sortedElements, textsOf } from '@/lib/slides/model';
import * as Y from 'yjs';

/** One place a search term is found: in a box's text or a slide's notes. */
export interface Match {
    slideId: string;
    /** The text's key: an element id, or notes:{slideId}. */
    key: string;
    /** Which run of text inside it (a paragraph), and where in that run. */
    run: number;
    index: number;
    length: number;
}

/** The runs of text in a rich-text fragment, in order: a paragraph's text is one Y.XmlText. */
function runsOf(node: Y.XmlFragment | Y.XmlElement): Y.XmlText[] {
    return node.toArray().flatMap((child) => (child instanceof Y.XmlText ? [child] : child instanceof Y.XmlElement ? runsOf(child) : []));
}

const plain = (text: Y.XmlText) =>
    text
        .toDelta()
        .map((op: { insert: unknown }) => (typeof op.insert === 'string' ? op.insert : '￼'))
        .join('');

const positions = (haystack: string, needle: string, matchCase: boolean) => {
    const [text, term] = matchCase ? [haystack, needle] : [haystack.toLowerCase(), needle.toLowerCase()];
    const found: number[] = [];
    for (let at = text.indexOf(term); term && at !== -1; at = text.indexOf(term, at + term.length)) found.push(at);
    return found;
};

/** Every match in the presentation, slide by slide: the boxes front to back, then the notes. */
export function findMatches(doc: Y.Doc, query: string, matchCase = false): Match[] {
    if (!query) return [];
    const texts = textsOf(doc);
    const matches: Match[] = [];
    for (const slide of slidesOf(doc).toArray()) {
        const slideId = slide.get('id') as string;
        const keys = [
            ...sortedElements(slide)
                .filter(hasText)
                .map((element) => element.id),
            notesKey(slideId),
        ];
        for (const key of keys) {
            const fragment = texts.get(key);
            if (!fragment) continue;
            runsOf(fragment).forEach((text, run) =>
                positions(plain(text), query, matchCase).forEach((index) => matches.push({ slideId, key, run, index, length: query.length })),
            );
        }
    }
    return matches;
}

/** Replace one run's matched text, keeping the formatting it had where it started. */
function replaceIn(text: Y.XmlText, index: number, length: number, replacement: string) {
    let offset = 0;
    let attributes: Record<string, unknown> | undefined;
    for (const op of text.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[]) {
        const size = typeof op.insert === 'string' ? op.insert.length : 1;
        if (index < offset + size) {
            attributes = op.attributes;
            break;
        }
        offset += size;
    }
    text.delete(index, length);
    if (replacement) text.insert(index, replacement, attributes ?? {});
}

export function replaceMatch(doc: Y.Doc, match: Match, replacement: string): void {
    const fragment = textsOf(doc).get(match.key);
    const text = fragment && runsOf(fragment)[match.run];
    if (text) replaceIn(text, match.index, match.length, replacement);
}

/** Replace every match; returns how many. Each run is changed from its end, so earlier places stay put. */
export function replaceAll(doc: Y.Doc, query: string, replacement: string, matchCase = false): number {
    const matches = findMatches(doc, query, matchCase);
    const texts = textsOf(doc);
    [...matches].reverse().forEach((match) => {
        const fragment = texts.get(match.key);
        const text = fragment && runsOf(fragment)[match.run];
        if (text) replaceIn(text, match.index, match.length, replacement);
    });
    return matches.length;
}

/** Whether a slide's element still exists (a match may point at one deleted since). */
export const stillThere = (doc: Y.Doc, match: Match) =>
    match.key.startsWith('notes:') ||
    slidesOf(doc)
        .toArray()
        .some((slide) => elementsOf(slide).has(match.key));
