import { type MailTemplate, type Signature } from '@/components/mail/composer';
import { ForwardingSettings } from '@/components/mail/forwarding-settings';
import { LabelSettings } from '@/components/mail/label-settings';
import { type DesktopNotifications, desktopNotifications, setDesktopNotifications } from '@/components/mail/mail-notifier';
import { WritingSettings } from '@/components/mail/writing-settings';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label as FieldLabel } from '@/components/ui/label';
import { requestJson } from '@/lib/drive';
import {
    CATEGORY_TABS,
    type FilterActions,
    type FilterCriteria,
    type ForwardingAddress,
    type Label,
    type MailFilter,
    type Vacation,
} from '@/lib/mail';
import { cn } from '@/lib/utils';
import { router } from '@inertiajs/react';
import { Filter, Pencil, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

interface Props {
    open: boolean;
    address: string;
    signature: string;
    writing: {
        signatures: Signature[];
        signatureNew: string | null;
        signatureReply: string | null;
        addresses: string[];
        addressSignatures: Record<string, { new?: string | null; reply?: string | null }>;
        templates: MailTemplate[];
    };
    vacation: Vacation;
    undoSeconds: number;
    layout: InboxLayout;
    blocked: string[];
    askImages: boolean;
    forwarding: ForwardingAddress[];
    forwardTo: string | null;
    forwardKeep: string;
    labels: Label[];
    filters: MailFilter[];
    initialTab?: 'general' | 'forwarding' | 'filters' | 'labels';
    /** "Filter messages like these": a new filter, filled in. */
    newFilter?: FilterCriteria;
    onClose: () => void;
}

const CRITERIA: { key: keyof Omit<FilterCriteria, 'has_attachment'>; label: string }[] = [
    { key: 'from', label: 'From' },
    { key: 'to', label: 'To' },
    { key: 'subject', label: 'Subject' },
    { key: 'has_words', label: 'Has the words' },
    { key: 'doesnt_have', label: "Doesn't have" },
];
const ACTIONS: { key: keyof Omit<FilterActions, 'label'>; label: string }[] = [
    { key: 'skip_inbox', label: 'Skip the Inbox (Archive it)' },
    { key: 'mark_read', label: 'Mark as read' },
    { key: 'star', label: 'Star it' },
    { key: 'never_spam', label: 'Never send it to Spam' },
    { key: 'trash', label: 'Delete it' },
    { key: 'important', label: 'Always mark it as important' },
    { key: 'not_important', label: 'Never mark it as important' },
];

/** A filter in words: Matches: from:(ada) subject:(invoice) — Do this: Skip Inbox, Apply label "Invoices". */
function describe(filter: MailFilter, labels: Label[], templates: MailTemplate[]): { matches: string; actions: string } {
    const { criteria, actions } = filter;
    const matches = [
        ...CRITERIA.filter((each) => criteria[each.key]).map((each) =>
            each.key === 'has_words'
                ? criteria.has_words
                : each.key === 'doesnt_have'
                  ? `-{${criteria.doesnt_have}}`
                  : `${each.key}:(${criteria[each.key]})`,
        ),
        criteria.has_attachment ? 'has:attachment' : null,
    ]
        .filter(Boolean)
        .join(' ');
    const label = labels.find((each) => each.id === actions.label);
    const done = [
        ...ACTIONS.filter((each) => actions[each.key]).map((each) => each.label),
        label ? `Apply label “${label.name}”` : null,
        actions.forward ? `Forward to ${actions.forward}` : null,
        actions.template ? `Send template “${templates.find((each) => each.id === actions.template)?.name ?? '…'}”` : null,
    ].filter(Boolean);
    return { matches, actions: done.join(', ') };
}

function FilterEditor({
    filter,
    labels,
    forwardTargets,
    templates,
    onDone,
}: {
    filter: { id?: string; criteria: FilterCriteria; actions: FilterActions };
    labels: Label[];
    /** Confirmed forwarding addresses. */
    forwardTargets: string[];
    templates: MailTemplate[];
    onDone: (message?: string) => void;
}) {
    const [criteria, setCriteria] = useState<FilterCriteria>(filter.criteria);
    const [actions, setActions] = useState<FilterActions>(filter.actions);
    const [applyExisting, setApplyExisting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const save = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        try {
            const result = await requestJson<{ applied: number }>(
                filter.id ? 'PUT' : 'POST',
                filter.id ? route('mail.filters.update', filter.id) : route('mail.filters.store'),
                { criteria, actions, apply_existing: applyExisting },
            );
            router.reload({ only: ['filters', 'threads', 'counts'] });
            onDone(applyExisting ? `Filter saved and applied to ${result.applied} message${result.applied === 1 ? '' : 's'}.` : 'Filter saved.');
        } catch (failure) {
            setError((failure as Error).message);
        }
    };

    return (
        <form onSubmit={save} className="space-y-4">
            <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium">Matches</legend>
                {CRITERIA.map((each) => (
                    <div key={each.key} className="grid grid-cols-[8rem_1fr] items-center gap-2">
                        <FieldLabel htmlFor={`filter-${each.key}`} className="text-xs">
                            {each.label}
                        </FieldLabel>
                        <Input
                            id={`filter-${each.key}`}
                            value={criteria[each.key] ?? ''}
                            onChange={(event) => setCriteria({ ...criteria, [each.key]: event.target.value })}
                            maxLength={each.key === 'has_words' || each.key === 'doesnt_have' ? 500 : 255}
                        />
                    </div>
                ))}
                <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                        checked={!!criteria.has_attachment}
                        onCheckedChange={(on) => setCriteria({ ...criteria, has_attachment: on === true })}
                    />
                    Has attachment
                </label>
            </fieldset>
            <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium">Do this</legend>
                {ACTIONS.map((each) => (
                    <label key={each.key} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={!!actions[each.key]} onCheckedChange={(on) => setActions({ ...actions, [each.key]: on === true })} />
                        {each.label}
                    </label>
                ))}
                <div className="flex items-center gap-2 text-sm">
                    <Checkbox
                        checked={!!actions.label}
                        disabled={!labels.length}
                        onCheckedChange={(on) => setActions({ ...actions, label: on === true ? labels[0]?.id : undefined })}
                        aria-label="Apply the label"
                    />
                    Apply the label
                    <select
                        aria-label="Label to apply"
                        className="border-input bg-background rounded-md border px-2 py-1 text-sm"
                        value={actions.label ?? ''}
                        disabled={!labels.length}
                        onChange={(event) => setActions({ ...actions, label: event.target.value || undefined })}
                    >
                        <option value="">{labels.length ? 'Choose label…' : 'No labels yet'}</option>
                        {labels.map((label) => (
                            <option key={label.id} value={label.id}>
                                {label.name}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="flex items-center gap-2 text-sm">
                    <Checkbox
                        checked={!!actions.forward}
                        disabled={!forwardTargets.length}
                        onCheckedChange={(on) => setActions({ ...actions, forward: on === true ? forwardTargets[0] : undefined })}
                        aria-label="Forward it"
                    />
                    Forward it to
                    <select
                        aria-label="Forward to"
                        className="border-input bg-background rounded-md border px-2 py-1 text-sm"
                        value={actions.forward ?? ''}
                        disabled={!forwardTargets.length}
                        onChange={(event) => setActions({ ...actions, forward: event.target.value || undefined })}
                    >
                        <option value="">{forwardTargets.length ? 'Choose an address…' : 'No confirmed forwarding addresses'}</option>
                        {forwardTargets.map((address) => (
                            <option key={address} value={address}>
                                {address}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="flex items-center gap-2 text-sm">
                    <Checkbox
                        checked={!!actions.template}
                        disabled={!templates.length}
                        onCheckedChange={(on) => setActions({ ...actions, template: on === true ? templates[0]?.id : undefined })}
                        aria-label="Send a template"
                    />
                    Send template
                    <select
                        aria-label="Template to send"
                        className="border-input bg-background rounded-md border px-2 py-1 text-sm"
                        value={actions.template ?? ''}
                        disabled={!templates.length}
                        onChange={(event) => setActions({ ...actions, template: event.target.value || undefined })}
                    >
                        <option value="">{templates.length ? 'Choose a template…' : 'No templates yet (save one from the composer)'}</option>
                        {templates.map((template) => (
                            <option key={template.id} value={template.id}>
                                {template.name}
                            </option>
                        ))}
                    </select>
                </div>
                {actions.template && <p className="text-muted-foreground pl-6 text-xs">Sent as a reply to the sender, at most once a day to each.</p>}
            </fieldset>
            <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={applyExisting} onCheckedChange={(on) => setApplyExisting(on === true)} />
                Also apply filter to matching conversations
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => onDone()}>
                    Cancel
                </Button>
                <Button>{filter.id ? 'Save filter' : 'Create filter'}</Button>
            </div>
        </form>
    );
}

/** How the inbox looks: which conversations come first, a reading pane beside or below the list, row height, page size. */
export interface InboxLayout {
    inbox_type: 'default' | 'important' | 'unread' | 'starred';
    reading_pane: 'none' | 'right' | 'below';
    density: 'default' | 'compact';
    page_size: 25 | 50 | 100;
    /** Suggest mail to reply to and sent mail to follow up on. */
    nudges: boolean;
    /** Category tabs beside Primary (with the default inbox type). */
    categories: string[];
    /** A conversation on one row; off: each message on its own. */
    conversation_view: boolean;
}

const INBOX_TYPES: [InboxLayout['inbox_type'], string][] = [
    ['default', 'Default'],
    ['important', 'Important first'],
    ['unread', 'Unread first'],
    ['starred', 'Starred first'],
];

/** Mail settings: the address, signature, undo send, vacation responder, filters and labels. */
export function MailSettings({
    open,
    address,
    writing,
    vacation: initial,
    undoSeconds,
    layout: initialLayout,
    blocked,
    askImages,
    forwarding,
    forwardTo,
    forwardKeep,
    labels,
    filters,
    initialTab,
    newFilter,
    onClose,
}: Props) {
    const [tab, setTab] = useState<'general' | 'writing' | 'forwarding' | 'filters' | 'labels'>(initialTab ?? 'general');
    const [editing, setEditing] = useState<{ id?: string; criteria: FilterCriteria; actions: FilterActions } | null>(
        newFilter ? { criteria: newFilter, actions: {} } : null,
    );
    const [undo, setUndo] = useState(undoSeconds);
    const [ask, setAsk] = useState(askImages);
    const [layout, setLayout] = useState<InboxLayout>(initialLayout);
    const [vacation, setVacation] = useState<Vacation>(initial);
    const [saved, setSaved] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const save = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        try {
            await requestJson('PUT', route('mail.settings.update'), {
                vacation,
                undo_seconds: undo,
                ask_images: ask,
                ...layout,
            });
            setSaved('Saved');
            router.reload({ only: ['settings', 'threads', 'nudges', 'counts', 'category'] });
        } catch (failure) {
            setError((failure as Error).message);
        }
    };
    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>Mail settings</DialogTitle>
                    <DialogDescription>Your address: {address}</DialogDescription>
                </DialogHeader>
                <div className="bg-muted grid grid-cols-5 gap-1 rounded-lg p-1 text-sm" role="tablist">
                    {(['general', 'writing', 'forwarding', 'filters', 'labels'] as const).map((each) => (
                        <button
                            key={each}
                            role="tab"
                            aria-selected={tab === each}
                            onClick={() => (setTab(each), setSaved(null))}
                            className={cn('rounded-md py-1.5 capitalize', tab === each && 'bg-background font-medium shadow-sm')}
                        >
                            {each}
                        </button>
                    ))}
                </div>
                {tab === 'writing' ? (
                    <WritingSettings {...writing} />
                ) : tab === 'general' ? (
                    <form onSubmit={save} className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
                        <div className="grid grid-cols-3 gap-4">
                            <div className="space-y-1">
                                <FieldLabel htmlFor="inbox-type" className="text-sm font-medium">
                                    Inbox type
                                </FieldLabel>
                                <select
                                    id="inbox-type"
                                    className="border-input bg-background w-full rounded-md border px-2 py-1 text-sm"
                                    value={layout.inbox_type}
                                    onChange={(event) => setLayout({ ...layout, inbox_type: event.target.value as InboxLayout['inbox_type'] })}
                                >
                                    {INBOX_TYPES.map(([value, name]) => (
                                        <option key={value} value={value}>
                                            {name}
                                        </option>
                                    ))}
                                </select>
                                {layout.inbox_type === 'default' && (
                                    <fieldset className="space-y-1 pt-2">
                                        <legend className="text-muted-foreground mb-1 text-xs">Categories (tabs beside Primary)</legend>
                                        {CATEGORY_TABS.filter((tab) => tab.key !== 'primary').map((tab) => (
                                            <label key={tab.key} className="flex items-center gap-2 text-sm">
                                                <input
                                                    type="checkbox"
                                                    checked={layout.categories.includes(tab.key)}
                                                    onChange={(event) =>
                                                        setLayout({
                                                            ...layout,
                                                            categories: event.target.checked
                                                                ? [...layout.categories, tab.key]
                                                                : layout.categories.filter((each) => each !== tab.key),
                                                        })
                                                    }
                                                />
                                                {tab.name}
                                            </label>
                                        ))}
                                    </fieldset>
                                )}
                            </div>
                            <fieldset className="space-y-1">
                                <legend className="mb-1 text-sm font-medium">Reading pane</legend>
                                <label className="flex items-center gap-2 text-sm">
                                    <input
                                        type="radio"
                                        name="pane"
                                        checked={layout.reading_pane === 'none'}
                                        onChange={() => setLayout({ ...layout, reading_pane: 'none' })}
                                    />{' '}
                                    No split
                                </label>
                                <label className="flex items-center gap-2 text-sm">
                                    <input
                                        type="radio"
                                        name="pane"
                                        checked={layout.reading_pane === 'right'}
                                        onChange={() => setLayout({ ...layout, reading_pane: 'right' })}
                                    />{' '}
                                    Right of inbox
                                </label>
                                <label className="flex items-center gap-2 text-sm">
                                    <input
                                        type="radio"
                                        name="pane"
                                        checked={layout.reading_pane === 'below'}
                                        onChange={() => setLayout({ ...layout, reading_pane: 'below' })}
                                    />{' '}
                                    Below inbox
                                </label>
                            </fieldset>
                            <fieldset className="space-y-1">
                                <legend className="mb-1 text-sm font-medium">Density</legend>
                                <label className="flex items-center gap-2 text-sm">
                                    <input
                                        type="radio"
                                        name="density"
                                        checked={layout.density === 'default'}
                                        onChange={() => setLayout({ ...layout, density: 'default' })}
                                    />{' '}
                                    Default
                                </label>
                                <label className="flex items-center gap-2 text-sm">
                                    <input
                                        type="radio"
                                        name="density"
                                        checked={layout.density === 'compact'}
                                        onChange={() => setLayout({ ...layout, density: 'compact' })}
                                    />{' '}
                                    Compact
                                </label>
                                <label className="flex items-center gap-2 pt-2 text-sm">
                                    Show
                                    <select
                                        aria-label="Conversations per page"
                                        className="border-input bg-background rounded-md border px-1 py-0.5 text-sm"
                                        value={layout.page_size}
                                        onChange={(event) =>
                                            setLayout({ ...layout, page_size: Number(event.target.value) as InboxLayout['page_size'] })
                                        }
                                    >
                                        {[25, 50, 100].map((size) => (
                                            <option key={size} value={size}>
                                                {size}
                                            </option>
                                        ))}
                                    </select>
                                    per page
                                </label>
                            </fieldset>
                        </div>
                        <label className="flex items-start gap-2 text-sm">
                            <input
                                type="checkbox"
                                className="mt-1"
                                checked={layout.conversation_view}
                                onChange={(event) => setLayout({ ...layout, conversation_view: event.target.checked })}
                            />
                            <span>
                                <span className="block font-medium">Conversation view</span>
                                <span className="text-muted-foreground block text-xs">
                                    Messages on the same topic grouped together. Off: each message on its own row.
                                </span>
                            </span>
                        </label>
                        <DesktopNotificationSetting />
                        <label className="flex items-start gap-2 text-sm">
                            <input
                                type="checkbox"
                                className="mt-1"
                                checked={layout.nudges}
                                onChange={(event) => setLayout({ ...layout, nudges: event.target.checked })}
                            />
                            <span>
                                <span className="block font-medium">Nudges</span>
                                <span className="text-muted-foreground block text-xs">
                                    At the top of the inbox: important mail you haven’t answered, and mail you sent that nobody has, after 3 days.
                                </span>
                            </span>
                        </label>
                        <div className="flex items-center gap-3">
                            <FieldLabel htmlFor="undo-seconds" className="text-sm font-medium">
                                Undo send
                            </FieldLabel>
                            <span className="text-muted-foreground text-sm">Send cancellation period:</span>
                            <select
                                id="undo-seconds"
                                className="border-input bg-background rounded-md border px-2 py-1 text-sm"
                                value={undo}
                                onChange={(event) => setUndo(Number(event.target.value))}
                            >
                                {[5, 10, 20, 30].map((seconds) => (
                                    <option key={seconds} value={seconds}>
                                        {seconds} seconds
                                    </option>
                                ))}
                            </select>
                        </div>
                        <fieldset className="space-y-1.5">
                            <legend className="mb-1 text-sm font-medium">Images</legend>
                            <p className="text-muted-foreground text-xs">
                                Images from elsewhere always load through MegaWerk, so senders don’t see you open their mail.
                            </p>
                            <label className="flex items-center gap-2 text-sm">
                                <input type="radio" name="images" checked={!ask} onChange={() => setAsk(false)} /> Always display external images
                            </label>
                            <label className="flex items-center gap-2 text-sm">
                                <input type="radio" name="images" checked={ask} onChange={() => setAsk(true)} /> Ask before displaying external images
                            </label>
                        </fieldset>
                        <fieldset className="space-y-3">
                            <legend className="text-sm font-medium">Vacation responder</legend>
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox checked={vacation.enabled} onCheckedChange={(on) => setVacation({ ...vacation, enabled: on === true })} />{' '}
                                Send an automatic reply
                            </label>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <FieldLabel htmlFor="vacation-start" className="text-xs">
                                        First day
                                    </FieldLabel>
                                    <Input
                                        id="vacation-start"
                                        type="date"
                                        value={vacation.starts_at ?? ''}
                                        onChange={(event) => setVacation({ ...vacation, starts_at: event.target.value || null })}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <FieldLabel htmlFor="vacation-end" className="text-xs">
                                        Last day (optional)
                                    </FieldLabel>
                                    <Input
                                        id="vacation-end"
                                        type="date"
                                        value={vacation.ends_at ?? ''}
                                        onChange={(event) => setVacation({ ...vacation, ends_at: event.target.value || null })}
                                    />
                                </div>
                            </div>
                            <Input
                                aria-label="Reply subject"
                                placeholder="Subject (optional)"
                                value={vacation.subject}
                                onChange={(event) => setVacation({ ...vacation, subject: event.target.value })}
                            />
                            <textarea
                                aria-label="Reply message"
                                rows={4}
                                placeholder="I'm away until…"
                                value={vacation.message}
                                onChange={(event) => setVacation({ ...vacation, message: event.target.value })}
                                className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
                            />
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox
                                    checked={vacation.contacts_only}
                                    onCheckedChange={(on) => setVacation({ ...vacation, contacts_only: on === true })}
                                />{' '}
                                Only reply to people in my organization
                            </label>
                        </fieldset>
                        {error && <p className="text-sm text-red-600">{error}</p>}
                        <div className="flex items-center justify-end gap-3">
                            <span className="text-muted-foreground text-sm">{saved}</span>
                            <Button>Save changes</Button>
                        </div>
                    </form>
                ) : tab === 'forwarding' ? (
                    <ForwardingSettings addresses={forwarding} forwardTo={forwardTo} forwardKeep={forwardKeep} />
                ) : tab === 'filters' ? (
                    <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
                        {editing ? (
                            <FilterEditor
                                filter={editing}
                                labels={labels}
                                forwardTargets={forwarding.filter((each) => each.verified_at).map((each) => each.address)}
                                templates={writing.templates}
                                onDone={(message) => (setEditing(null), setSaved(message ?? null))}
                            />
                        ) : (
                            <>
                                <p className="text-muted-foreground text-sm">Filters sort incoming mail as it arrives.</p>
                                <ul className="space-y-1">
                                    {filters.map((filter) => {
                                        const words = describe(filter, labels, writing.templates);
                                        return (
                                            <li key={filter.id} className="flex items-start gap-2 rounded-md border px-3 py-2 text-sm">
                                                <Filter className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate">Matches: {words.matches}</span>
                                                    <span className="text-muted-foreground block text-xs">Do this: {words.actions}</span>
                                                </span>
                                                <button
                                                    type="button"
                                                    aria-label="Edit filter"
                                                    className="text-muted-foreground rounded p-1 hover:bg-black/5"
                                                    onClick={() => setEditing(filter)}
                                                >
                                                    <Pencil className="size-4" />
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-label="Delete filter"
                                                    className="text-muted-foreground rounded p-1 hover:bg-black/5"
                                                    onClick={() =>
                                                        confirm('Delete this filter?') &&
                                                        requestJson('DELETE', route('mail.filters.destroy', filter.id)).then(() =>
                                                            router.reload({ only: ['filters'] }),
                                                        )
                                                    }
                                                >
                                                    <Trash2 className="size-4" />
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                                {saved && <p className="text-muted-foreground text-sm">{saved}</p>}
                                <Button variant="outline" onClick={() => setEditing({ criteria: {}, actions: {} })}>
                                    Create a new filter
                                </Button>
                                <section className="space-y-2 border-t pt-3">
                                    <h3 className="text-sm font-medium">Blocked addresses</h3>
                                    <p className="text-muted-foreground text-sm">Messages from these addresses go to Spam.</p>
                                    {blocked.length === 0 && <p className="text-muted-foreground text-sm">You haven’t blocked anyone.</p>}
                                    <ul className="space-y-1">
                                        {blocked.map((email) => (
                                            <li key={email} className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                                                <span className="min-w-0 flex-1 truncate">{email}</span>
                                                <button
                                                    type="button"
                                                    className="text-sm underline"
                                                    onClick={() =>
                                                        requestJson('DELETE', route('mail.blocked.destroy'), { email }).then(() =>
                                                            router.reload({ only: ['settings'] }),
                                                        )
                                                    }
                                                >
                                                    Unblock
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            </>
                        )}
                    </div>
                ) : (
                    <LabelSettings labels={labels} />
                )}
            </DialogContent>
        </Dialog>
    );
}

/** Desktop notifications for new mail, in this browser: asks for permission when turned on. */
function DesktopNotificationSetting() {
    const supported = typeof window !== 'undefined' && 'Notification' in window;
    const [value, setValue] = useState<DesktopNotifications>(desktopNotifications);
    const [permission, setPermission] = useState(supported ? Notification.permission : 'denied');
    const choose = async (next: DesktopNotifications) => {
        if (next !== 'off' && supported && Notification.permission === 'default') setPermission(await Notification.requestPermission());
        setDesktopNotifications(next);
        setValue(next);
    };
    const options: [DesktopNotifications, string][] = [
        ['all', 'New mail'],
        ['important', 'Important mail only'],
        ['off', 'Off'],
    ];

    return (
        <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-medium">Desktop notifications</legend>
            <div className="flex flex-wrap gap-4">
                {options.map(([option, name]) => (
                    <label key={option} className="flex items-center gap-2 text-sm">
                        <input type="radio" name="desktop" checked={value === option} disabled={!supported} onChange={() => void choose(option)} />{' '}
                        {name}
                    </label>
                ))}
            </div>
            <p className="text-muted-foreground text-xs">
                {!supported
                    ? 'This browser can’t show notifications.'
                    : permission === 'denied' && value !== 'off'
                      ? 'This browser blocks notifications from MegaWerk. Allow them in the site settings.'
                      : 'In this browser, while MegaWerk is open in a tab.'}
            </p>
        </fieldset>
    );
}
