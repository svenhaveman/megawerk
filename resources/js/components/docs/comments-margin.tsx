import { Avatar, EMPTY_DRAFT, MentionInput, ThreadCard, ThreadContext, type CommentActions } from '@/components/comments/thread';
import { type Draft, type Person, type Thread } from '@/hooks/use-comments';
import { colorFor } from '@/lib/colors';
import { type CommentsStorage, type Range } from '@/lib/docs/comments';
import { collectSuggestions, type Suggestion } from '@/lib/docs/suggestions';
import { formatDate } from '@/lib/drive';
import { applySuggestion, revertSuggestion, selectSuggestion } from '@handlewithcare/prosemirror-suggest-changes';
import { useEditorState, type Editor } from '@tiptap/react';
import { Check, MessageSquarePlus, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

const GAP = 8;

interface MarginProps {
    editor: Editor;
    threads: Thread[];
    people: Person[];
    me: { id: number; name: string };
    canComment: boolean;
    canDeleteAny: boolean;
    showResolved: boolean;
    active: string | null;
    onActivate: (id: string | null) => void;
    draft: Range | null;
    onStartDraft: () => void;
    onCancelDraft: () => void;
    onSubmitDraft: (draft: Draft) => Promise<boolean>;
    actions: CommentActions;
    error: string | null;
    /** Editors can accept and reject suggestions. */
    canReview: boolean;
}

function SuggestionCard({ suggestion, name, canReview, editor }: { suggestion: Suggestion; name: string; canReview: boolean; editor: Editor }) {
    const run = (command: typeof applySuggestion) => command(suggestion.id)(editor.state, editor.view.dispatch);
    const quote = (text: string) => `“${text.length > 120 ? `${text.slice(0, 120)}…` : text}”`;

    const summary =
        suggestion.inserted && suggestion.deleted ? (
            <>
                Replace <del className="text-muted-foreground">{quote(suggestion.deleted)}</del> with <strong>{quote(suggestion.inserted)}</strong>
            </>
        ) : suggestion.inserted ? (
            <>
                Add <strong>{quote(suggestion.inserted)}</strong>
            </>
        ) : suggestion.deleted ? (
            <>
                Delete <del className="text-muted-foreground">{quote(suggestion.deleted)}</del>
            </>
        ) : (
            'Format change'
        );

    return (
        <article
            onClick={() => selectSuggestion(suggestion.id)(editor.state, editor.view.dispatch)}
            className="bg-background cursor-pointer space-y-2 rounded-xl border p-3 shadow-sm hover:shadow"
            style={{ borderLeft: `3px solid ${suggestion.author !== null ? colorFor(suggestion.author) : 'currentColor'}` }}
        >
            <div className="flex items-center gap-2">
                <Avatar id={suggestion.author ?? 0} name={name} />
                <div className="min-w-0 flex-1 leading-tight">
                    <p className="truncate text-sm font-medium">{name}</p>
                    {suggestion.at && <p className="text-muted-foreground text-xs">{formatDate(suggestion.at.toISOString())}</p>}
                </div>
                {canReview && (
                    <>
                        <button
                            className="text-primary hover:bg-primary/10 rounded-full p-1"
                            aria-label="Accept suggestion"
                            title="Accept suggestion"
                            onClick={(event) => (event.stopPropagation(), run(applySuggestion))}
                        >
                            <Check className="size-4" />
                        </button>
                        <button
                            className="text-muted-foreground hover:bg-muted rounded-full p-1"
                            aria-label="Reject suggestion"
                            title="Reject suggestion"
                            onClick={(event) => (event.stopPropagation(), run(revertSuggestion))}
                        >
                            <X className="size-4" />
                        </button>
                    </>
                )}
            </div>
            <p className="text-sm break-words">{summary}</p>
        </article>
    );
}

/** The comment column beside the page: each card sits level with its text where possible. */
export function CommentsMargin(props: MarginProps) {
    const { editor, threads, people, me, canComment, canDeleteAny, showResolved, active, onActivate, draft, actions } = props;
    const column = useRef<HTMLDivElement>(null);
    const cards = useRef(new Map<string, HTMLElement>());
    const [layout, setLayout] = useState<{ tops: Record<string, number>; selection: number | null; height: number }>({
        tops: {},
        selection: null,
        height: 0,
    });
    const [tick, setTick] = useState(0);
    const [newComment, setNewComment] = useState<Draft>(EMPTY_DRAFT);
    const [busy, setBusy] = useState(false);

    const names = useMemo(() => [...people.map((person) => person.name), me.name], [people, me.name]);
    const ranges = (editor.storage as unknown as { comments: CommentsStorage }).comments.ranges;
    const visible = threads.filter((thread) => showResolved || !thread.resolved);
    const suggestions = useEditorState({
        editor,
        selector: ({ editor }) => collectSuggestions(editor.state.doc),
        equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    });
    const nameOf = (author: number | null) => (author === me.id ? me.name : (people.find((person) => person.id === author)?.name ?? 'Someone'));

    useEffect(() => {
        // Coalesce bursts of transactions into one re-measure (a timer also runs in background tabs).
        let timer: ReturnType<typeof setTimeout> | undefined;
        const bump = () => {
            clearTimeout(timer);
            timer = setTimeout(() => setTick((value) => value + 1), 16);
        };
        editor.on('transaction', bump);
        window.addEventListener('resize', bump);
        return () => {
            clearTimeout(timer);
            editor.off('transaction', bump);
            window.removeEventListener('resize', bump);
        };
    }, [editor]);

    useLayoutEffect(() => {
        if (!column.current) return;
        const base = column.current.getBoundingClientRect().top;
        const topOf = (pos: number) => {
            try {
                return editor.view.coordsAtPos(pos).top - base;
            } catch {
                return null;
            }
        };

        const wanted = [
            ...(draft ? [{ id: 'draft', top: topOf(draft.from) ?? 0 }] : []),
            ...visible.map((thread) => ({ id: thread.id, top: ranges[thread.id] ? (topOf(ranges[thread.id]!.from) ?? Infinity) : Infinity })),
            ...suggestions.map((suggestion) => ({ id: `suggestion:${suggestion.id}`, top: topOf(suggestion.from + 1) ?? Infinity })),
        ].sort((a, b) => a.top - b.top);

        // Stack top-down: a card sits level with its text unless the one above is in the way.
        const tops: Record<string, number> = {};
        let next = 0;
        for (const { id, top } of wanted) {
            tops[id] = Math.max(Number.isFinite(top) ? top : next, next);
            next = tops[id] + (cards.current.get(id)?.offsetHeight ?? 120) + GAP;
        }

        const { from, to } = editor.state.selection;
        const selection = canComment && !draft && from !== to ? topOf(from) : null;
        const height = next;

        setLayout((current) => (JSON.stringify(current) === JSON.stringify({ tops, selection, height }) ? current : { tops, selection, height }));
    }, [tick, threads, draft, active, showResolved, editor, canComment, ranges, visible, suggestions]);

    const register = (id: string) => (element: HTMLElement | null) => {
        if (element) cards.current.set(id, element);
        else cards.current.delete(id);
    };

    const submitDraft = async () => {
        setBusy(true);
        if (await props.onSubmitDraft(newComment)) setNewComment(EMPTY_DRAFT);
        setBusy(false);
    };

    return (
        <aside ref={column} className="relative mt-3 w-72 shrink-0 print:hidden" style={{ minHeight: layout.height }} aria-label="Comments">
            {props.error && <p className="absolute -top-2 right-0 left-0 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{props.error}</p>}

            {layout.selection !== null && (
                <button
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={props.onStartDraft}
                    className="bg-background text-primary absolute -left-4 flex size-9 items-center justify-center rounded-full shadow-md hover:shadow-lg"
                    style={{ top: layout.selection }}
                    aria-label="Add comment"
                    title="Add comment (⌘⌥M)"
                >
                    <MessageSquarePlus className="size-4" />
                </button>
            )}

            {draft && (
                <div
                    ref={register('draft')}
                    className="bg-background absolute right-0 left-0 -translate-x-2 space-y-3 rounded-xl border p-3 shadow-lg"
                    style={{ top: layout.tops.draft ?? 0 }}
                >
                    <div className="flex items-center gap-2">
                        <Avatar id={me.id} name={me.name} />
                        <span className="text-sm font-medium">{me.name}</span>
                    </div>
                    <MentionInput
                        autoFocus
                        people={people}
                        value={newComment}
                        onChange={setNewComment}
                        onSubmit={submitDraft}
                        onCancel={() => (setNewComment(EMPTY_DRAFT), props.onCancelDraft())}
                        placeholder="Comment or add others with @"
                        submitLabel="Comment"
                        busy={busy}
                    />
                </div>
            )}

            {suggestions.map((suggestion) => (
                <div
                    key={`suggestion:${suggestion.id}`}
                    ref={register(`suggestion:${suggestion.id}`)}
                    className="absolute right-0 left-0"
                    style={{ top: layout.tops[`suggestion:${suggestion.id}`] ?? 0 }}
                >
                    <SuggestionCard suggestion={suggestion} name={nameOf(suggestion.author)} canReview={props.canReview} editor={editor} />
                </div>
            ))}

            {visible.map((thread) => (
                <div key={thread.id} ref={register(thread.id)} className="absolute right-0 left-0" style={{ top: layout.tops[thread.id] ?? 0 }}>
                    <ThreadCard
                        thread={thread}
                        context={
                            <ThreadContext text={thread.anchor.exact} gone={!ranges[thread.id] && 'The text this comment was on has been deleted.'} />
                        }
                        active={active === thread.id}
                        names={names}
                        people={people}
                        canDeleteAny={canDeleteAny}
                        actions={actions}
                        onActivate={() => onActivate(thread.id)}
                    />
                </div>
            ))}
        </aside>
    );
}
