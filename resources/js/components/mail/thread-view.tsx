import { Attachments } from '@/components/mail/attachments';
import { ImportantMarker } from '@/components/mail/important-marker';
import { InvitationCard } from '@/components/mail/invitation-card';
import { SenderCard } from '@/components/mail/sender-card';
import { SnoozeMenu } from '@/components/mail/when';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { colorFor } from '@/lib/colors';
import { type Label, mailDate, type Message, personName, spamReason, type Thread, type ThreadAction, unverified, whenLabel } from '@/lib/mail';
import { cn } from '@/lib/utils';
import {
    Archive,
    ArrowLeft,
    Ban,
    BellOff,
    CalendarClock,
    ChevronsDownUp,
    ChevronsUpDown,
    Clock,
    Download,
    Filter,
    Forward,
    ImageOff,
    Inbox,
    MailOpen,
    MoreVertical,
    Printer,
    Reply,
    ReplyAll,
    ShieldAlert,
    ShieldCheck,
    Star,
    Tag,
    Trash2,
    UserPlus,
} from 'lucide-react';
import { useState } from 'react';

/** A message body, isolated in a frame without scripts and sized to its content. */
function Body({ html }: { html: string }) {
    const [height, setHeight] = useState(120);
    const document = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: ${window.location.origin}; style-src 'unsafe-inline'; font-src data:">
<base target="_blank"><style>body{margin:0;font:14px/1.5 Arial,sans-serif;color:#202124;word-wrap:break-word}img{max-width:100%;height:auto}blockquote{margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex;color:#5f6368}</style></head><body>${html}</body></html>`;

    return (
        <iframe
            title="Message"
            sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            srcDoc={document}
            className="w-full border-0 bg-white"
            style={{ height }}
            onLoad={(event) => {
                const body = event.currentTarget.contentDocument?.body;
                if (body) setHeight(Math.min(20_000, body.scrollHeight + 16));
            }}
        />
    );
}

interface Props {
    thread: Thread;
    address: string;
    labels: Label[];
    folder: string;
    onBack: () => void;
    onAction: (action: ThreadAction) => void;
    onUnread: () => void;
    onStar: (starred: boolean) => void;
    onLabel: (label: string, on: boolean) => void;
    onReply: (message: Message, mode: 'reply' | 'all' | 'forward') => void;
    onOpenDraft: (message: Message) => void;
    onSnooze: (until: Date) => void;
    onUnsnooze: () => void;
    /** A scheduled message: cancel it (back to a draft) or send it now. */
    onCancelSend: (message: Message) => void;
    onSendNow: (message: Message) => void;
    onFilterLike: (message: Message) => void;
    onBlock: (message: Message) => void;
    onUnsubscribe: (message: Message) => void;
    onAddContact: (message: Message) => void;
    onEmailTo: (person: { name: string | null; email: string }) => void;
    onSearchFrom: (email: string) => void;
    onNotice: (text: string) => void;
    onShowImages: () => void;
    snoozeOpen?: boolean;
    onSnoozeOpenChange?: (open: boolean) => void;
}

export function ThreadView({
    thread,
    address,
    labels,
    folder,
    onBack,
    onAction,
    onUnread,
    onStar,
    onLabel,
    onReply,
    onOpenDraft,
    onSnooze,
    onUnsnooze,
    onCancelSend,
    onSendNow,
    onFilterLike,
    onBlock,
    onUnsubscribe,
    onAddContact,
    onEmailTo,
    onSearchFrom,
    onNotice,
    onShowImages,
    snoozeOpen,
    onSnoozeOpenChange,
}: Props) {
    const last = thread.messages[thread.messages.length - 1];
    const [open, setOpen] = useState<Set<string>>(
        () =>
            new Set([
                last.id,
                ...thread.messages
                    .filter((message) => !message.draft)
                    .slice(-1)
                    .map((message) => message.id),
            ]),
    );
    const threadLabels = new Set(thread.messages.flatMap((message) => message.labels));
    const starred = thread.messages.some((message) => message.starred);
    const iconButton = (label: string, onClick: () => void, icon: React.ReactNode) => (
        <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label={label} title={label} onClick={onClick}>
            {icon}
        </Button>
    );
    const latestReceived = [...thread.messages].reverse().find((message) => !message.draft) ?? last;
    const snoozedUntil = thread.messages.find((message) => message.snoozed_until)?.snoozed_until;
    const fromSomeoneElse = [...thread.messages].reverse().find((message) => message.from.email !== address) ?? last;
    const important = threadLabels.has('IMPORTANT');
    const muted = threadLabels.has('MUTED');
    const print = () => window.open(route('mail.threads.print', thread.id), '_blank', 'noopener');
    // Long conversations fold their middle into "N older messages"; open ones and drafts stay.
    const [unfolded, setUnfolded] = useState(false);
    const middle = thread.messages.slice(1, -2);
    const foldable = !unfolded && thread.messages.length > 4 && middle.every((message) => !open.has(message.id) && !message.draft);
    const folded = foldable ? middle.length : 0;
    const shown: (Message | 'fold')[] = foldable ? [thread.messages[0], 'fold', ...thread.messages.slice(-2)] : thread.messages;

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-1 border-b px-2 py-1">
                {iconButton('Back to the list', onBack, <ArrowLeft className="size-4" />)}
                {folder === 'trash'
                    ? iconButton('Move to inbox', () => onAction('restore'), <Inbox className="size-4" />)
                    : folder === 'spam'
                      ? iconButton('Not spam', () => onAction('not_spam'), <Inbox className="size-4" />)
                      : threadLabels.has('INBOX')
                        ? iconButton('Archive', () => onAction('archive'), <Archive className="size-4" />)
                        : iconButton('Move to inbox', () => onAction('inbox'), <Inbox className="size-4" />)}
                {folder !== 'spam' && iconButton('Report spam', () => onAction('spam'), <ShieldAlert className="size-4" />)}
                {folder !== 'trash' && iconButton('Delete', () => onAction('trash'), <Trash2 className="size-4" />)}
                {iconButton('Mark as unread', onUnread, <MailOpen className="size-4" />)}
                {snoozedUntil ? (
                    iconButton('Unsnooze', onUnsnooze, <Clock className="size-4 text-amber-600" />)
                ) : (
                    <SnoozeMenu onSnooze={onSnooze} open={snoozeOpen} onOpenChange={onSnoozeOpenChange} />
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label="Labels" title="Labels">
                            <Tag className="size-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                        {labels.length === 0 && <p className="text-muted-foreground px-2 py-1.5 text-xs">No labels yet. Make them in Settings.</p>}
                        {labels.map((label) => (
                            <DropdownMenuItem key={label.id} onSelect={() => onLabel(label.id, !threadLabels.has(label.id))}>
                                <span className="w-4">{threadLabels.has(label.id) ? '✓' : ''}</span>
                                <span className="size-2.5 rounded-full" style={{ background: label.color ?? '#999' }} />
                                {label.name}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label="More" title="More">
                            <MoreVertical className="size-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                        <DropdownMenuItem onSelect={() => onAction(important ? 'not_important' : 'important')}>
                            <ImportantMarker on={!important} /> {important ? 'Mark as not important' : 'Mark as important'}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onAction(muted ? 'unmute' : 'mute')}>
                            <BellOff /> {muted ? 'Unmute' : 'Mute'}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onFilterLike(fromSomeoneElse)}>
                            <Filter /> Filter messages like these
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            onSelect={() => setOpen(new Set(thread.messages.filter((message) => !message.draft).map((message) => message.id)))}
                        >
                            <ChevronsUpDown /> Expand all
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setOpen(new Set())}>
                            <ChevronsDownUp /> Collapse all
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={print}>
                            <Printer /> Print all
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            {snoozedUntil && (
                <div className="flex items-center gap-3 border-b bg-amber-50 px-6 py-2 text-sm dark:bg-amber-950" role="status">
                    <Clock className="size-4" /> Snoozed until {whenLabel(snoozedUntil)}
                    <button className="ml-auto underline" onClick={onUnsnooze}>
                        Unsnooze
                    </button>
                </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                <div className="mb-4 flex items-start gap-3">
                    <h1 className="min-w-0 flex-1 text-[22px] leading-tight">
                        {thread.subject || '(no subject)'}
                        <button
                            type="button"
                            aria-label={important ? 'Mark as not important' : 'Mark as important'}
                            title={important ? 'Important. Click to mark as not important.' : 'Click to mark as important.'}
                            onClick={() => onAction(important ? 'not_important' : 'important')}
                            className="ml-2 inline-flex align-middle"
                        >
                            <ImportantMarker on={important} />
                        </button>
                        {muted && <span className="bg-muted text-muted-foreground ml-2 rounded px-2 py-0.5 align-middle text-xs">Muted</span>}
                    </h1>
                    {labels
                        .filter((label) => threadLabels.has(label.id))
                        .map((label) => (
                            <span key={label.id} className="rounded px-2 py-0.5 text-xs" style={{ background: `${label.color ?? '#999999'}33` }}>
                                {label.name}
                            </span>
                        ))}
                    <button
                        type="button"
                        aria-label={starred ? 'Unstar' : 'Star'}
                        onClick={() => onStar(!starred)}
                        className="text-muted-foreground hover:text-amber-500"
                    >
                        <Star className={cn('size-5', starred && 'fill-amber-400 text-amber-500')} />
                    </button>
                </div>

                <ol className="space-y-2">
                    {shown.map((entry) => {
                        if (entry === 'fold')
                            return (
                                <li key="fold">
                                    <button
                                        type="button"
                                        className="text-muted-foreground hover:bg-muted flex w-full items-center gap-3 rounded-lg border border-dashed px-4 py-2 text-sm"
                                        onClick={() => setUnfolded(true)}
                                    >
                                        <span className="bg-muted flex size-7 items-center justify-center rounded-full text-xs font-medium">
                                            {folded}
                                        </span>
                                        {folded} older {folded === 1 ? 'message' : 'messages'}
                                    </button>
                                </li>
                            );
                        const message = entry;
                        const expanded = open.has(message.id);
                        const mine = message.from.email === address;
                        const toggle = () =>
                            message.draft
                                ? onOpenDraft(message)
                                : setOpen(
                                      (current) =>
                                          new Set(
                                              current.has(message.id) ? [...current].filter((id) => id !== message.id) : [...current, message.id],
                                          ),
                                  );
                        return (
                            <li key={message.id} className="rounded-lg border">
                                <div className="flex items-start gap-1 py-3 pr-2 pl-4">
                                    <button
                                        type="button"
                                        className="flex min-w-36 flex-1 items-start gap-3 text-left"
                                        onClick={toggle}
                                        aria-expanded={expanded}
                                    >
                                        {thread.photos?.[message.from.email.toLowerCase()] ? (
                                            <img
                                                src={thread.photos[message.from.email.toLowerCase()]}
                                                alt=""
                                                className="size-9 shrink-0 rounded-full object-cover"
                                            />
                                        ) : (
                                            initial(message, 'size-9 text-sm')
                                        )}
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-baseline gap-2">
                                                {message.draft || mine ? (
                                                    <span className="truncate font-medium" title={message.from.email}>
                                                        {message.draft ? <span className="text-red-600">Draft</span> : 'me'}
                                                    </span>
                                                ) : (
                                                    <SenderCard
                                                        person={message.from}
                                                        avatar={initial(message, 'size-14 text-lg')}
                                                        onEmail={() => onEmailTo(message.from)}
                                                        onSearch={() => onSearchFrom(message.from.email)}
                                                        onAddContact={() => onAddContact(message)}
                                                    >
                                                        <span className="truncate font-medium hover:underline">{personName(message.from)}</span>
                                                    </SenderCard>
                                                )}
                                                {expanded && (
                                                    <span className="text-muted-foreground truncate text-xs">&lt;{message.from.email}&gt;</span>
                                                )}
                                            </span>
                                            <span className="text-muted-foreground block truncate text-xs">
                                                {expanded
                                                    ? `to ${[...message.to, ...message.cc].map((person) => (person.email === address ? 'me' : personName(person))).join(', ')}${message.bcc.length ? `, bcc: ${message.bcc.map(personName).join(', ')}` : ''}`
                                                    : message.snippet}
                                            </span>
                                        </span>
                                    </button>
                                    {expanded && message.unsubscribe && !mine && (
                                        <button
                                            type="button"
                                            className="text-muted-foreground hover:text-foreground shrink-0 pt-1 text-xs underline"
                                            onClick={() => onUnsubscribe(message)}
                                        >
                                            Unsubscribe
                                        </button>
                                    )}
                                    <span className="text-muted-foreground shrink-0 pt-1 text-xs">{mailDate(message.sent_at, true)}</span>
                                    {expanded && !message.draft && (
                                        <>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="size-8 shrink-0 rounded-full"
                                                aria-label="Reply"
                                                title="Reply"
                                                onClick={() => onReply(message, 'reply')}
                                            >
                                                <Reply />
                                            </Button>
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-8 shrink-0 rounded-full"
                                                        aria-label="More for this message"
                                                    >
                                                        <MoreVertical />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end">
                                                    <DropdownMenuItem onSelect={() => onReply(message, 'reply')}>
                                                        <Reply /> Reply
                                                    </DropdownMenuItem>
                                                    {[...message.to, ...message.cc].length > 1 && (
                                                        <DropdownMenuItem onSelect={() => onReply(message, 'all')}>
                                                            <ReplyAll /> Reply all
                                                        </DropdownMenuItem>
                                                    )}
                                                    <DropdownMenuItem onSelect={() => onReply(message, 'forward')}>
                                                        <Forward /> Forward
                                                    </DropdownMenuItem>
                                                    <DropdownMenuSeparator />
                                                    <DropdownMenuItem asChild>
                                                        <a href={route('mail.messages.download', message.id)}>
                                                            <Download /> Download message
                                                        </a>
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onSelect={print}>
                                                        <Printer /> Print
                                                    </DropdownMenuItem>
                                                    {!mine && (
                                                        <>
                                                            <DropdownMenuSeparator />
                                                            <DropdownMenuItem onSelect={() => onFilterLike(message)}>
                                                                <Filter /> Filter messages like this
                                                            </DropdownMenuItem>
                                                            <DropdownMenuItem onSelect={() => onAddContact(message)}>
                                                                <UserPlus /> Add “{personName(message.from)}” to Contacts
                                                            </DropdownMenuItem>
                                                            <DropdownMenuItem onSelect={() => onBlock(message)}>
                                                                <Ban /> Block “{personName(message.from)}”
                                                            </DropdownMenuItem>
                                                        </>
                                                    )}
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </>
                                    )}
                                </div>
                                {message.scheduled_at && (
                                    <div className="mx-4 mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-blue-50 px-3 py-2 text-sm dark:bg-blue-950">
                                        <CalendarClock className="size-4" /> Send scheduled for {whenLabel(message.scheduled_at)}
                                        <span className="ml-auto flex gap-3">
                                            <button className="underline" onClick={() => onSendNow(message)}>
                                                Send now
                                            </button>
                                            <button className="underline" onClick={() => onCancelSend(message)}>
                                                Cancel send
                                            </button>
                                        </span>
                                    </div>
                                )}
                                {expanded && !message.draft && (
                                    <div className="px-4 pb-4 pl-16">
                                        {message.labels.includes('SPAM') && spamReason(message) && (
                                            <p
                                                className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100"
                                                role="note"
                                            >
                                                <b>Why is this message in Spam?</b> {spamReason(message)}
                                            </p>
                                        )}
                                        {unverified(message) && !message.auth?.spam_reason && (
                                            <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950" role="note">
                                                <b>Be careful with this message.</b> It couldn’t be verified that it came from{' '}
                                                {message.from.email.split('@')[1]}.
                                            </p>
                                        )}
                                        {message.auth && (message.auth.spf || message.auth.dkim) && (
                                            <p className="text-muted-foreground mb-2 flex flex-wrap items-center gap-x-3 text-xs">
                                                <ShieldCheck className="size-3.5" />
                                                {message.auth.mailfrom && <span>mailed-by: {message.auth.mailfrom}</span>}
                                                {message.auth.dkim === 'pass' && message.auth.dkim_domain && (
                                                    <span>signed-by: {message.auth.dkim_domain}</span>
                                                )}
                                                <span>
                                                    SPF {message.auth.spf ?? 'none'} · DKIM {message.auth.dkim ?? 'none'} · DMARC{' '}
                                                    {message.auth.dmarc ?? 'none'}
                                                </span>
                                            </p>
                                        )}
                                        {message.images_blocked && (
                                            <p className="bg-muted mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
                                                <ImageOff className="size-4" /> Images in this message are hidden.
                                                <button className="underline" onClick={onShowImages}>
                                                    Display images
                                                </button>
                                            </p>
                                        )}
                                        {message.invitation && <InvitationCard invitation={message.invitation} />}
                                        <Body html={message.html ?? ''} />
                                        {message.attachments.length > 0 && <Attachments attachments={message.attachments} onNotice={onNotice} />}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ol>
                {/* One row under the conversation. */}
                {!latestReceived.draft && (
                    <div className="mt-4 flex flex-wrap gap-2 pl-12">
                        <Button variant="outline" className="rounded-full" onClick={() => onReply(latestReceived, 'reply')}>
                            <Reply /> Reply
                        </Button>
                        {[...latestReceived.to, ...latestReceived.cc].length > 1 && (
                            <Button variant="outline" className="rounded-full" onClick={() => onReply(latestReceived, 'all')}>
                                <ReplyAll /> Reply all
                            </Button>
                        )}
                        <Button variant="outline" className="rounded-full" onClick={() => onReply(latestReceived, 'forward')}>
                            <Forward /> Forward
                        </Button>
                    </div>
                )}
            </div>
        </div>
    );
}

/** A sender without a photo: their initial on a colour of their own. */
function initial(message: Message, size: string) {
    return (
        <span
            className={cn('flex shrink-0 items-center justify-center rounded-full font-medium text-white', size)}
            style={{ background: colorFor([...message.from.email].reduce((sum, char) => sum + char.charCodeAt(0), 0)) }}
        >
            {personName(message.from).slice(0, 1).toUpperCase()}
        </span>
    );
}
