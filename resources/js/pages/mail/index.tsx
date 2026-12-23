import { Composer, type ComposeStart, type MailTemplate, type Signature } from '@/components/mail/composer';
import { ImportantIcon, ImportantMarker } from '@/components/mail/important-marker';
import { type InboxLayout, MailSettings } from '@/components/mail/mail-settings';
import { ShortcutsHelp } from '@/components/mail/shortcuts-help';
import { ThreadView } from '@/components/mail/thread-view';
import { SnoozeMenu } from '@/components/mail/when';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import { requestJson } from '@/lib/drive';
import {
    cancelMessage,
    CATEGORY_TABS,
    changeThreads,
    deleteThreads,
    type FilterCriteria,
    FOLDERS,
    forwardBlock,
    type ForwardingAddress,
    type Label,
    labelTree,
    loadThread,
    mailDate,
    type MailFilter,
    type Message,
    personName,
    quote,
    releaseMessage,
    type SendResult,
    type Thread,
    type ThreadAction,
    type ThreadSummary,
    type Vacation,
    whenLabel,
} from '@/lib/mail';
import { cn } from '@/lib/utils';
import { Head, Link, router } from '@inertiajs/react';
import {
    Archive,
    BellOff,
    CalendarClock,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    Clock,
    File,
    FolderInput,
    Inbox,
    Mail,
    MailOpen,
    MoreVertical,
    Paperclip,
    Pencil,
    RefreshCw,
    Search,
    Send,
    Settings,
    ShieldAlert,
    Star,
    Tag,
    Trash2,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface Props {
    folder: string;
    query: string;
    page: number;
    more: boolean;
    threads: ThreadSummary[];
    /** Mail to answer and sent mail to follow up on, at the top of the inbox. */
    nudges: { thread_id: string; kind: 'reply' | 'follow_up'; days: number; subject: string; people: string }[];
    labels: Label[];
    counts: { inbox: number; drafts: number; spam: number; scheduled: number; labels: Record<string, number>; categories: Record<string, number> };
    /** The inbox tab shown, when categories are on. */
    category: string | null;
    settings: InboxLayout & {
        signature: string;
        signatures: Signature[];
        signature_new: string | null;
        signature_reply: string | null;
        address_signatures: Record<string, { new?: string | null; reply?: string | null }>;
        templates: MailTemplate[];
        addresses: string[];
        vacation: Vacation;
        undo_seconds: number;
        blocked: string[];
        ask_images: boolean;
        forward_to: string | null;
        forward_keep: string;
    };
    filters: MailFilter[];
    forwarding: ForwardingAddress[];
    address: string;
    outsideHeld: boolean;
}

const FOLDER_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
    inbox: Inbox,
    starred: Star,
    snoozed: Clock,
    important: ImportantIcon,
    sent: Send,
    scheduled: CalendarClock,
    drafts: File,
    all: Mail,
    spam: ShieldAlert,
    trash: Trash2,
};
const prefix = (start: string, subject: string) => (subject.toLowerCase().startsWith(start.toLowerCase()) ? subject : `${start} ${subject}`);

/** Just sent: held for the undo window (or scheduled), with Undo and View message. */
interface Outbox {
    result: SendResult;
    // Retrying: the mail service couldn't take it yet; it stays in the outbox and goes out on a later try.
    state: 'sending' | 'sent' | 'scheduled' | 'retrying';
}

export default function MailIndex({
    folder,
    query,
    page,
    more,
    threads,
    nudges,
    labels,
    counts,
    category,
    settings,
    filters,
    forwarding,
    address,
    outsideHeld,
}: Props) {
    const [search, setSearch] = useState(query);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [cursor, setCursor] = useState(0);
    const [thread, setThread] = useState<Thread | null>(null);
    const [compose, setCompose] = useState<ComposeStart | null>(null);
    // Label list: parents folded shut, and hidden labels shown ("More").
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
    const [moreLabels, setMoreLabels] = useState(false);
    // Mail opened to write to someone (from Contacts): ?compose=address.
    useEffect(() => {
        const to = new URLSearchParams(window.location.search).get('compose');
        if (!to) return;
        setCompose({ key: `to-${Date.now()}`, to: [{ email: to, name: null }] });
        const url = new URL(window.location.href);
        url.searchParams.delete('compose');
        window.history.replaceState(window.history.state, '', url);
    }, []);
    const [settingsOpen, setSettingsOpen] = useState<false | { tab?: 'filters'; filter?: FilterCriteria }>(false);
    const [snoozeOpen, setSnoozeOpen] = useState(false);
    const [helpOpen, setHelpOpen] = useState(false);
    // The first key of a two-key shortcut (g then i, * then a), for a moment.
    const pending = useRef<{ key: string; at: number } | null>(null);
    const [outbox, setOutbox] = useState<Outbox | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const searchBox = useRef<HTMLInputElement>(null);

    const go = (params: Record<string, string | number | undefined>) =>
        router.get(
            route('mail.index'),
            Object.fromEntries(Object.entries({ folder, ...params }).filter(([, value]) => value !== undefined && value !== '')),
            {
                preserveState: false,
            },
        );
    const refresh = useCallback(() => router.reload({ only: ['threads', 'counts', 'more'] }), []);

    // New mail shows up without reloading the page.
    useEffect(() => {
        const timer = window.setInterval(() => !document.hidden && refresh(), 30_000);
        return () => window.clearInterval(timer);
    }, [refresh]);

    const open = async (summary: ThreadSummary) => {
        const loaded = await loadThread(summary.id);
        if (summary.draft && loaded.messages.every((message) => message.draft)) return openDraft(loaded.messages[loaded.messages.length - 1]);
        setThread(loaded);
        window.history.replaceState(null, '', route('mail.index', { folder, thread: summary.id, ...(query ? { q: query } : {}) }));
        if (summary.unread) refresh();
    };
    const close = () => {
        setThread(null);
        window.history.replaceState(null, '', route('mail.index', { folder, ...(query ? { q: query } : {}) }));
    };

    // A link to a thread (?thread=…) opens it.
    useEffect(() => {
        const id = new URLSearchParams(window.location.search).get('thread');
        if (id) loadThread(id).then(setThread, () => undefined);
    }, []);

    const act = async (ids: string[], change: Parameters<typeof changeThreads>[1], message?: string) => {
        if (!ids.length) return;
        await changeThreads(ids, change);
        setSelected(new Set());
        if (message) setNotice(message);
        if (thread && ids.includes(thread.id) && change.action) {
            // Marking and unmuting keep you in the conversation; everything else takes it out of view.
            if (['important', 'not_important', 'unmute', 'unsnooze'].includes(change.action)) loadThread(thread.id).then(setThread, () => undefined);
            else close();
        }
        refresh();
    };
    const actionMessage: Record<ThreadAction, string> = {
        archive: 'Conversation archived.',
        inbox: 'Moved to Inbox.',
        trash: 'Moved to Trash.',
        restore: 'Moved to Inbox.',
        spam: 'Reported as spam.',
        not_spam: 'Moved to Inbox.',
        unsnooze: 'Conversation unsnoozed.',
        important: 'Marked as important.',
        not_important: 'Marked as not important.',
        mute: 'Conversation muted.',
        unmute: 'Conversation unmuted.',
    };
    const snooze = (ids: string[], until: Date) =>
        act(ids, { action: 'snooze', until: until.toISOString() }, `Snoozed until ${whenLabel(until)}.`).then(
            () => thread && ids.includes(thread.id) && close(),
        );

    // The undo window: when it's over, the message goes (the minute tick sends it too, should this tab close).
    const releases = useRef(new Map<string, number>());
    const openThread = useRef(thread);
    openThread.current = thread;
    const sent = (result: SendResult) => {
        setOutbox({ result, state: result.scheduled_at ? 'scheduled' : 'sending' });
        refresh();
        if (!result.undo_until) return;
        const timer = window.setTimeout(
            () => {
                releases.current.delete(result.id);
                const settle = (state: Outbox['state']) => {
                    setOutbox((current) => (current?.result.id === result.id ? { ...current, state } : current));
                    refresh();
                    if (openThread.current) loadThread(openThread.current.id).then(setThread, () => undefined);
                };
                void releaseMessage(result.id).then(
                    (released) => settle(released.retrying ? 'retrying' : 'sent'),
                    () => settle('retrying'),
                );
            },
            Math.max(0, new Date(result.undo_until).getTime() - Date.now()),
        );
        releases.current.set(result.id, timer);
    };
    useEffect(() => {
        if (outbox?.state === 'sending') return;
        const timer = window.setTimeout(() => setOutbox(null), 8_000);
        return () => window.clearTimeout(timer);
    }, [outbox]);

    const undo = async (id: string) => {
        window.clearTimeout(releases.current.get(id));
        releases.current.delete(id);
        setOutbox(null);
        try {
            const draft = await cancelMessage(id);
            if (openThread.current?.messages.some((message) => message.id === id)) close();
            openDraft(draft);
        } catch (error) {
            setNotice((error as Error).message);
        }
        refresh();
    };
    const block = async (email: string, name: string | null) => {
        if (!confirm(`Block ${name || email}? Their messages will go to Spam.`)) return;
        await requestJson('POST', route('mail.blocked.store'), { email });
        setNotice(`${name || email} is blocked. Unblock them in Settings → Filters and blocked addresses.`);
        router.reload({ only: ['settings'] });
    };
    const viewSent = async (threadId: string) => {
        setOutbox(null);
        setThread(await loadThread(threadId));
    };
    const doAction = (ids: string[], action: ThreadAction) =>
        act(ids, { action }, ids.length > 1 ? `${ids.length} conversations updated.` : actionMessage[action]);

    const signatureHtml = (id: string | null) => settings.signatures.find((each) => each.id === id)?.html ?? '';
    // An alias may have signatures of its own; otherwise the mailbox's.
    const signatureFor = (from: string | undefined, kind: 'new' | 'reply') => {
        const own = from ? settings.address_signatures?.[from] : undefined;
        return signatureHtml(own && kind in own ? (own[kind] ?? null) : kind === 'new' ? settings.signature_new : settings.signature_reply);
    };
    const writing = { addresses: settings.addresses, signatures: settings.signatures, templates: settings.templates, outsideHeld };
    const reply = (message: Message, mode: 'reply' | 'all' | 'forward') => {
        const mine = message.from.email === address;
        // Replies go out from the address the message was sent to, when it's one of ours (an alias).
        const own = [...message.to, ...message.cc].find((person) => settings.addresses.includes(person.email.toLowerCase()))?.email.toLowerCase();
        const replySignature = signatureFor(own, 'reply');
        const others = (list: typeof message.to) => list.filter((person) => person.email !== address);
        setCompose({
            key: `${mode}-${message.id}-${Date.now()}`,
            to: mode === 'forward' ? [] : mine ? message.to : [message.from, ...(mode === 'all' ? others(message.to) : [])],
            cc: mode === 'all' ? others(message.cc) : [],
            subject: prefix(mode === 'forward' ? 'Fwd:' : 'Re:', message.subject),
            html: `${replySignature ? `<p></p><p>-- </p>${replySignature}` : ''}${mode === 'forward' ? forwardBlock(message) : quote(message)}`,
            from: own,
            inReplyTo: mode === 'forward' ? null : message.message_id,
            forwardFrom: mode === 'forward' ? message.id : undefined,
        });
    };
    const openDraft = (message: Message) =>
        setCompose({
            key: `${message.id}-${Date.now()}`,
            draftId: message.id,
            inReplyTo: message.in_reply_to,
            from: message.from.email,
            to: message.to,
            cc: message.cc,
            bcc: message.bcc,
            subject: message.subject,
            html: message.html ?? '',
            attachments: message.attachments,
        });

    // Keyboard shortcuts.
    useEffect(() => {
        const keys = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            // A key a dialog or menu already used (Escape closing it) isn't a shortcut too.
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
            if (target.closest('input, textarea, [contenteditable=true], [role=dialog]')) return;
            // Enter on a focused button or link presses it, not "open the conversation".
            if (event.key === 'Enter' && target.closest('button, a')) return;
            const current = thread ? [thread.id] : threads[cursor] ? [threads[cursor].id] : [];
            const ids = selected.size ? [...selected] : current;
            const handled = () => event.preventDefault();

            const first = pending.current && Date.now() - pending.current.at < 1500 ? pending.current.key : null;
            pending.current = null;
            if (first === 'g') {
                const to = { i: 'inbox', s: 'starred', b: 'snoozed', t: 'sent', d: 'drafts', a: 'all' }[event.key];
                if (to) {
                    handled();
                    go({ folder: to });
                }
                return;
            }
            if (first === '*') {
                const pick = {
                    a: threads,
                    n: [],
                    r: threads.filter((each) => !each.unread),
                    u: threads.filter((each) => each.unread),
                    s: threads.filter((each) => each.starred),
                    t: threads.filter((each) => !each.starred),
                }[event.key];
                if (pick) {
                    handled();
                    setSelected(new Set(pick.map((each) => each.id)));
                }
                return;
            }

            switch (event.key) {
                case 'g':
                case '*':
                    handled();
                    pending.current = { key: event.key, at: Date.now() };
                    return;
                case '?':
                    handled();
                    return setHelpOpen(true);
                case 'x':
                    if (!thread && threads[cursor]) {
                        handled();
                        const id = threads[cursor].id;
                        setSelected((now) => {
                            const next = new Set(now);
                            if (next.has(id)) next.delete(id);
                            else next.add(id);
                            return next;
                        });
                    }
                    return;
                case '+':
                case '=':
                    handled();
                    return void doAction(ids, 'important');
                case '-':
                    handled();
                    return void doAction(ids, 'not_important');
                case 'm':
                    handled();
                    return void doAction(ids, 'mute');
                case 'c':
                    handled();
                    return setCompose({ key: `new-${Date.now()}` });
                case '/':
                    handled();
                    return searchBox.current?.focus();
                case 'j':
                    handled();
                    return setCursor((value) => Math.min(threads.length - 1, value + 1));
                case 'k':
                    handled();
                    return setCursor((value) => Math.max(0, value - 1));
                case 'o':
                case 'Enter':
                    if (!thread && threads[cursor]) {
                        handled();
                        void open(threads[cursor]);
                    }
                    return;
                case 'u':
                case 'Escape':
                    if (thread) {
                        handled();
                        close();
                    }
                    return;
                case 'e':
                    handled();
                    return void doAction(ids, folder === 'trash' ? 'restore' : 'archive');
                case '#':
                    handled();
                    return void doAction(ids, 'trash');
                case '!':
                    handled();
                    return void doAction(ids, 'spam');
                case 's':
                    handled();
                    return void act(ids, { starred: !(thread ? thread.messages.some((message) => message.starred) : threads[cursor]?.starred) });
                case 'r':
                case 'a':
                case 'f':
                    if (thread) {
                        handled();
                        const last = [...thread.messages].reverse().find((message) => !message.draft);
                        if (last) reply(last, event.key === 'r' ? 'reply' : event.key === 'a' ? 'all' : 'forward');
                    }
                    return;
                case 'b':
                    if (ids.length) {
                        handled();
                        setSnoozeOpen(true);
                    }
                    return;
                case 'I':
                    handled();
                    return void act(ids, { read: true });
                case 'U':
                    handled();
                    return void act(ids, { read: false });
            }
        };
        window.addEventListener('keydown', keys);
        return () => window.removeEventListener('keydown', keys);
    });

    const allSelected = threads.length > 0 && threads.every((each) => selected.has(each.id));
    const ids = [...selected];
    const labelById = new Map(labels.map((label) => [label.id, label]));
    const tree = labelTree(labels);
    const shownInMenu = (label: Label) => label.show_in_menu === 'show' || (label.show_in_menu === 'unread' && (counts.labels?.[label.id] ?? 0) > 0);
    const folderName = FOLDERS.find((each) => each.key === folder)?.name ?? labelById.get(folder)?.name ?? 'Inbox';
    const toolbarButton = (label: string, onClick: () => void, icon: React.ReactNode) => (
        <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label={label} title={label} onClick={onClick}>
            {icon}
        </Button>
    );

    // Leave a mailing list: one click where the list allows it, else write to it or open its page.
    const unsubscribe = async (message: Message) => {
        const sender = personName(message.from);
        if (!confirm(`Unsubscribe from ${sender}?`)) return;
        try {
            const result = await requestJson<{ done: boolean; mailto: string | null; url: string | null }>(
                'POST',
                route('mail.messages.unsubscribe', message.id),
            );
            if (result.done) return setNotice(`Unsubscribed from ${sender}. It can take a few days for their mail to stop.`);
            if (result.mailto) {
                const [to, search] = result.mailto.split('?');
                const subject = new URLSearchParams(search ?? '').get('subject');
                return setCompose({
                    key: `unsubscribe-${Date.now()}`,
                    to: [{ email: decodeURIComponent(to), name: null }],
                    subject: subject ?? 'Unsubscribe',
                });
            }
            if (result.url) window.open(result.url, '_blank', 'noopener,noreferrer');
        } catch (error) {
            setNotice((error as Error).message);
        }
    };

    const view = thread && (
        <ThreadView
            thread={thread}
            address={address}
            labels={labels}
            folder={folder}
            onBack={close}
            onAction={(action) => void doAction([thread.id], action)}
            onUnread={() => void act([thread.id], { read: false }).then(close)}
            onStar={(starred) => void act([thread.id], { starred }).then(() => loadThread(thread.id).then(setThread))}
            onLabel={(label, on) =>
                void act([thread.id], on ? { add: [label] } : { remove: [label] }).then(() => loadThread(thread.id).then(setThread))
            }
            onReply={reply}
            onOpenDraft={openDraft}
            onSnooze={(until) => void snooze([thread.id], until)}
            onUnsnooze={() => void doAction([thread.id], 'unsnooze').then(() => loadThread(thread.id).then(setThread))}
            onCancelSend={(message) => void undo(message.id)}
            onSendNow={(message) =>
                void releaseMessage(message.id).then(() => (setNotice('Message sent.'), refresh(), loadThread(thread.id).then(setThread)))
            }
            onFilterLike={(message) => setSettingsOpen({ tab: 'filters', filter: { from: message.from.email } })}
            onBlock={(message) => void block(message.from.email, message.from.name)}
            onUnsubscribe={(message) => void unsubscribe(message)}
            onAddContact={(message) =>
                void requestJson('POST', route('contacts.add'), { email: message.from.email, name: message.from.name }).then(
                    () => setNotice(`${message.from.name || message.from.email} is in your contacts.`),
                    (error) => setNotice((error as Error).message),
                )
            }
            onEmailTo={(person) => setCompose({ key: `to-${Date.now()}`, to: [{ email: person.email, name: person.name }] })}
            onSearchFrom={(email) => go({ folder: 'all', q: `from:${email}` })}
            onNotice={setNotice}
            onShowImages={() => void loadThread(thread.id, true).then(setThread)}
            snoozeOpen={snoozeOpen}
            onSnoozeOpenChange={setSnoozeOpen}
        />
    );
    // Beside a reading pane, each row takes two lines: who and when, then subject and snippet.
    const split = settings.reading_pane === 'right';
    const sectionTitle = { important: 'Important', unread: 'Unread', starred: 'Starred', default: '' }[settings.inbox_type];
    const list = (
        <>
            <div className="flex items-center gap-1 border-b px-3 py-1">
                <Checkbox
                    aria-label="Select all"
                    checked={allSelected}
                    onCheckedChange={(on) => setSelected(new Set(on ? threads.map((each) => each.id) : []))}
                    className="mx-2"
                />
                {ids.length === 0 ? (
                    toolbarButton('Refresh', refresh, <RefreshCw className="size-4" />)
                ) : (
                    <>
                        {folder === 'trash'
                            ? toolbarButton('Move to inbox', () => void doAction(ids, 'restore'), <Inbox className="size-4" />)
                            : folder === 'spam'
                              ? toolbarButton('Not spam', () => void doAction(ids, 'not_spam'), <Inbox className="size-4" />)
                              : toolbarButton('Archive', () => void doAction(ids, 'archive'), <Archive className="size-4" />)}
                        {folder !== 'spam' && toolbarButton('Report spam', () => void doAction(ids, 'spam'), <ShieldAlert className="size-4" />)}
                        {folder === 'trash' || folder === 'spam'
                            ? toolbarButton(
                                  'Delete forever',
                                  () =>
                                      confirm('Delete these conversations forever?') &&
                                      void deleteThreads(ids).then(() => (setSelected(new Set()), refresh())),
                                  <Trash2 className="size-4" />,
                              )
                            : toolbarButton('Delete', () => void doAction(ids, 'trash'), <Trash2 className="size-4" />)}
                        {folder === 'snoozed' ? (
                            toolbarButton('Unsnooze', () => void doAction(ids, 'unsnooze'), <Clock className="size-4" />)
                        ) : (
                            <SnoozeMenu onSnooze={(until) => void snooze(ids, until)} open={snoozeOpen} onOpenChange={setSnoozeOpen} />
                        )}
                        {toolbarButton('Mark as read', () => void act(ids, { read: true }), <MailOpen className="size-4" />)}
                        {toolbarButton('Mark as unread', () => void act(ids, { read: false }), <Mail className="size-4" />)}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label="More" title="More">
                                    <MoreVertical className="size-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>
                                <DropdownMenuItem onSelect={() => void doAction(ids, 'important')}>
                                    <ImportantMarker on /> Mark as important
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => void doAction(ids, 'not_important')}>
                                    <ImportantMarker on={false} /> Mark as not important
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => void doAction(ids, 'mute')}>
                                    <BellOff /> Mute
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        {category && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label="Move to tab" title="Move to tab">
                                        <FolderInput className="size-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent>
                                    {CATEGORY_TABS.filter(
                                        (tab) => tab.key !== category && (tab.key === 'primary' || settings.categories.includes(tab.key)),
                                    ).map((tab) => (
                                        <DropdownMenuItem
                                            key={tab.key}
                                            onSelect={() => void act(ids, { category: tab.key }, `Moved to ${tab.name}.`)}
                                        >
                                            {tab.name}
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                        {labels.length > 0 && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label="Label as" title="Label as">
                                        <Tag className="size-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent>
                                    {labels.map((label) => (
                                        <DropdownMenuItem
                                            key={label.id}
                                            onSelect={() => void act(ids, { add: [label.id] }, `Labelled “${label.name}”.`)}
                                        >
                                            <span className="size-2.5 rounded-full" style={{ background: label.color ?? '#999' }} />
                                            {label.name}
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </>
                )}
                <span className="text-muted-foreground ml-auto text-xs">
                    {threads.length ? `${(page - 1) * settings.page_size + 1}–${(page - 1) * settings.page_size + threads.length}` : ''}
                </span>
                {toolbarButton(
                    'Newer',
                    () => page > 1 && go({ page: page - 1, q: query || undefined, category: category ?? undefined }),
                    <ChevronLeft className="size-4" />,
                )}
                {toolbarButton(
                    'Older',
                    () => more && go({ page: page + 1, q: query || undefined, category: category ?? undefined }),
                    <ChevronRight className="size-4" />,
                )}
            </div>
            {category && (
                <div className="flex border-b" role="tablist" aria-label="Inbox categories">
                    {CATEGORY_TABS.filter((tab) => tab.key === 'primary' || settings.categories.includes(tab.key)).map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={category === tab.key}
                            onClick={() => go({ category: tab.key === 'primary' ? undefined : tab.key })}
                            className={cn(
                                'flex min-w-0 flex-1 items-center gap-2 border-b-[3px] px-4 py-2.5 text-left text-sm sm:max-w-56',
                                category === tab.key ? 'border-primary text-primary font-medium' : 'hover:bg-muted/60 border-transparent',
                            )}
                        >
                            <span className="truncate">{tab.name}</span>
                            {(counts.categories?.[tab.key] ?? 0) > 0 && (
                                <span className="bg-primary/10 text-primary rounded-full px-1.5 text-xs font-medium">
                                    {counts.categories[tab.key]} new
                                </span>
                            )}
                        </button>
                    ))}
                </div>
            )}
            {notice && (
                <div className="flex items-center gap-3 border-b bg-amber-50 px-4 py-1.5 text-sm dark:bg-amber-950" role="status">
                    {notice}
                    <button className="ml-auto underline" onClick={() => setNotice(null)}>
                        Dismiss
                    </button>
                </div>
            )}
            <ul className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto" aria-label="Conversations">
                {(nudges ?? []).map((nudge) => (
                    <li
                        key={`nudge-${nudge.thread_id}`}
                        className="flex items-center gap-3 border-b bg-amber-50 px-4 py-2 text-sm dark:bg-amber-950/30"
                    >
                        <button
                            type="button"
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                            onClick={() => void open({ id: nudge.thread_id, draft: false, unread: false } as ThreadSummary)}
                        >
                            <span className="w-48 shrink-0 truncate font-medium">{nudge.people}</span>
                            <span className="min-w-0 flex-1 truncate">{nudge.subject || '(no subject)'}</span>
                            <span className="shrink-0 text-xs text-amber-800 dark:text-amber-300">
                                {nudge.kind === 'reply' ? 'Received' : 'Sent'} {nudge.days} days ago.{' '}
                                {nudge.kind === 'reply' ? 'Reply?' : 'Follow up?'}
                            </span>
                        </button>
                        <button
                            type="button"
                            aria-label={`Dismiss the nudge about ${nudge.subject || 'this conversation'}`}
                            title="Dismiss"
                            className="text-muted-foreground rounded p-1 hover:bg-black/5"
                            onClick={() =>
                                void requestJson('POST', route('mail.nudges.dismiss', nudge.thread_id)).then(() =>
                                    router.reload({ only: ['nudges'] }),
                                )
                            }
                        >
                            <X className="size-4" />
                        </button>
                    </li>
                ))}
                {threads.length === 0 && (
                    <li className="text-muted-foreground py-16 text-center text-sm">
                        {query ? 'No messages matched your search.' : folder === 'inbox' ? 'Your inbox is empty. Nice.' : 'Nothing here.'}
                    </li>
                )}
                {threads.map((each, index) => [
                    each.section && each.section !== threads[index - 1]?.section && (
                        <li
                            key={`section-${each.section}`}
                            className="text-muted-foreground bg-background sticky top-0 z-10 border-b px-4 pt-3 pb-1 text-xs font-medium tracking-wide uppercase"
                        >
                            {each.section === 'first' ? sectionTitle : 'Everything else'}
                        </li>
                    ),
                    <li
                        key={each.id}
                        className={cn(
                            'group flex cursor-pointer items-center gap-2 border-b px-3 text-sm hover:shadow-[inset_1px_0_0_#dadce0,inset_-1px_0_0_#dadce0,0_1px_2px_0_rgba(60,64,67,.3)]',
                            each.unread ? 'bg-background font-semibold' : 'bg-muted/40',
                            selected.has(each.id) && 'dark:bg-primary/20 bg-[hsl(216,80%,93%)]',
                            split ? 'flex-wrap gap-y-0.5 py-2' : settings.density === 'compact' ? 'h-8' : 'h-10',
                            cursor === index && 'border-l-primary border-l-2',
                            thread?.id === each.id && 'bg-primary/10',
                        )}
                        onClick={() => void open(each)}
                    >
                        <Checkbox
                            aria-label={`Select ${each.subject || 'conversation'}`}
                            checked={selected.has(each.id)}
                            onClick={(event) => event.stopPropagation()}
                            onCheckedChange={(on) =>
                                setSelected((current) => {
                                    const next = new Set(current);
                                    if (on) next.add(each.id);
                                    else next.delete(each.id);
                                    return next;
                                })
                            }
                            className="mx-2"
                        />
                        <button
                            type="button"
                            aria-label={each.starred ? 'Unstar' : 'Star'}
                            onClick={(event) => (event.stopPropagation(), void act([each.id], { starred: !each.starred }))}
                            className="text-muted-foreground hover:text-amber-500"
                        >
                            <Star className={cn('size-4', each.starred && 'fill-amber-400 text-amber-500')} />
                        </button>
                        <button
                            type="button"
                            aria-label={each.important ? 'Mark as not important' : 'Mark as important'}
                            title={each.important ? 'Important' : 'Not important'}
                            onClick={(event) => (
                                event.stopPropagation(), void act([each.id], { action: each.important ? 'not_important' : 'important' })
                            )}
                        >
                            <ImportantMarker
                                on={each.important}
                                className={cn(!each.important && 'text-muted-foreground opacity-0 group-hover:opacity-100')}
                            />
                        </button>
                        <span className={cn('truncate', split ? 'min-w-0 flex-1' : 'w-48 shrink-0')}>
                            {(folder === 'sent' || folder === 'scheduled') && each.to ? `To: ${each.to}` : each.people}
                            {each.count > 1 && <span className="text-muted-foreground ml-1 text-xs font-normal">{each.count}</span>}
                            {each.draft && <span className="ml-1 font-normal text-red-600">Draft</span>}
                        </span>
                        <span className={cn('min-w-0 truncate', split ? 'order-last basis-full pl-[5.25rem]' : 'flex-1')}>
                            {each.labels
                                .map((id) => labelById.get(id))
                                .filter((label): label is Label => !!label && label.id !== folder && label.show_in_list)
                                .map((label) => (
                                    <span
                                        key={label.id}
                                        className="mr-1 rounded px-1.5 py-0.5 text-xs font-normal"
                                        style={{ background: `${label.color ?? '#999999'}33` }}
                                    >
                                        {label.name}
                                    </span>
                                ))}
                            <span>{each.subject || '(no subject)'}</span>
                            <span className="text-muted-foreground font-normal"> — {each.snippet}</span>
                        </span>
                        {each.attachments && <Paperclip className="text-muted-foreground size-4 shrink-0" aria-label="Has attachments" />}
                        {folder === 'snoozed' && each.snoozed_until ? (
                            <span className="w-28 shrink-0 text-right text-xs text-amber-700 dark:text-amber-400">
                                {whenLabel(each.snoozed_until)}
                            </span>
                        ) : folder === 'scheduled' && each.scheduled_at ? (
                            <span className="w-28 shrink-0 text-right text-xs text-red-700 dark:text-red-400">{whenLabel(each.scheduled_at)}</span>
                        ) : (
                            <span className="w-16 shrink-0 text-right text-xs">{mailDate(each.last_at)}</span>
                        )}
                    </li>,
                ])}
            </ul>
        </>
    );

    return (
        <AppLayout
            app="mail"
            search={
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        go({ folder: search.trim() ? 'all' : folder, q: search.trim() || undefined });
                    }}
                    className="relative max-w-3xl"
                >
                    <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
                    <Input
                        ref={searchBox}
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search mail (from:, to:, subject:, has:attachment, is:unread)"
                        aria-label="Search mail"
                        className="focus-visible:bg-background dark:bg-muted h-12 rounded-full border-transparent bg-[hsl(216,45%,92%)] pl-11 text-base shadow-none focus-visible:shadow-md"
                    />
                </form>
            }
        >
            <Head title={`${folderName} - Mail`} />
            <aside className="flex w-60 shrink-0 flex-col gap-1 pr-2 pl-2" aria-label="Mailboxes">
                <Button
                    className="text-foreground dark:bg-primary/30 mb-3 h-14 w-36 justify-start gap-3 rounded-2xl bg-[hsl(206,100%,88%)] px-5 shadow-none hover:bg-[hsl(206,100%,84%)] hover:shadow-md"
                    onClick={() => setCompose({ key: `new-${Date.now()}` })}
                >
                    <Pencil className="size-5" /> Compose
                </Button>
                {FOLDERS.map((each) => {
                    const Icon = FOLDER_ICONS[each.key];
                    const count =
                        { inbox: counts.inbox, drafts: counts.drafts, spam: counts.spam, scheduled: counts.scheduled }[each.key as string] ?? 0;
                    return (
                        <button
                            key={each.key}
                            onClick={() => go({ folder: each.key })}
                            aria-current={folder === each.key ? 'page' : undefined}
                            className={cn(
                                'flex h-8 items-center gap-4 rounded-r-full pr-3 pl-6 text-sm',
                                folder === each.key
                                    ? 'dark:bg-primary/30 bg-[hsl(216,80%,88%)] font-semibold'
                                    : 'hover:bg-black/5 dark:hover:bg-white/10',
                            )}
                        >
                            <Icon className="size-4" />
                            <span className="flex-1 text-left">{each.name}</span>
                            {count > 0 && <span className="text-xs font-semibold">{count}</span>}
                        </button>
                    );
                })}
                <div className="text-muted-foreground mt-4 flex items-center justify-between pr-3 pl-6 text-sm font-medium">Labels</div>
                {tree
                    .filter((label) => !label.ancestors.some((id) => collapsed.has(id)))
                    .filter((label) => moreLabels || folder === label.id || shownInMenu(label))
                    .map((label) => (
                        <div
                            key={label.id}
                            className={cn(
                                'flex h-8 items-center rounded-r-full pr-3 text-sm',
                                folder === label.id
                                    ? 'dark:bg-primary/30 bg-[hsl(216,80%,88%)] font-semibold'
                                    : 'hover:bg-black/5 dark:hover:bg-white/10',
                            )}
                            style={{ paddingLeft: `${0.5 + label.depth * 0.75}rem` }}
                        >
                            {label.hasChildren ? (
                                <button
                                    type="button"
                                    className="text-muted-foreground flex size-6 shrink-0 items-center justify-center rounded hover:bg-black/5"
                                    aria-label={`${collapsed.has(label.id) ? 'Expand' : 'Collapse'} ${label.name}`}
                                    aria-expanded={!collapsed.has(label.id)}
                                    onClick={() =>
                                        setCollapsed((current) => {
                                            const next = new Set(current);
                                            if (next.has(label.id)) next.delete(label.id);
                                            else next.add(label.id);
                                            return next;
                                        })
                                    }
                                >
                                    <ChevronRight className={cn('size-3.5 transition', !collapsed.has(label.id) && 'rotate-90')} />
                                </button>
                            ) : (
                                <span className="w-6 shrink-0" />
                            )}
                            <button
                                type="button"
                                onClick={() => go({ folder: label.id })}
                                aria-current={folder === label.id ? 'page' : undefined}
                                title={label.name}
                                className="flex min-w-0 flex-1 items-center gap-3 text-left"
                            >
                                <Tag className="size-4 shrink-0" style={{ color: label.color ?? undefined }} />
                                <span className={cn('flex-1 truncate', (counts.labels?.[label.id] ?? 0) > 0 && 'font-semibold')}>{label.leaf}</span>
                                {(counts.labels?.[label.id] ?? 0) > 0 && <span className="text-xs font-semibold">{counts.labels[label.id]}</span>}
                            </button>
                        </div>
                    ))}
                {tree.some((label) => !shownInMenu(label)) && (
                    <button
                        type="button"
                        onClick={() => setMoreLabels((value) => !value)}
                        className="text-muted-foreground hover:text-foreground flex h-8 items-center gap-4 pl-6 text-sm"
                    >
                        {moreLabels ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                        {moreLabels ? 'Less' : 'More'}
                    </button>
                )}
                <div className="mt-auto pt-4 pr-3 pl-6 text-xs">
                    <div className="text-muted-foreground">Your address</div>
                    <div className="font-medium break-all">{address}</div>
                    {outsideHeld && (
                        <p className="text-muted-foreground mt-1">
                            In the demo, mail reaches people on the demo.{' '}
                            <Link href={route('help.show', 'self-hosting')} className="underline underline-offset-2">
                                Mail anyone
                            </Link>
                        </p>
                    )}
                </div>
                <button
                    onClick={() => setSettingsOpen({})}
                    className="text-muted-foreground hover:text-foreground mb-4 flex h-8 items-center gap-4 pl-6 text-sm"
                >
                    <Settings className="size-4" /> Settings
                </button>
            </aside>

            <main
                className={cn(
                    'bg-background mr-4 mb-4 flex min-w-0 flex-1 overflow-hidden rounded-2xl',
                    settings.reading_pane === 'right' ? 'flex-row' : 'flex-col',
                )}
            >
                {settings.reading_pane !== 'none' ? (
                    <>
                        <div className={cn('flex min-h-0 min-w-0 flex-[2] flex-col', settings.reading_pane === 'right' ? 'border-r' : 'border-b')}>
                            {list}
                        </div>
                        <div className="flex min-h-0 min-w-0 flex-[3] flex-col">
                            {view || <p className="text-muted-foreground m-auto text-sm">{threads.length ? 'No conversation selected' : ''}</p>}
                        </div>
                    </>
                ) : (
                    view || list
                )}
            </main>

            {compose && (
                <Composer
                    key={compose.key}
                    start={compose}
                    signature={signatureFor(compose.from, 'new')}
                    signatureFor={(from) => signatureFor(from, compose.inReplyTo || compose.forwardFrom ? 'reply' : 'new')}
                    writing={writing}
                    onClose={() => {
                        setCompose(null);
                        refresh();
                    }}
                    onSent={(result) => {
                        setCompose(null);
                        sent(result);
                    }}
                />
            )}
            {settingsOpen && (
                <MailSettings
                    open
                    address={address}
                    signature={settings.signature}
                    writing={{
                        signatures: settings.signatures,
                        signatureNew: settings.signature_new,
                        signatureReply: settings.signature_reply,
                        addresses: settings.addresses,
                        addressSignatures: settings.address_signatures ?? {},
                        templates: settings.templates,
                    }}
                    vacation={settings.vacation}
                    undoSeconds={settings.undo_seconds}
                    blocked={settings.blocked}
                    askImages={settings.ask_images}
                    layout={{
                        inbox_type: settings.inbox_type,
                        reading_pane: settings.reading_pane,
                        density: settings.density,
                        page_size: settings.page_size,
                        nudges: settings.nudges,
                        categories: settings.categories,
                        conversation_view: settings.conversation_view,
                    }}
                    forwarding={forwarding}
                    forwardTo={settings.forward_to}
                    forwardKeep={settings.forward_keep}
                    labels={labels}
                    filters={filters}
                    initialTab={settingsOpen.tab}
                    newFilter={settingsOpen.filter}
                    onClose={() => setSettingsOpen(false)}
                />
            )}
            <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
            {outbox && (
                <div
                    role="status"
                    className="fixed bottom-6 left-6 z-50 flex items-center gap-5 rounded-md bg-neutral-800 px-5 py-3 text-sm text-white shadow-lg"
                >
                    <span>
                        {outbox.state === 'sending'
                            ? 'Sending…'
                            : outbox.state === 'scheduled'
                              ? `Send scheduled for ${whenLabel(outbox.result.scheduled_at!)}`
                              : outbox.state === 'retrying'
                                ? 'Not sent yet. Trying again in a few minutes.'
                                : 'Message sent'}
                    </span>
                    {outbox.state !== 'sent' && (
                        <button className="font-medium text-blue-300 hover:underline" onClick={() => void undo(outbox.result.id)}>
                            Undo
                        </button>
                    )}
                    <button className="font-medium text-blue-300 hover:underline" onClick={() => void viewSent(outbox.result.thread_id)}>
                        View message
                    </button>
                    <button aria-label="Close" className="text-white/70 hover:text-white" onClick={() => setOutbox(null)}>
                        ✕
                    </button>
                </div>
            )}
            <span className="sr-only" aria-live="polite">
                {thread
                    ? `Conversation: ${thread.subject}, ${thread.messages.length} messages from ${[...new Set(thread.messages.map((message) => personName(message.from)))].join(', ')}`
                    : ''}
            </span>
        </AppLayout>
    );
}
