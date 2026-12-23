import { mergeAttributes } from '@tiptap/core';
import { Image } from '@tiptap/extension-image';
import { type Node as PMNode } from '@tiptap/pm/model';

const border = (node: PMNode) => (node.attrs.borderWidth ? `${node.attrs.borderWidth}px solid ${node.attrs.borderColor ?? '#000000'}` : '');

/**
 * Images with alt text and a border (Format → Image options). The border is drawn by the node view itself:
 * a style attribute there would undo the size an image was resized to.
 */
export const DocImage = Image.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            borderWidth: {
                default: null,
                parseHTML: (element) => parseInt(element.style.borderWidth) || null,
                renderHTML: () => ({}),
            },
            borderColor: {
                default: null,
                parseHTML: (element) => element.style.borderColor || null,
                renderHTML: () => ({}),
            },
        };
    },

    renderHTML({ node, HTMLAttributes }) {
        return ['img', mergeAttributes(HTMLAttributes, border(node) ? { style: `border: ${border(node)}` } : {})];
    },

    addNodeView() {
        const parent = this.parent?.();
        if (!parent) return null;
        return (props) => {
            const view = parent(props);
            const paint = (node: PMNode) => {
                const image = (view.dom as HTMLElement).querySelector('img') ?? (view.dom as HTMLElement);
                image.style.border = border(node);
                image.style.boxSizing = 'border-box';
            };
            paint(props.node);
            const update = view.update?.bind(view);
            view.update = (node, ...rest) => {
                const kept = update ? update(node, ...rest) : false;
                if (kept) paint(node);
                return kept;
            };
            return view;
        };
    },
});
