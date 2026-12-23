import { Avatar, type CommentActions, EMPTY_DRAFT, MentionInput, ThreadCard, ThreadContext } from '@/components/comments/thread';
import { SlideView } from '@/components/slides/slide-view';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type Draft, type Person, type Thread } from '@/hooks/use-comments';
import { palette } from '@/lib/docs/constants';
import { type SlideJSON, type Transition } from '@/lib/slides/model';
import { layoutElements } from '@/lib/slides/operations';
import { textDoc } from '@/lib/slides/text';
import { type Theme, THEMES } from '@/lib/slides/themes';
import { cn } from '@/lib/utils';
import { MessageSquare, X } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
    return (
        <aside className="bg-background flex w-72 shrink-0 flex-col border-l" aria-label={title}>
            <div className="flex items-center gap-2 border-b px-4 py-3">
                <h2 className="flex-1 text-sm font-semibold">{title}</h2>
                <Button variant="ghost" size="icon" className="size-7" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`}>
                    <X />
                </Button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">{children}</div>
        </aside>
    );
}

/** Slide → Change theme: each theme shown on a sample title slide. */
export function ThemePanel({
    current,
    readOnly,
    onPick,
    onClose,
}: {
    current: string;
    readOnly: boolean;
    onPick: (key: string) => void;
    onClose: () => void;
}) {
    const sample = useMemo<SlideJSON>(() => {
        const elements = layoutElements('title');
        return {
            id: 'sample',
            layout: 'title',
            background: null,
            hidden: false,
            transition: 'none',
            notes: null,
            elements: elements.map((element, index) => ({ ...element, doc: textDoc(index === 0 ? 'Title' : 'Subtitle') })),
        };
    }, []);
    return (
        <Panel title="Themes" onClose={onClose}>
            <ul className="space-y-3">
                {THEMES.map((theme) => (
                    <li key={theme.key}>
                        <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => onPick(theme.key)}
                            className={cn(
                                'block w-full overflow-hidden rounded-md border-2 text-left',
                                theme.key === current ? 'border-primary' : 'hover:border-foreground/20 border-transparent',
                            )}
                            aria-pressed={theme.key === current}
                        >
                            <SlideView slide={sample} theme={theme} width={236} />
                            <span className="block px-2 py-1 text-sm">{theme.name}</span>
                        </button>
                    </li>
                ))}
            </ul>
        </Panel>
    );
}

/** Slide → Transition: how this slide appears in a slideshow. */
export function TransitionPanel({
    value,
    onPick,
    onClose,
}: {
    value: Transition;
    onPick: (transition: Transition, all: boolean) => void;
    onClose: () => void;
}) {
    const [choice, setChoice] = useState<Transition>(value);
    return (
        <Panel title="Transition" onClose={onClose}>
            <div className="space-y-2">
                {(
                    [
                        ['none', 'None'],
                        ['fade', 'Fade'],
                        ['slide', 'Slide from right'],
                    ] as const
                ).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-sm">
                        <input
                            type="radio"
                            name="transition"
                            checked={choice === key}
                            onChange={() => {
                                setChoice(key);
                                onPick(key, false);
                            }}
                        />
                        {label}
                    </label>
                ))}
                <Button variant="outline" size="sm" className="mt-3 w-full" onClick={() => onPick(choice, true)}>
                    Apply to all slides
                </Button>
            </div>
        </Panel>
    );
}

/** Slide → Change background: a colour for this slide or all of them, or back to the theme's. */
export function BackgroundDialog({
    open,
    value,
    theme,
    onPick,
    onClose,
}: {
    open: boolean;
    value: string | null;
    theme: Theme;
    onPick: (color: string | null, all: boolean) => void;
    onClose: () => void;
}) {
    const [color, setColor] = useState<string | null>(value);
    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Background</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                    <div className="grid grid-cols-10 gap-1">
                        {palette.flat().map((swatch) => (
                            <button
                                key={swatch}
                                type="button"
                                aria-label={swatch}
                                onClick={() => setColor(swatch)}
                                className={cn(
                                    'size-6 rounded-full border border-black/10',
                                    color?.toLowerCase() === swatch && 'ring-primary ring-2 ring-offset-1',
                                )}
                                style={{ background: swatch }}
                            />
                        ))}
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                        Custom
                        <input type="color" value={color ?? theme.background} onChange={(event) => setColor(event.target.value)} />
                    </label>
                    <div className="h-16 rounded-md border" style={{ background: color ?? theme.background }} />
                </div>
                <DialogFooter className="gap-2 sm:justify-between">
                    <Button variant="ghost" onClick={() => setColor(null)}>
                        Reset to theme
                    </Button>
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => onPick(color, true)}>
                            Apply to all
                        </Button>
                        <Button onClick={() => onPick(color, false)}>Done</Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export interface SlideAnchor {
    slide: string;
    element: string | null;
}

interface CommentsProps {
    threads: (Thread<SlideAnchor> & { where: string | null })[];
    active: string | null;
    error: string | null;
    me: { id: number; name: string };
    people: Person[];
    names: string[];
    canDeleteAny: boolean;
    actions: CommentActions;
    /** Where a new comment goes, while writing it. */
    drafting: string | null;
    onSubmitDraft: (draft: Draft) => Promise<boolean>;
    onCancelDraft: () => void;
    onOpen: (thread: Thread<SlideAnchor>) => void;
    onClose: () => void;
}

/** Comments on the presentation's slides and things on them. */
export function SlideComments({
    threads,
    active,
    error,
    me,
    people,
    names,
    canDeleteAny,
    actions,
    drafting,
    onSubmitDraft,
    onCancelDraft,
    onOpen,
    onClose,
}: CommentsProps) {
    const [showResolved, setShowResolved] = useState(false);
    const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
    const [busy, setBusy] = useState(false);
    const shown = threads.filter((thread) => showResolved || !thread.resolved);

    const submit = async () => {
        setBusy(true);
        if (await onSubmitDraft(draft)) setDraft(EMPTY_DRAFT);
        setBusy(false);
    };

    return (
        <aside className="bg-background flex w-80 shrink-0 flex-col border-l" aria-label="Comments" onKeyDown={(event) => event.stopPropagation()}>
            <div className="flex items-center gap-2 border-b px-4 py-3">
                <h2 className="flex-1 text-sm font-semibold">Comments</h2>
                <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={showResolved} onChange={(event) => setShowResolved(event.target.checked)} />
                    Show resolved
                </label>
                <Button variant="ghost" size="icon" className="size-7" onClick={onClose} aria-label="Close comments">
                    <X />
                </Button>
            </div>
            {error && <p className="px-4 pt-3 text-xs text-red-600">{error}</p>}
            <div className="flex-1 space-y-3 overflow-y-auto p-3">
                {drafting && (
                    <div className="bg-background space-y-3 rounded-xl border p-3 shadow-lg">
                        <div className="flex items-center gap-2">
                            <Avatar id={me.id} name={me.name} />
                            <p className="min-w-0 flex-1 truncate text-sm font-medium">{me.name}</p>
                        </div>
                        <ThreadContext text={drafting} />
                        <MentionInput
                            autoFocus
                            people={people}
                            value={draft}
                            onChange={setDraft}
                            onSubmit={submit}
                            onCancel={onCancelDraft}
                            placeholder="Comment or add others with @"
                            submitLabel="Comment"
                            busy={busy}
                        />
                    </div>
                )}
                {shown.length === 0 && !drafting && (
                    <div className="text-muted-foreground flex flex-col items-center gap-2 px-4 py-10 text-center text-sm">
                        <MessageSquare className="size-6" />
                        {threads.length
                            ? 'No open comments.'
                            : 'Select a slide or something on it and choose Insert → Comment to start a discussion.'}
                    </div>
                )}
                {shown.map((thread) => (
                    <div key={thread.id} className={cn(active === thread.id && 'ring-primary rounded-xl ring-2')}>
                        <ThreadCard
                            thread={thread}
                            context={
                                <ThreadContext
                                    text={thread.where ?? ''}
                                    gone={thread.where === null && 'The slide this comment was on has been deleted.'}
                                />
                            }
                            active={active === thread.id}
                            names={names}
                            people={people}
                            canDeleteAny={canDeleteAny}
                            actions={actions}
                            onActivate={() => onOpen(thread)}
                        />
                    </div>
                ))}
            </div>
        </aside>
    );
}
