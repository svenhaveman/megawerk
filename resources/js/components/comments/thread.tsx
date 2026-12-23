import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { type CommentData, type Draft, type Person, type Thread } from '@/hooks/use-comments';
import { useInitials } from '@/hooks/use-initials';
import { colorFor } from '@/lib/colors';
import { formatDate } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { Check, MoreVertical, RotateCcw } from 'lucide-react';
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/** Comment threads, shared by Docs (in the margin) and Sheets (on cells). */
export const EMPTY_DRAFT: Draft = { body: '', mentions: [] };

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function Avatar({ id, name }: { id: number; name: string }) {
    const initials = useInitials();
    return (
        <span
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium text-white"
            style={{ background: colorFor(id) }}
        >
            {initials(name)}
        </span>
    );
}

/** Comment text with @mentions of known people highlighted. */
function CommentBody({ body, names }: { body: string; names: string[] }) {
    const parts = useMemo(() => {
        if (!names.length) return [body];
        const pattern = new RegExp(
            `(@(?:${[...names]
                .sort((a, b) => b.length - a.length)
                .map(escapeRegExp)
                .join('|')}))`,
            'g',
        );
        return body.split(pattern);
    }, [body, names]);

    return (
        <p className="text-sm break-words whitespace-pre-wrap">
            {parts.map((part, index) =>
                index % 2 === 1 ? (
                    <span key={index} className="bg-primary/10 text-primary rounded px-0.5 font-medium">
                        {part}
                    </span>
                ) : (
                    part
                ),
            )}
        </p>
    );
}

interface MentionInputProps {
    people: Person[];
    value: Draft;
    onChange: (draft: Draft) => void;
    onSubmit: () => void;
    onCancel: () => void;
    placeholder: string;
    submitLabel: string;
    autoFocus?: boolean;
    busy?: boolean;
}

/** A textarea that suggests people after "@" and remembers who was mentioned. */
export function MentionInput({ people, value, onChange, onSubmit, onCancel, placeholder, submitLabel, autoFocus, busy }: MentionInputProps) {
    const textarea = useRef<HTMLTextAreaElement>(null);
    const [query, setQuery] = useState<string | null>(null);
    const [highlight, setHighlight] = useState(0);

    const matches =
        query === null ? [] : people.filter((person) => `${person.name} ${person.email}`.toLowerCase().includes(query.toLowerCase())).slice(0, 5);

    const detect = (text: string, caret: number) => {
        const match = text.slice(0, caret).match(/(?:^|\s)@([^\s@]*)$/);
        setQuery(match ? match[1] : null);
        setHighlight(0);
    };

    const pick = (person: Person) => {
        const element = textarea.current!;
        const caret = element.selectionStart;
        const before = value.body.slice(0, caret).replace(/@([^\s@]*)$/, `@${person.name} `);
        onChange({ body: before + value.body.slice(caret), mentions: [...new Set([...value.mentions, person.id])] });
        setQuery(null);
        setTimeout(() => {
            element.focus();
            element.setSelectionRange(before.length, before.length);
        });
    };

    const submit = () => {
        if (!value.body.trim() || busy) return;
        // Keep only mentions whose name is still in the text.
        const kept = value.mentions.filter((id) => value.body.includes(`@${people.find((person) => person.id === id)?.name}`));
        onChange({ ...value, mentions: kept });
        onSubmit();
    };

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (matches.length) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setHighlight((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
                return;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault();
                pick(matches[highlight]);
                return;
            }
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            if (query !== null) setQuery(null);
            else onCancel();
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
        }
    };

    return (
        <div className="relative space-y-2" onClick={(event) => event.stopPropagation()}>
            <textarea
                ref={textarea}
                autoFocus={autoFocus}
                rows={2}
                value={value.body}
                placeholder={placeholder}
                aria-label={placeholder}
                onChange={(event) => {
                    onChange({ ...value, body: event.target.value });
                    detect(event.target.value, event.target.selectionStart);
                }}
                onKeyDown={onKeyDown}
                className="border-foreground/20 bg-background focus:border-primary field-sizing-content max-h-48 min-h-9 w-full resize-none rounded-full border px-3 py-1.5 text-sm outline-none focus:rounded-lg"
            />
            {matches.length > 0 && (
                <ul className="bg-popover absolute top-10 left-0 z-30 w-full overflow-hidden rounded-lg border py-1 shadow-lg" role="listbox">
                    {matches.map((person, index) => (
                        <li key={person.id} role="option" aria-selected={index === highlight}>
                            <button
                                type="button"
                                onMouseDown={(event) => (event.preventDefault(), pick(person))}
                                className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm', index === highlight && 'bg-muted')}
                            >
                                <Avatar id={person.id} name={person.name} />
                                <span className="min-w-0">
                                    <span className="block truncate font-medium">{person.name}</span>
                                    <span className="text-muted-foreground block truncate text-xs">{person.email}</span>
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {value.body.trim() && (
                <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" className="rounded-full" onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button size="sm" className="rounded-full" disabled={busy} onClick={submit}>
                        {submitLabel}
                    </Button>
                </div>
            )}
        </div>
    );
}

export interface CommentActions {
    reply: (thread: string, draft: Draft) => Promise<boolean>;
    edit: (comment: string, body: string) => Promise<boolean>;
    remove: (comment: string) => Promise<boolean>;
    resolve: (thread: string) => Promise<boolean>;
    reopen: (thread: string) => Promise<boolean>;
}

function CommentEntry({
    comment,
    names,
    canDelete,
    actions,
    headerExtra,
}: {
    comment: CommentData;
    names: string[];
    canDelete: boolean;
    actions: CommentActions;
    headerExtra?: ReactNode;
}) {
    const [editing, setEditing] = useState<string | null>(null);

    return (
        <div className="space-y-1.5">
            <div className="flex items-center gap-2">
                <Avatar id={comment.author.id} name={comment.author.name} />
                <div className="min-w-0 flex-1 leading-tight">
                    <p className="truncate text-sm font-medium">{comment.author.name}</p>
                    <p className="text-muted-foreground text-xs">
                        {formatDate(comment.created_at)}
                        {comment.edited && ' (edited)'}
                    </p>
                </div>
                {headerExtra}
                {(comment.mine || canDelete) && (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            className="text-muted-foreground hover:bg-muted rounded-full p-1"
                            aria-label="Comment actions"
                            onClick={(event) => event.stopPropagation()}
                        >
                            <MoreVertical className="size-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {comment.mine && <DropdownMenuItem onSelect={() => setEditing(comment.body)}>Edit</DropdownMenuItem>}
                            <DropdownMenuItem onSelect={() => actions.remove(comment.id)}>Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
            {editing !== null ? (
                <MentionInput
                    autoFocus
                    people={[]}
                    value={{ body: editing, mentions: [] }}
                    onChange={(draft) => setEditing(draft.body)}
                    onCancel={() => setEditing(null)}
                    onSubmit={() => actions.edit(comment.id, editing).then((saved) => saved && setEditing(null))}
                    placeholder="Edit comment"
                    submitLabel="Save"
                />
            ) : (
                <CommentBody body={comment.body} names={names} />
            )}
        </div>
    );
}

export function ThreadCard({
    thread,
    context,
    active,
    names,
    people,
    canDeleteAny,
    actions,
    onActivate,
}: {
    thread: Thread<unknown>;
    /** What the thread is about: the quoted text, the cell, or why it is gone. */
    context: ReactNode;
    active: boolean;
    names: string[];
    people: Person[];
    canDeleteAny: boolean;
    actions: CommentActions;
    onActivate: () => void;
}) {
    const [reply, setReply] = useState<Draft>(EMPTY_DRAFT);
    const [busy, setBusy] = useState(false);

    const sendReply = async () => {
        setBusy(true);
        if (await actions.reply(thread.id, reply)) setReply(EMPTY_DRAFT);
        setBusy(false);
    };

    return (
        <article
            id={`comment-${thread.id}`}
            onClick={onActivate}
            className={cn(
                'bg-background space-y-3 rounded-xl border p-3 transition-[box-shadow,transform]',
                active ? '-translate-x-2 shadow-lg' : 'cursor-pointer shadow-sm hover:shadow',
                thread.resolved && 'opacity-70',
            )}
        >
            {context}
            <CommentEntry
                comment={thread}
                names={names}
                canDelete={canDeleteAny}
                actions={actions}
                headerExtra={
                    thread.resolved ? (
                        <button
                            className="text-muted-foreground hover:bg-muted rounded-full p-1"
                            aria-label="Re-open"
                            title="Re-open"
                            onClick={(event) => (event.stopPropagation(), actions.reopen(thread.id))}
                        >
                            <RotateCcw className="size-4" />
                        </button>
                    ) : (
                        <button
                            className="text-primary hover:bg-primary/10 rounded-full p-1"
                            aria-label="Resolve"
                            title="Mark as resolved and hide discussion"
                            onClick={(event) => (event.stopPropagation(), actions.resolve(thread.id))}
                        >
                            <Check className="size-4" />
                        </button>
                    )
                }
            />
            {thread.replies.map((comment) => (
                <CommentEntry key={comment.id} comment={comment} names={names} canDelete={canDeleteAny} actions={actions} />
            ))}
            {active && (
                <MentionInput
                    people={people}
                    value={reply}
                    onChange={setReply}
                    onSubmit={sendReply}
                    onCancel={() => setReply(EMPTY_DRAFT)}
                    placeholder="Reply or add others with @"
                    submitLabel="Reply"
                    busy={busy}
                />
            )}
        </article>
    );
}

/** The line above a thread saying what it refers to. */
export function ThreadContext({ text, gone }: { text: string; gone?: string | false }) {
    return gone ? (
        <p className="bg-muted text-muted-foreground rounded px-2 py-1 text-xs">{gone}</p>
    ) : (
        <p className="text-muted-foreground truncate border-l-2 border-amber-400 pl-2 text-xs" title={text}>
            {text}
        </p>
    );
}
