import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type FindOptions, type Match } from '@/lib/sheets/find';
import { cn } from '@/lib/utils';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface Props {
    query: string;
    replacement: string;
    options: FindOptions;
    /** Show the replace row and options, as Edit → Find and replace does. */
    expanded: boolean;
    matches: Match[];
    current: number;
    readOnly: boolean;
    onQuery: (query: string) => void;
    onReplacement: (replacement: string) => void;
    onOptions: (options: FindOptions) => void;
    onExpand: () => void;
    onStep: (direction: 1 | -1) => void;
    onReplace: () => void;
    onReplaceAll: () => void;
    onClose: () => void;
}

const OPTION_LABELS: { key: keyof FindOptions; label: string }[] = [
    { key: 'matchCase', label: 'Match case' },
    { key: 'entireCell', label: 'Match entire cell contents' },
    { key: 'regex', label: 'Search using regular expressions' },
    { key: 'formulas', label: 'Also search within formulas' },
    { key: 'allSheets', label: 'All sheets' },
];

/** ⌘F finds; ⌘⇧H (or the arrow) adds replacing. */
export function FindReplace(props: Props) {
    const { query, options, matches, current } = props;
    const input = useRef<HTMLInputElement>(null);

    useEffect(() => {
        input.current?.focus();
        input.current?.select();
    }, [props.expanded]);

    return (
        <div
            className="bg-popover absolute top-2 right-4 z-40 w-80 space-y-2 rounded-xl border p-3 text-sm shadow-xl"
            role="search"
            aria-label="Find and replace"
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Escape') props.onClose();
            }}
        >
            <div className="flex items-center gap-1">
                <Input
                    ref={input}
                    value={query}
                    placeholder="Find in sheet"
                    aria-label="Find"
                    onChange={(event) => props.onQuery(event.target.value)}
                    onKeyDown={(event) => event.key === 'Enter' && props.onStep(event.shiftKey ? -1 : 1)}
                    className="h-8"
                />
                <span className="text-muted-foreground w-14 shrink-0 text-center text-xs tabular-nums" aria-live="polite">
                    {query ? (matches.length ? `${current + 1} of ${matches.length}` : '0 of 0') : ''}
                </span>
                <Button variant="ghost" size="icon" className="size-7" aria-label="Previous match" onClick={() => props.onStep(-1)}>
                    <ChevronUp />
                </Button>
                <Button variant="ghost" size="icon" className="size-7" aria-label="Next match" onClick={() => props.onStep(1)}>
                    <ChevronDown />
                </Button>
                <Button variant="ghost" size="icon" className="size-7" aria-label="Close find" onClick={props.onClose}>
                    <X />
                </Button>
            </div>
            {!props.expanded ? (
                <button type="button" className="text-primary text-xs hover:underline" onClick={props.onExpand}>
                    {props.readOnly ? 'More options' : 'Replace and more options'}
                </button>
            ) : (
                <>
                    {!props.readOnly && (
                        <Input
                            value={props.replacement}
                            placeholder="Replace with"
                            aria-label="Replace with"
                            onChange={(event) => props.onReplacement(event.target.value)}
                            className="h-8"
                        />
                    )}
                    <div className="space-y-1">
                        {OPTION_LABELS.map(({ key, label }) => (
                            <label key={key} className="flex items-center gap-2 text-xs">
                                <input
                                    type="checkbox"
                                    checked={options[key]}
                                    onChange={(event) => props.onOptions({ ...options, [key]: event.target.checked })}
                                />
                                {label}
                            </label>
                        ))}
                    </div>
                    {!props.readOnly && (
                        <div className="flex justify-end gap-2 pt-1">
                            <Button size="sm" variant="outline" disabled={!matches.length} onClick={props.onReplace}>
                                Replace
                            </Button>
                            <Button size="sm" disabled={!matches.length} onClick={props.onReplaceAll} className={cn(!matches.length && 'opacity-50')}>
                                Replace all
                            </Button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
