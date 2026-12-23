import { type Editing, parseRangeName, type Selection } from '@/lib/sheets/selection';
import { useEffect, useState } from 'react';

interface Props {
    name: string;
    /** The active cell's contents as typed (formulas included). */
    raw: string;
    editing: Editing | null;
    readOnly: boolean;
    onSelect: (selection: Selection) => void;
    onStartEdit: () => void;
    onEdit: (value: string) => void;
    onCommit: () => void;
    onCancel: () => void;
    onDone: () => void;
}

/** Name box and formula bar. Both edit the same value as the cell itself. */
export function FormulaBar({ name, raw, editing, readOnly, onSelect, onStartEdit, onEdit, onCommit, onCancel, onDone }: Props) {
    const [box, setBox] = useState(name);
    useEffect(() => setBox(name), [name]);

    return (
        <div className="bg-background flex h-8 shrink-0 items-center border-y text-sm">
            <input
                aria-label="Name box"
                value={box}
                onChange={(event) => setBox(event.target.value)}
                onFocus={(event) => event.target.select()}
                onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    const selection = parseRangeName(box);
                    if (selection) onSelect(selection);
                    else setBox(name);
                    // Typing continues in the grid, even when the selection didn't change.
                    onDone();
                }}
                className="focus:bg-muted h-full w-24 border-r bg-transparent px-2 font-mono text-xs outline-none"
            />
            <span className="text-muted-foreground px-2 font-serif italic select-none">fx</span>
            <input
                aria-label="Formula bar"
                value={editing ? editing.value : raw}
                readOnly={readOnly}
                onFocus={() => !readOnly && !editing && onStartEdit()}
                onChange={(event) => onEdit(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        onCommit();
                    }
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        onCancel();
                    }
                }}
                className="h-full min-w-0 flex-1 bg-transparent px-1 font-mono text-[13px] outline-none"
            />
        </div>
    );
}
