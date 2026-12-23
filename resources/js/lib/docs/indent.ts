import { Extension, type CommandProps } from '@tiptap/core';
import { type Node } from '@tiptap/pm/model';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        indent: {
            indent: () => ReturnType;
            outdent: () => ReturnType;
        };
    }
}

const MAX_LEVEL = 8;
const TYPES = ['paragraph', 'heading'];

/** Paragraph indentation in half-inch steps; inside lists it nests the item instead. */
export const Indent = Extension.create({
    name: 'indent',
    // Below lists and tables, so Tab nests list items and moves between cells first.
    priority: 25,

    addGlobalAttributes() {
        return [
            {
                types: TYPES,
                attributes: {
                    indent: {
                        default: 0,
                        parseHTML: (element) => Number(element.getAttribute('data-indent')) || 0,
                        renderHTML: (attributes) =>
                            attributes.indent ? { 'data-indent': attributes.indent, style: `margin-left: ${attributes.indent * 0.5}in` } : {},
                    },
                },
            },
        ];
    },

    addCommands() {
        const shift =
            (delta: number) =>
            ({ editor, commands, state, tr, dispatch }: CommandProps) => {
                for (const item of ['taskItem', 'listItem']) {
                    if (editor.isActive(item)) return delta > 0 ? commands.sinkListItem(item) : commands.liftListItem(item);
                }

                let changed = false;
                state.doc.nodesBetween(state.selection.from, state.selection.to, (node: Node, pos: number) => {
                    if (!TYPES.includes(node.type.name)) return true;
                    const indent = Math.min(MAX_LEVEL, Math.max(0, (node.attrs.indent ?? 0) + delta));
                    if (indent !== node.attrs.indent) {
                        if (dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent });
                        changed = true;
                    }
                    return false;
                });
                return changed;
            };

        return { indent: () => shift(1), outdent: () => shift(-1) };
    },

    addKeyboardShortcuts() {
        return {
            // Always keep Tab inside the editor, like a word processor.
            Tab: () => this.editor.commands.indent() || true,
            'Shift-Tab': () => this.editor.commands.outdent() || true,
        };
    },
});
