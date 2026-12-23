import { type Editor, useEditorState } from '@tiptap/react';
import { X } from 'lucide-react';

export function Outline({ editor, onClose }: { editor: Editor; onClose: () => void }) {
    const headings = useEditorState({
        editor,
        selector: ({ editor }) => {
            const found: { level: number; text: string; pos: number }[] = [];
            editor.state.doc.descendants((node, pos) => {
                if (node.type.name === 'heading' && node.textContent.trim()) found.push({ level: node.attrs.level, text: node.textContent, pos });
                return node.type.name !== 'heading';
            });
            return found;
        },
        equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    });

    return (
        <aside className="hidden w-60 shrink-0 overflow-y-auto px-4 py-6 lg:block print:hidden" aria-label="Document outline">
            <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-medium">Document outline</h2>
                <button onClick={onClose} aria-label="Hide outline" className="rounded-full p-1 hover:bg-black/5 dark:hover:bg-white/10">
                    <X className="size-4" />
                </button>
            </div>
            {headings.length === 0 ? (
                <p className="text-muted-foreground text-xs">Headings you add to the document will appear here.</p>
            ) : (
                <ul className="space-y-1 text-sm">
                    {headings.map((heading) => (
                        <li key={heading.pos} style={{ paddingLeft: (heading.level - 1) * 12 }}>
                            <button
                                onClick={() =>
                                    editor
                                        .chain()
                                        .focus()
                                        .setTextSelection(heading.pos + 1)
                                        .scrollIntoView()
                                        .run()
                                }
                                className="text-foreground/80 w-full truncate rounded px-1.5 py-0.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                            >
                                {heading.text}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </aside>
    );
}
