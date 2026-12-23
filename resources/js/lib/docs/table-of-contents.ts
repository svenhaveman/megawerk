import { Node } from '@tiptap/core';

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        tableOfContents: {
            /** Insert → Table of contents: a block listing the document's headings, kept up to date. */
            insertTableOfContents: () => ReturnType;
        };
    }
}

/**
 * Insert → Table of contents. The block holds nothing itself: it shows the document's headings as
 * they are now (so it never goes stale), each a link that jumps to its heading.
 */
export const TableOfContents = Node.create({
    name: 'tableOfContents',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: true,

    parseHTML() {
        return [{ tag: 'nav[data-type="table-of-contents"]' }];
    },

    renderHTML() {
        return ['nav', { 'data-type': 'table-of-contents' }];
    },

    addCommands() {
        return {
            insertTableOfContents:
                () =>
                ({ commands }) =>
                    commands.insertContent({ type: this.name }),
        };
    },

    addNodeView() {
        return ({ editor }) => {
            const dom = document.createElement('nav');
            dom.className = 'doc-toc';
            dom.contentEditable = 'false';
            dom.setAttribute('aria-label', 'Table of contents');

            const render = () => {
                const headings: { level: number; text: string; pos: number }[] = [];
                editor.state.doc.descendants((node, pos) => {
                    if (node.type.name === 'heading' && node.textContent.trim())
                        headings.push({ level: node.attrs.level as number, text: node.textContent, pos });
                    return node.type.name !== 'heading';
                });
                dom.replaceChildren();
                if (!headings.length) {
                    const empty = document.createElement('p');
                    empty.className = 'doc-toc-empty';
                    empty.textContent = 'Add headings (Format → Paragraph styles) and they’ll appear here.';
                    dom.append(empty);
                    return;
                }
                const list = document.createElement('ul');
                for (const heading of headings) {
                    const item = document.createElement('li');
                    item.style.paddingLeft = `${(heading.level - 1) * 1.25}rem`;
                    const link = document.createElement('a');
                    link.href = '#';
                    link.textContent = heading.text;
                    link.addEventListener('click', (event) => {
                        event.preventDefault();
                        editor
                            .chain()
                            .setTextSelection(heading.pos + 1)
                            .run();
                        (editor.view.nodeDOM(heading.pos) as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    });
                    item.append(link);
                    list.append(item);
                }
                dom.append(list);
            };
            render();
            editor.on('update', render);

            return {
                dom,
                ignoreMutation: () => true,
                stopEvent: (event) => event.type === 'mousedown' && (event.target as HTMLElement).tagName === 'A',
                destroy: () => editor.off('update', render),
            };
        };
    },
});
