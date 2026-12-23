import { type Node } from '@tiptap/pm/model';

export interface TextIndex {
    text: string;
    /** The document position of each character in `text`; -1 for the "\n" between blocks. */
    positions: number[];
}

/** The document's text with each character's position, so text matches map back to document ranges. */
export function textIndex(doc: Node): TextIndex {
    let text = '';
    const positions: number[] = [];

    doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        if (text) {
            text += '\n';
            positions.push(-1);
        }
        node.forEach((child, offset) => {
            const start = pos + 1 + offset;
            if (child.isText) {
                for (let i = 0; i < child.text!.length; i++) positions.push(start + i);
                text += child.text;
            } else {
                text += '￼';
                positions.push(start);
            }
        });
        return false;
    });

    return { text, positions };
}
