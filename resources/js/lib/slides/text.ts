import { getSchema, type JSONContent } from '@tiptap/core';
import { Highlight } from '@tiptap/extension-highlight';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { TextAlign } from '@tiptap/extension-text-align';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { StarterKit } from '@tiptap/starter-kit';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import type * as Y from 'yjs';

/**
 * Text on slides: each text box, shape and the speaker notes is its own small rich-text document (a Yjs
 * XML fragment), so people typing in the same box merge as in Docs. These extensions define its schema;
 * the collaboration server builds the same schema to save it as JSON.
 */
export const createTextExtensions = ({ collaborative = false } = {}) => [
    StarterKit.configure({
        heading: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
        undoRedo: collaborative ? false : undefined,
    }),
    TextStyleKit.configure({ lineHeight: false }),
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['paragraph'] }),
    Subscript,
    Superscript,
];

export const textSchema = getSchema(createTextExtensions({ collaborative: true }));

/** Writes JSON into a fragment, changing only what differs (so it merges with others' typing). */
export function writeFragment(fragment: Y.XmlFragment, json: JSONContent): void {
    prosemirrorJSONToYXmlFragment(textSchema, json, fragment);
}

/** The fragment as JSON, or null when it holds no text at all. */
export function readFragment(fragment: Y.XmlFragment | undefined): JSONContent | null {
    if (!fragment || fragment.length === 0) return null;
    const json = yXmlFragmentToProsemirrorJSON(fragment) as JSONContent;
    return plainText(json) === '' && !json.content?.some((block) => block.type !== 'paragraph') ? null : json;
}

/** A document of plain paragraphs, one per line. */
export function textDoc(text: string): JSONContent {
    return {
        type: 'doc',
        content: text.split('\n').map((line) => (line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' })),
    };
}

/** The words in a document, paragraphs on their own lines. */
export function plainText(json: JSONContent | null | undefined): string {
    if (!json) return '';
    if (json.type === 'text') return json.text ?? '';
    if (json.type === 'hardBreak') return '\n';
    const inner = (json.content ?? []).map(plainText);
    return ['doc', 'bulletList', 'orderedList', 'listItem'].includes(json.type ?? '')
        ? inner.filter((line) => line !== '').join('\n')
        : inner.join('');
}

type Mark = NonNullable<JSONContent['marks']>[number];

const mapText = (json: JSONContent, change: (marks: Mark[]) => Mark[]): JSONContent =>
    json.type === 'text'
        ? { ...json, marks: change(json.marks ?? []).filter(Boolean) }
        : json.content
          ? { ...json, content: json.content.map((child) => mapText(child, change)) }
          : json;

const textNodes = (json: JSONContent): JSONContent[] => (json.type === 'text' ? [json] : (json.content ?? []).flatMap(textNodes));

/** Whether every letter in the box carries a mark, e.g. bold. */
export function allMarked(json: JSONContent | null, mark: string): boolean {
    const nodes = json ? textNodes(json) : [];
    return nodes.length > 0 && nodes.every((node) => node.marks?.some((candidate) => candidate.type === mark));
}

/** Adds or removes a mark on all the text in a box (bold, italic, …), as formatting a selected box does. */
export function setMarkAll(json: JSONContent, mark: string, on: boolean, attrs?: Record<string, unknown>): JSONContent {
    return mapText(json, (marks) => {
        const without = marks.filter((candidate) => candidate.type !== mark);
        return on ? [...without, attrs ? { type: mark, attrs } : { type: mark }] : without;
    });
}

/** Clear formatting on a whole box: no marks, no paragraph alignment. */
export function clearAll(json: JSONContent): JSONContent {
    return clearAlignAll(mapText(json, () => []));
}

const paragraphsOf = (json: JSONContent): JSONContent[] =>
    (json.content ?? []).flatMap((block) =>
        block.type === 'paragraph'
            ? [block]
            : block.type === 'bulletList' || block.type === 'orderedList'
              ? (block.content ?? []).flatMap(paragraphsOf)
              : paragraphsOf(block),
    );

/** Bullets or numbering for all of a box's text, or off again when it all has them already. */
export function toggleListAll(json: JSONContent, type: 'bulletList' | 'orderedList'): JSONContent {
    const blocks = json.content ?? [];
    const paragraphs = paragraphsOf(json);
    if (blocks.length > 0 && blocks.every((block) => block.type === type)) return { ...json, content: paragraphs };
    return { ...json, content: [{ type, content: paragraphs.map((paragraph) => ({ type: 'listItem', content: [paragraph] })) }] };
}

/** Drops a text style (colour, font, size) from every run, so the box's own setting shows. */
export function clearStyleAll(json: JSONContent, attribute: 'color' | 'fontFamily' | 'fontSize'): JSONContent {
    return mapText(json, (marks) =>
        marks
            .map((mark) => (mark.type === 'textStyle' ? { ...mark, attrs: { ...mark.attrs, [attribute]: null } } : mark))
            .filter((mark) => mark.type !== 'textStyle' || Object.values(mark.attrs ?? {}).some((value) => value !== null && value !== undefined)),
    );
}

/** Clears each paragraph's own alignment, so the box's alignment shows. */
export function clearAlignAll(json: JSONContent): JSONContent {
    return {
        ...json,
        content: json.content?.map((child) =>
            child.type === 'paragraph' ? { ...child, attrs: { ...child.attrs, textAlign: null } } : child.content ? clearAlignAll(child) : child,
        ),
    };
}
