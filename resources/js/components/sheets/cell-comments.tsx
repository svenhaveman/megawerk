import { Avatar, type CommentActions, EMPTY_DRAFT, MentionInput, ThreadCard, ThreadContext } from '@/components/comments/thread';
import { Button } from '@/components/ui/button';
import { type Draft, type Person, type Thread } from '@/hooks/use-comments';
import { type CellRef } from '@/lib/sheets/model';
import { cn } from '@/lib/utils';
import { MessageSquare, X } from 'lucide-react';
import { type CSSProperties, useState } from 'react';

interface Shared {
    people: Person[];
    names: string[];
    canDeleteAny: boolean;
    actions: CommentActions;
}

interface CardProps extends Shared {
    /** Open threads on the active cell. */
    threads: Thread<CellRef>[];
    /** Writing the first comment on this cell. */
    drafting: boolean;
    me: { id: number; name: string };
    label: string;
    style: CSSProperties;
    onSubmitDraft: (draft: Draft) => Promise<boolean>;
    onClose: () => void;
}

/** The card beside a commented cell: its threads with a reply box, or the box for a new comment. */
export function CellCommentCard({ threads, drafting, me, label, style, people, names, canDeleteAny, actions, onSubmitDraft, onClose }: CardProps) {
    const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
    const [busy, setBusy] = useState(false);

    const submit = async () => {
        setBusy(true);
        if (await onSubmitDraft(draft)) setDraft(EMPTY_DRAFT);
        setBusy(false);
    };

    return (
        <div
            className="absolute z-30 w-72 space-y-2"
            style={style}
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
        >
            {threads.map((thread) => (
                <ThreadCard
                    key={thread.id}
                    thread={thread}
                    context={<ThreadContext text={label} />}
                    active
                    names={names}
                    people={people}
                    canDeleteAny={canDeleteAny}
                    actions={actions}
                    onActivate={() => undefined}
                />
            ))}
            {drafting && (
                <div className="bg-background space-y-3 rounded-xl border p-3 shadow-lg">
                    <div className="flex items-center gap-2">
                        <Avatar id={me.id} name={me.name} />
                        <p className="min-w-0 flex-1 truncate text-sm font-medium">{me.name}</p>
                        <Button variant="ghost" size="icon" className="size-7" onClick={onClose} aria-label="Cancel comment">
                            <X />
                        </Button>
                    </div>
                    <MentionInput
                        autoFocus
                        people={people}
                        value={draft}
                        onChange={setDraft}
                        onSubmit={submit}
                        onCancel={onClose}
                        placeholder="Comment or add others with @"
                        submitLabel="Comment"
                        busy={busy}
                    />
                </div>
            )}
        </div>
    );
}

interface PanelProps extends Shared {
    threads: (Thread<CellRef> & { where: string | null })[];
    active: string | null;
    error: string | null;
    onOpen: (thread: Thread<CellRef>) => void;
    onClose: () => void;
}

/** All comments in the spreadsheet, newest last, with resolved ones on request. */
export function CommentsPanel({ threads, active, error, people, names, canDeleteAny, actions, onOpen, onClose }: PanelProps) {
    const [showResolved, setShowResolved] = useState(false);
    const shown = threads.filter((thread) => showResolved || !thread.resolved);

    return (
        <aside className="bg-background flex w-80 shrink-0 flex-col border-l" aria-label="Comments">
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
                {shown.length === 0 && (
                    <div className="text-muted-foreground flex flex-col items-center gap-2 px-4 py-10 text-center text-sm">
                        <MessageSquare className="size-6" />
                        {threads.length ? 'No open comments.' : 'Select a cell and choose Insert → Comment to start a discussion.'}
                    </div>
                )}
                {shown.map((thread) => (
                    <div key={thread.id} className={cn(active === thread.id && 'ring-primary rounded-xl ring-2')}>
                        <ThreadCard
                            thread={thread}
                            context={
                                <ThreadContext
                                    text={thread.where ?? ''}
                                    gone={thread.where === null && 'The cell this comment was on has been deleted.'}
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
