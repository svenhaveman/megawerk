import { HttpError, requestJson } from '@/lib/drive';

export interface Person {
    name: string | null;
    email: string;
}

export interface Label {
    id: string;
    /** The full name: "Clients/Acme" is "Acme" under "Clients". */
    name: string;
    color: string | null;
    /** In the label list: always, never (behind "More"), or only with unread mail. */
    show_in_menu: 'show' | 'hide' | 'unread';
    /** On conversations in the message list. */
    show_in_list: boolean;
}

export interface LabelNode extends Label {
    /** The last part of the name, shown in the tree. */
    leaf: string;
    depth: number;
    /** The labels it sits under, nearest last. */
    ancestors: string[];
    hasChildren: boolean;
}

/** Labels as a tree in display order (parents before their children, alphabetical within each level). */
export function labelTree(labels: Label[]): LabelNode[] {
    const byName = new Map(labels.map((label) => [label.name, label]));
    const sorted = [...labels].sort((a, b) => {
        const left = a.name.toLowerCase().split('/');
        const right = b.name.toLowerCase().split('/');
        for (let index = 0; index < Math.min(left.length, right.length); index++) {
            if (left[index] !== right[index]) return left[index].localeCompare(right[index]);
        }
        return left.length - right.length;
    });
    return sorted.map((label) => {
        const parts = label.name.split('/');
        // Only labels that exist count as parents ("A/B/C" without "A/B" sits under "A").
        const ancestors = parts
            .slice(0, -1)
            .map((_, index) => byName.get(parts.slice(0, index + 1).join('/')))
            .filter((parent): parent is Label => !!parent);
        const nearest = ancestors.at(-1);
        return {
            ...label,
            leaf: nearest ? label.name.slice(nearest.name.length + 1) : label.name,
            depth: ancestors.length,
            ancestors: ancestors.map((parent) => parent.id),
            hasChildren: labels.some((other) => other.name.startsWith(`${label.name}/`)),
        };
    });
}

export interface ThreadSummary {
    id: string;
    subject: string;
    snippet: string;
    people: string;
    to: string | null;
    count: number;
    unread: boolean;
    starred: boolean;
    draft: boolean;
    important: boolean;
    labels: string[];
    attachments: boolean;
    last_at: string;
    snoozed_until: string | null;
    scheduled_at: string | null;
    /** With an inbox type: in the first section (important, unread or starred) or "everything else". */
    section: 'first' | 'rest' | null;
}

export interface Attachment {
    id: string;
    name: string;
    size: number;
    mime_type: string | null;
}

export interface Message {
    id: string;
    message_id: string;
    from: Person;
    to: Person[];
    cc: Person[];
    bcc: Person[];
    subject: string;
    html: string | null;
    snippet: string;
    sent_at: string;
    scheduled_at: string | null;
    snoozed_until: string | null;
    in_reply_to: string | null;
    images_blocked: boolean;
    /** A calendar invitation in the message, as it stands in the reader's calendar. */
    invitation: Invitation | null;
    /** A mailing list's way out (List-Unsubscribe): an address to write to, a page, and whether one click does it. */
    unsubscribe: { mailto: string | null; url: string | null; one_click: boolean } | null;
    /** What our mail server found, for mail from elsewhere, and why it's in Spam. */
    auth: {
        spf?: string;
        dkim?: string;
        dkim_domain?: string;
        dmarc?: string;
        mailfrom?: string;
        spam_reason?: 'blocked' | 'spoofed' | 'dmarc' | 'server' | 'learned';
    } | null;
    starred: boolean;
    labels: string[];
    draft: boolean;
    attachments: Attachment[];
}

export interface Invitation {
    method: string;
    title: string;
    start: string;
    end: string;
    all_day: boolean;
    location: string | null;
    /** A MegaWerk Meet video call on the event. */
    meeting_code: string | null;
    event_id: string | null;
    response: 'needs_action' | 'accepted' | 'declined' | 'tentative' | null;
    cancelled: boolean;
}

/** What sending answers: held for the undo window, or scheduled for later. */
export interface SendResult {
    id: string;
    thread_id: string;
    undo_until?: string;
    scheduled_at?: string;
}

export interface FilterCriteria {
    from?: string;
    to?: string;
    subject?: string;
    has_words?: string;
    doesnt_have?: string;
    has_attachment?: boolean;
}

export interface FilterActions {
    skip_inbox?: boolean;
    mark_read?: boolean;
    star?: boolean;
    label?: string;
    never_spam?: boolean;
    trash?: boolean;
    important?: boolean;
    not_important?: boolean;
    /** A confirmed forwarding address. */
    forward?: string;
    /** A template sent to the sender as a reply. */
    template?: string;
}

export interface ForwardingAddress {
    id: string;
    address: string;
    verified_at: string | null;
}

export interface MailFilter {
    id: string;
    criteria: FilterCriteria;
    actions: FilterActions;
}

export interface Thread {
    id: string;
    subject: string;
    messages: Message[];
    /** Senders' photos from your contacts, by address (lower case). */
    photos?: Record<string, string>;
}

export interface Vacation {
    enabled: boolean;
    subject: string;
    message: string;
    starts_at: string | null;
    ends_at: string | null;
    contacts_only: boolean;
}

export type ThreadAction =
    | 'archive'
    | 'inbox'
    | 'trash'
    | 'restore'
    | 'spam'
    | 'not_spam'
    | 'unsnooze'
    | 'important'
    | 'not_important'
    | 'mute'
    | 'unmute';

export const FOLDERS = [
    { key: 'inbox', name: 'Inbox' },
    { key: 'starred', name: 'Starred' },
    { key: 'snoozed', name: 'Snoozed' },
    { key: 'important', name: 'Important' },
    { key: 'sent', name: 'Sent' },
    { key: 'scheduled', name: 'Scheduled' },
    { key: 'drafts', name: 'Drafts' },
    { key: 'all', name: 'All mail' },
    { key: 'spam', name: 'Spam' },
    { key: 'trash', name: 'Trash' },
] as const;

export const SYSTEM_LABELS = ['INBOX', 'SENT', 'DRAFT', 'TRASH', 'SPAM', 'SCHEDULED', 'SNOOZED', 'IMPORTANT', 'MUTED'];

/** A day from now at an hour, in the viewer's own time zone. */
function at(daysAhead: number, hour: number, from = new Date()): Date {
    const date = new Date(from);
    date.setDate(date.getDate() + daysAhead);
    date.setHours(hour, 0, 0, 0);
    return date;
}
const daysUntil = (weekday: number, from = new Date()) => (weekday - from.getDay() + 7) % 7 || 7;

/** The snooze choices: later today, tomorrow, this weekend, next week. */
export function snoozeChoices(now = new Date()): { label: string; at: Date }[] {
    const choices = [];
    if (now.getHours() < 17) choices.push({ label: 'Later today', at: at(0, 18, now) });
    choices.push({ label: 'Tomorrow', at: at(1, 8, now) });
    if (now.getDay() >= 1 && now.getDay() <= 4) choices.push({ label: 'This weekend', at: at(daysUntil(6, now), 8, now) });
    choices.push({ label: 'Next week', at: at(daysUntil(1, now), 8, now) });
    return choices;
}

/** The schedule-send choices: tomorrow morning and afternoon, and Monday morning. */
export function scheduleChoices(now = new Date()): { label: string; at: Date }[] {
    const choices = [
        { label: 'Tomorrow morning', at: at(1, 8, now) },
        { label: 'Tomorrow afternoon', at: at(1, 13, now) },
    ];
    if (daysUntil(1, now) > 1) choices.push({ label: 'Monday morning', at: at(daysUntil(1, now), 8, now) });
    return choices;
}

export const whenLabel = (date: Date | string) =>
    new Date(date).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const personName = (person: Person) => person.name || person.email;

/** Today: the time; this year: day and month; older: the full date. */
export function mailDate(iso: string, long = false): string {
    const date = new Date(iso);
    const now = new Date();
    if (long) return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return date.toLocaleDateString();
}

/** Inbox category tabs. */
export const CATEGORY_TABS: { key: string; name: string }[] = [
    { key: 'primary', name: 'Primary' },
    { key: 'promotions', name: 'Promotions' },
    { key: 'social', name: 'Social' },
    { key: 'updates', name: 'Updates' },
    { key: 'forums', name: 'Forums' },
];

export const changeThreads = (
    threads: string[],
    change: {
        read?: boolean;
        starred?: boolean;
        action?: ThreadAction | 'snooze';
        until?: string;
        add?: string[];
        remove?: string[];
        category?: string;
    },
) => requestJson('PATCH', route('mail.threads.update'), { threads, ...change });

export const releaseMessage = (id: string) => requestJson<{ sent: boolean; retrying?: boolean }>('POST', route('mail.outbox.send', id));
export const cancelMessage = (id: string) => requestJson<Message>('POST', route('mail.outbox.cancel', id));

export const deleteThreads = (threads: string[]) => requestJson('DELETE', route('mail.threads.destroy'), { threads });

export const loadThread = (id: string, images = false) =>
    requestJson<Thread>('GET', route('mail.threads.show', images ? { thread: id, images: 1 } : { thread: id }));

/** Why a message is in Spam, in words. */
export function spamReason(message: Message): string | null {
    switch (message.auth?.spam_reason) {
        case 'blocked':
            return `You blocked ${message.from.email}.`;
        case 'spoofed':
            return 'It claims to come from your own organization’s domain, but it wasn’t sent from there. Be careful with it.';
        case 'dmarc':
            return 'It failed the checks its sender’s domain asks for, so it may not really be from them.';
        case 'server':
            return 'The mail server’s spam filter flagged it.';
        case 'learned':
            return 'It’s similar to messages you reported as spam.';
        default:
            return null;
    }
}

/** Whether a checked domain speaks for the sender's: the same, or one is under the other. */
const aligned = (checked: string | null | undefined, sender: string) => {
    const domain = (checked ?? '').toLowerCase().replace(/^.*@/, '');
    return domain !== '' && (domain === sender || domain.endsWith(`.${sender}`) || sender.endsWith(`.${domain}`));
};

/** Whether our mail server couldn't verify the sender: no passing DMARC, nor a passing SPF or DKIM for the sender's own domain. */
export function unverified(message: Message): boolean {
    const auth = message.auth;
    if (!auth || (!auth.spf && !auth.dkim && !auth.dmarc)) return false;
    const sender = message.from.email.toLowerCase().replace(/^.*@/, '');
    return (
        auth.dmarc !== 'pass' &&
        !(auth.spf === 'pass' && aligned(auth.mailfrom, sender)) &&
        !(auth.dkim === 'pass' && aligned(auth.dkim_domain, sender))
    );
}

function xsrf(): string {
    const match = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : '';
}

/** Upload a file to a draft; inline images come back with the link the body shows them by. */
export async function uploadAttachment(draft: string, file: File, inline = false): Promise<Attachment & { url?: string | null }> {
    const body = new FormData();
    body.append('file', file);
    if (inline) body.append('inline', '1');
    const response = await fetch(route('mail.attachments.store', draft), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'X-XSRF-TOKEN': xsrf(), 'X-Requested-With': 'XMLHttpRequest' },
        body,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
        throw new HttpError(data.message ?? (response.status === 413 ? 'Attachments can be 25 MB in total.' : 'Upload failed.'), response.status);
    return data as Attachment;
}

/** The text a reply quotes: "On <date>, <name> wrote:" and the message. */
export function quote(message: Message): string {
    return `<p></p><p>On ${mailDate(message.sent_at, true)}, ${personName(message.from)} &lt;${message.from.email}&gt; wrote:</p><blockquote>${message.html ?? ''}</blockquote>`;
}

export function forwardBlock(message: Message): string {
    const list = (people: Person[]) => people.map((person) => (person.name ? `${person.name} &lt;${person.email}&gt;` : person.email)).join(', ');
    return `<p></p><p>---------- Forwarded message ---------<br>From: ${list([message.from])}<br>Date: ${mailDate(message.sent_at, true)}<br>Subject: ${message.subject}<br>To: ${list(message.to)}</p>${message.html ?? ''}`;
}
