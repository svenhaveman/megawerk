import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type SearchStorage } from '@/lib/docs/search';
import { type Editor, useEditorState } from '@tiptap/react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useState } from 'react';

export function FindReplace({ editor, readOnly, onClose }: { editor: Editor; readOnly: boolean; onClose: () => void }) {
    const [term, setTerm] = useState(() => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to));
    const [replacement, setReplacement] = useState('');
    const [caseSensitive, setCaseSensitive] = useState(false);

    const { count, current } = useEditorState({
        editor,
        selector: ({ editor }) => {
            const storage = (editor.storage as unknown as { search: SearchStorage }).search;
            return { count: storage.matches.length, current: storage.current };
        },
    });

    useEffect(() => {
        editor.commands.setSearch(term, caseSensitive);
    }, [editor, term, caseSensitive]);

    // Clear highlights when the panel closes.
    useEffect(() => () => void editor.commands.setSearch(''), [editor]);

    return (
        <div
            role="dialog"
            aria-label={readOnly ? 'Find' : 'Find and replace'}
            className="bg-background absolute top-3 right-6 z-20 w-80 space-y-2 rounded-xl border p-3 shadow-lg"
            onKeyDown={(event) => event.key === 'Escape' && onClose()}
        >
            <div className="flex items-center gap-1">
                <Input
                    autoFocus
                    value={term}
                    placeholder="Find in document"
                    onChange={(event) => setTerm(event.target.value)}
                    onKeyDown={(event) => event.key === 'Enter' && editor.commands.goToMatch(event.shiftKey ? -1 : 1)}
                    className="h-8"
                />
                <span className="text-muted-foreground w-14 shrink-0 text-center text-xs tabular-nums">
                    {term ? `${count ? current + 1 : 0} of ${count}` : ''}
                </span>
                <Button size="icon" variant="ghost" className="size-8" aria-label="Previous match" onClick={() => editor.commands.goToMatch(-1)}>
                    <ChevronUp />
                </Button>
                <Button size="icon" variant="ghost" className="size-8" aria-label="Next match" onClick={() => editor.commands.goToMatch(1)}>
                    <ChevronDown />
                </Button>
                <Button size="icon" variant="ghost" className="size-8" aria-label="Close" onClick={onClose}>
                    <X />
                </Button>
            </div>
            {!readOnly && (
                <>
                    <Input value={replacement} placeholder="Replace with" onChange={(event) => setReplacement(event.target.value)} className="h-8" />
                    <div className="flex items-center gap-2">
                        <label className="text-muted-foreground mr-auto flex items-center gap-1.5 text-xs">
                            <input type="checkbox" checked={caseSensitive} onChange={(event) => setCaseSensitive(event.target.checked)} />
                            Match case
                        </label>
                        <Button size="sm" variant="outline" disabled={!count} onClick={() => editor.commands.replaceMatch(replacement)}>
                            Replace
                        </Button>
                        <Button size="sm" disabled={!count} onClick={() => editor.commands.replaceAllMatches(replacement)}>
                            Replace all
                        </Button>
                    </div>
                </>
            )}
        </div>
    );
}
