import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { findMatches, replaceAll, replaceMatch } from '@/lib/slides/find';
import { type SlideNumbers } from '@/lib/slides/model';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type * as Y from 'yjs';

/** Edit → Find and replace: across every slide's text and speaker notes. */
export function FindReplaceDialog({
    doc,
    revision,
    open,
    readOnly,
    write,
    onShow,
    onClose,
}: {
    doc: Y.Doc;
    /** Changes whenever the presentation does, so the matches stay current. */
    revision: number;
    open: boolean;
    readOnly: boolean;
    write: (change: () => void) => void;
    /** Go to the slide a match is on. */
    onShow: (slideId: string) => void;
    onClose: () => void;
}) {
    const [query, setQuery] = useState('');
    const [replacement, setReplacement] = useState('');
    const [matchCase, setMatchCase] = useState(false);
    const [at, setAt] = useState(0);
    const [notice, setNotice] = useState<string | null>(null);
    const matches = useMemo(() => (open ? findMatches(doc, query, matchCase) : []), [doc, query, matchCase, open, revision]); // eslint-disable-line react-hooks/exhaustive-deps
    const current = matches[Math.min(at, matches.length - 1)];
    useEffect(() => setAt(0), [query, matchCase]);
    useEffect(() => {
        if (current) onShow(current.slideId);
    }, [current?.slideId, current?.key]); // eslint-disable-line react-hooks/exhaustive-deps

    const step = (by: number) => matches.length && setAt((value) => (Math.min(value, matches.length - 1) + by + matches.length) % matches.length);

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Find and replace</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                    <div className="flex items-center gap-2">
                        <Input
                            autoFocus
                            aria-label="Find"
                            placeholder="Find"
                            value={query}
                            onChange={(event) => {
                                setQuery(event.target.value);
                                setNotice(null);
                            }}
                            onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), step(event.shiftKey ? -1 : 1))}
                        />
                        <span className="text-muted-foreground w-20 shrink-0 text-right text-xs" role="status">
                            {query ? (matches.length ? `${Math.min(at, matches.length - 1) + 1} of ${matches.length}` : 'No results') : ''}
                        </span>
                        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Previous match" onClick={() => step(-1)}>
                            <ChevronUp />
                        </Button>
                        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Next match" onClick={() => step(1)}>
                            <ChevronDown />
                        </Button>
                    </div>
                    {!readOnly && (
                        <Input
                            aria-label="Replace with"
                            placeholder="Replace with"
                            value={replacement}
                            onChange={(event) => setReplacement(event.target.value)}
                        />
                    )}
                    <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={matchCase} onChange={(event) => setMatchCase(event.target.checked)} /> Match case
                    </label>
                    {current?.key.startsWith('notes:') && <p className="text-muted-foreground text-xs">This match is in the speaker notes.</p>}
                    {notice && <p className="text-sm">{notice}</p>}
                </div>
                {!readOnly && (
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={!current}
                            onClick={() => current && write(() => replaceMatch(doc, current, replacement))}
                        >
                            Replace
                        </Button>
                        <Button
                            type="button"
                            disabled={!matches.length}
                            onClick={() => {
                                let count = 0;
                                write(() => (count = replaceAll(doc, query, replacement, matchCase)));
                                setNotice(`Replaced ${count} ${count === 1 ? 'time' : 'times'}.`);
                            }}
                        >
                            Replace all
                        </Button>
                    </DialogFooter>
                )}
            </DialogContent>
        </Dialog>
    );
}

/** Insert → Slide numbers: on or off, and whether title slides show one. */
export function SlideNumbersDialog({
    open,
    numbers,
    onSave,
    onClose,
}: {
    open: boolean;
    numbers: SlideNumbers;
    onSave: (numbers: SlideNumbers) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState(numbers);
    useEffect(() => {
        if (open) setDraft(numbers);
    }, [open, numbers]);

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-sm">
                <DialogHeader>
                    <DialogTitle>Slide numbers</DialogTitle>
                </DialogHeader>
                <div className="space-y-3 text-sm">
                    <label className="flex items-center gap-2">
                        <input type="radio" checked={draft.on} onChange={() => setDraft({ ...draft, on: true })} /> On
                    </label>
                    <label className="flex items-center gap-2">
                        <input type="radio" checked={!draft.on} onChange={() => setDraft({ ...draft, on: false })} /> Off
                    </label>
                    <label className="flex items-center gap-2 pl-6">
                        <input
                            type="checkbox"
                            disabled={!draft.on}
                            checked={draft.skipTitle}
                            onChange={(event) => setDraft({ ...draft, skipTitle: event.target.checked })}
                        />
                        Skip title slides
                    </label>
                </div>
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        onClick={() => {
                            onSave(draft);
                            onClose();
                        }}
                    >
                        Apply
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
