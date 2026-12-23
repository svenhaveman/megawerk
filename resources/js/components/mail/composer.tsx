import { DrivePicker, type PickedItem } from '@/components/mail/drive-picker';
import { PickTimeDialog } from '@/components/mail/when';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { requestJson } from '@/lib/drive';
import { type Attachment, type Person, scheduleChoices, type SendResult, uploadAttachment, whenLabel } from '@/lib/mail';
import { cn } from '@/lib/utils';
import Image from '@tiptap/extension-image';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
    Bold,
    CalendarClock,
    ChevronDown,
    FileText,
    HardDrive,
    ImageIcon,
    Italic,
    Link2,
    List,
    ListOrdered,
    Maximize2,
    Minimize2,
    Minus,
    Paperclip,
    PenLine,
    Trash2,
    Underline,
    X,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

export interface ComposeStart {
    /** A key so a new compose window replaces the old one. */
    key: string;
    draftId?: string;
    to?: Person[];
    cc?: Person[];
    bcc?: Person[];
    subject?: string;
    html?: string;
    inReplyTo?: string | null;
    attachments?: Attachment[];
    /** Forwarding: the message whose attachments come along. */
    forwardFrom?: string;
    /** The address to send from (an alias); the mailbox's own by default. */
    from?: string;
}

export interface Signature {
    id: string;
    name: string;
    html: string;
}

export interface MailTemplate {
    id: string;
    name: string;
    subject: string;
    html: string;
}

/** What the composer offers for writing: addresses to send from, signatures and templates. */
export interface Writing {
    addresses: string[];
    signatures: Signature[];
    templates: MailTemplate[];
    /** The demo: mail reaches people on the demo only. */
    outsideHeld?: boolean;
}

/** The body with the signature swapped (or added, or taken away): it sits after a "-- " line, before any quote. */
export function withSignature(html: string, signature: string | null): string {
    const page = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    const body = page.body;
    const quote = (node: Element) => node.tagName === 'BLOCKQUOTE' || (node.textContent ?? '').trim().startsWith('---------- Forwarded message');
    const blocks = Array.from(body.children);
    const separator = blocks.find((node) => node.tagName === 'P' && (node.textContent ?? '').trim() === '--');
    if (separator) {
        let node: Element | null = separator;
        while (node && !quote(node)) {
            const next: Element | null = node.nextElementSibling;
            node.remove();
            node = next;
        }
    }
    if (signature) {
        const holder = page.createElement('div');
        holder.innerHTML = `<p>-- </p>${signature}`;
        const before = Array.from(body.children).find(quote) ?? null;
        Array.from(holder.childNodes).forEach((child) => body.insertBefore(child, before));
    }
    return body.innerHTML;
}

/** The valid addresses in typed text, such as "ada@acme.eu, bob@globex.eu". */
const typedAddresses = (text: string): Person[] =>
    text
        .split(/[,;\s]+/)
        .filter((part) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(part))
        .map((email) => ({ name: null, email: email.toLowerCase() }));

/** To, Cc and Bcc as chips, with suggestions from colleagues and past correspondents. */
function Recipients({
    label,
    people,
    onChange,
    onTyping,
    autoFocus,
}: {
    label: string;
    people: Person[];
    onChange: (people: Person[]) => void;
    /** What is typed but not yet a chip, so sending right away still includes it. */
    onTyping: (text: string) => void;
    autoFocus?: boolean;
}) {
    const [text, setText] = useState('');
    const [suggestions, setSuggestions] = useState<Person[]>([]);
    const [highlight, setHighlight] = useState(0);
    const taken = useRef(false);

    useEffect(() => {
        if (!text.trim()) return setSuggestions([]);
        const timer = window.setTimeout(() => {
            requestJson<{ people: Person[] }>('GET', route('mail.contacts', { q: text.trim() })).then(
                ({ people: found }) => setSuggestions(found.filter((person) => !people.some((each) => each.email === person.email))),
                () => setSuggestions([]),
            );
        }, 150);
        return () => window.clearTimeout(timer);
    }, [text, people]);

    const type = (value: string) => {
        setText(value);
        onTyping(value);
    };
    const add = (person: Person) => {
        onChange([...people, person]);
        type('');
        setSuggestions([]);
    };
    const commit = () => {
        const valid = typedAddresses(text);
        if (valid.length) onChange([...people, ...valid]);
        type('');
    };
    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (suggestions.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            setHighlight((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
        } else if (event.metaKey || event.ctrlKey) {
            return; // ⌘Enter sends, typed text included
        } else if (event.key === 'Enter' || event.key === 'Tab' || event.key === ',') {
            // Tab takes the address and moves on to the next field (whose blur mustn't take it again).
            if (event.key === 'Tab') taken.current = true;
            else event.preventDefault();
            if (suggestions.length) add(suggestions[highlight]);
            else if (text.trim()) commit();
        } else if (event.key === 'Backspace' && !text && people.length) {
            onChange(people.slice(0, -1));
        }
    };

    return (
        <div className="relative flex min-h-9 flex-wrap items-center gap-1 border-b px-3 py-1 text-sm">
            <span className="text-muted-foreground w-8 shrink-0">{label}</span>
            {people.map((person) => (
                <span key={person.email} className="bg-muted flex items-center gap-1 rounded-full py-0.5 pr-1 pl-2.5 text-xs" title={person.email}>
                    {person.name || person.email}
                    <button
                        type="button"
                        aria-label={`Remove ${person.email}`}
                        className="hover:bg-background rounded-full p-0.5"
                        onClick={() => onChange(people.filter((each) => each !== person))}
                    >
                        <X className="size-3" />
                    </button>
                </span>
            ))}
            <input
                autoFocus={autoFocus}
                aria-label={label}
                value={text}
                onChange={(event) => {
                    type(event.target.value);
                    setHighlight(0);
                }}
                onKeyDown={onKeyDown}
                onBlur={() => (taken.current ? (taken.current = false) : commit())}
                className="min-w-24 flex-1 bg-transparent py-1 outline-none"
            />
            {suggestions.length > 0 && (
                <ul className="bg-popover absolute top-full left-10 z-50 w-72 overflow-hidden rounded-lg border py-1 shadow-lg" role="listbox">
                    {suggestions.map((person, index) => (
                        <li key={person.email} role="option" aria-selected={index === highlight}>
                            <button
                                type="button"
                                onMouseDown={(event) => (event.preventDefault(), add(person))}
                                className={cn('flex w-full flex-col px-3 py-1.5 text-left', index === highlight && 'bg-muted')}
                            >
                                <span className="truncate font-medium">{person.name || person.email}</span>
                                {person.name && <span className="text-muted-foreground truncate text-xs">{person.email}</span>}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

interface Props {
    start: ComposeStart;
    signature: string;
    /** The signature that goes with sending from an address, swapped in when From changes. */
    signatureFor?: (from: string) => string;
    writing: Writing;
    onClose: () => void;
    onSent: (result: SendResult) => void;
}

/** The compose window in the corner: saves itself as a draft while you type. */
export function Composer({ start, signature, signatureFor, writing, onClose, onSent }: Props) {
    const [from, setFrom] = useState(start.from ?? writing.addresses[0]);
    const [templates, setTemplates] = useState(writing.templates);
    const [to, setTo] = useState<Person[]>(start.to ?? []);
    const [cc, setCc] = useState<Person[]>(start.cc ?? []);
    const [bcc, setBcc] = useState<Person[]>(start.bcc ?? []);
    const [showCopies, setShowCopies] = useState((start.cc?.length ?? 0) + (start.bcc?.length ?? 0) > 0);
    const [subject, setSubject] = useState(start.subject ?? '');
    const [attachments, setAttachments] = useState<Attachment[]>(start.attachments ?? []);
    const [size, setSize] = useState<'normal' | 'minimised' | 'full'>('normal');
    const [status, setStatus] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const draftId = useRef<string | undefined>(start.draftId);
    const files = useRef<HTMLInputElement>(null);
    const photos = useRef<HTMLInputElement>(null);
    const [drivePicker, setDrivePicker] = useState(false);
    const [pickingTime, setPickingTime] = useState(false);
    const dirty = useRef(false);
    const [revision, setRevision] = useState(0);

    const editor = useEditor({
        extensions: [StarterKit.configure({ link: { openOnClick: false, autolink: true } }), Image.configure({ inline: false, allowBase64: false })],
        // Replies and forwards start in the body, above the quote; a new message starts in To.
        autofocus: start.to?.length || start.html ? 'start' : false,
        content: start.html ?? (signature ? `<p></p><p></p><p>-- </p>${signature}` : ''),
        editorProps: {
            attributes: { class: 'mail-compose min-h-40 px-3 py-2 text-sm outline-none', 'aria-label': 'Message body' },
            // Pasted or dropped images go in the body.
            handlePaste: (_view, event) => insertImages(event.clipboardData?.files),
            handleDrop: (_view, event) => insertImages((event as DragEvent).dataTransfer?.files),
        },
        onUpdate: () => {
            dirty.current = true;
            setRevision((value) => value + 1);
        },
    });

    // On the demo: who this message won't reach, said before sending rather than in a note afterwards.
    const [outside, setOutside] = useState<string[]>([]);
    useEffect(() => {
        const addresses = [...to, ...cc, ...bcc].map((person) => person.email);
        if (!writing.outsideHeld || addresses.length === 0) return setOutside([]);
        const timer = window.setTimeout(() => {
            requestJson<{ outside: string[] }>('POST', route('mail.recipients.outside'), { addresses }).then(
                (result) => setOutside(result.outside),
                () => setOutside([]),
            );
        }, 300);
        return () => window.clearTimeout(timer);
    }, [to, cc, bcc, writing.outsideHeld]);

    const typing = useRef({ to: '', cc: '', bcc: '' });
    const withTyped = (people: Person[], text: string) => [
        ...people,
        ...typedAddresses(text).filter((person) => !people.some((each) => each.email === person.email)),
    ];
    const payload = () => ({
        to: withTyped(to, typing.current.to),
        cc: withTyped(cc, typing.current.cc),
        bcc: withTyped(bcc, typing.current.bcc),
        subject,
        html: editor?.getHTML() ?? '',
        in_reply_to: start.inReplyTo ?? null,
        from: from && from !== writing.addresses[0] ? from : null,
    });
    const saveDraft = async () => {
        const result = await requestJson<{ id: string }>(
            draftId.current ? 'PUT' : 'POST',
            draftId.current ? route('mail.drafts.update', draftId.current) : route('mail.drafts.store'),
            payload(),
        );
        draftId.current = result.id;
        dirty.current = false;
        setStatus('Draft saved');
        return result.id;
    };

    // Save a moment after the last change.
    useEffect(() => {
        if (!dirty.current && revision === 0) return;
        dirty.current = true;
        const timer = window.setTimeout(() => saveDraft().catch(() => setStatus('Couldn’t save the draft')), 1500);
        return () => window.clearTimeout(timer);
    }, [to, cc, bcc, subject, revision, from]); // eslint-disable-line react-hooks/exhaustive-deps

    const switchSignature = (html: string | null) => {
        editor?.commands.setContent(withSignature(editor.getHTML(), html), { emitUpdate: true });
    };
    const insertTemplate = (template: MailTemplate) => {
        if (!subject.trim()) setSubject(template.subject);
        editor?.chain().focus().insertContent(template.html).run();
    };
    const saveTemplate = async () => {
        const name = prompt('Name the template', subject || 'Template');
        if (!name?.trim()) return;
        // The body without the signature or the quote.
        const body = withSignature(editor?.getHTML() ?? '', null).split('<blockquote')[0];
        try {
            const template = await requestJson<MailTemplate>('POST', route('mail.templates.store'), { name: name.trim(), subject, html: body });
            setTemplates((current) => [...current, template].sort((a, b) => a.name.localeCompare(b.name)));
            setStatus(`Saved as the template “${template.name}”.`);
        } catch (error) {
            setStatus((error as Error).message);
        }
    };

    function insertImages(list: FileList | null | undefined): boolean {
        const images = Array.from(list ?? []).filter((file) => file.type.startsWith('image/'));
        if (!images.length) return false;
        void (async () => {
            try {
                const id = draftId.current ?? (await saveDraft());
                for (const image of images) {
                    setStatus(`Uploading ${image.name}…`);
                    const uploaded = await uploadAttachment(id, image, true);
                    if (uploaded.url) editor?.chain().focus().setImage({ src: uploaded.url, alt: image.name }).run();
                }
                setStatus(null);
            } catch (error) {
                setStatus((error as Error).message);
            }
        })();
        return true;
    }

    // Forwarding brings the original's attachments along.
    useEffect(() => {
        if (!start.forwardFrom) return;
        void (async () => {
            try {
                const id = draftId.current ?? (await saveDraft());
                const result = await requestJson<{ attachments: Attachment[] }>('POST', route('mail.attachments.forward', id), {
                    message: start.forwardFrom,
                });
                setAttachments((current) => [...current, ...result.attachments]);
            } catch (error) {
                setStatus((error as Error).message);
            }
        })();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const attachFromDrive = async (items: PickedItem[]) => {
        setDrivePicker(false);
        try {
            const id = draftId.current ?? (await saveDraft());
            for (const item of items) {
                setStatus(`Attaching ${item.name}…`);
                const attachment = await requestJson<Attachment>('POST', route('mail.attachments.drive', id), { item: item.id });
                setAttachments((current) => [...current, attachment]);
            }
            setStatus(null);
        } catch (error) {
            setStatus((error as Error).message);
        }
    };
    const linkFromDrive = (items: PickedItem[]) => {
        setDrivePicker(false);
        const links = items.map((item) => `<a href="${item.url}">${item.name.replace(/</g, '&lt;')}</a>`).join('<br>');
        editor?.chain().focus().insertContent(`<p>${links}</p>`).run();
    };

    const attach = async (list: FileList | null) => {
        if (!list?.length) return;
        try {
            const id = draftId.current ?? (await saveDraft());
            for (const file of Array.from(list)) {
                setStatus(`Uploading ${file.name}…`);
                const attachment = await uploadAttachment(id, file);
                setAttachments((current) => [...current, attachment]);
            }
            setStatus(null);
        } catch (error) {
            setStatus((error as Error).message);
        }
    };

    /** Send now (held for the undo window) or at a time. */
    const send = async (at?: Date) => {
        const data = payload();
        if (!data.to.length && !data.cc.length && !data.bcc.length) return setStatus('Add at least one recipient.');
        setSending(true);
        try {
            const result = await requestJson<SendResult>('POST', route('mail.send'), {
                ...data,
                draft: draftId.current ?? null,
                ...(at ? { send_at: at.toISOString() } : { undo: true }),
            });
            onSent(result);
        } catch (error) {
            setStatus((error as Error).message);
            setSending(false);
        }
    };

    const discard = async () => {
        if (draftId.current) await requestJson('DELETE', route('mail.drafts.destroy', draftId.current)).catch(() => undefined);
        onClose();
    };

    const close = async () => {
        if (dirty.current) await saveDraft().catch(() => undefined);
        onClose();
    };

    const tool = (label: string, active: boolean, run: () => void, icon: React.ReactNode) => (
        <button
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={active}
            onMouseDown={(event) => event.preventDefault()}
            onClick={run}
            className={cn('rounded p-1.5 hover:bg-black/5 dark:hover:bg-white/10', active && 'bg-black/10 dark:bg-white/15')}
        >
            {icon}
        </button>
    );

    return (
        <section
            role="dialog"
            aria-label="New message"
            className={cn(
                'bg-background fixed z-50 flex flex-col overflow-hidden rounded-t-xl border shadow-2xl',
                size === 'full' ? 'inset-8 rounded-xl' : 'right-6 bottom-0 w-[min(560px,calc(100vw-2rem))]',
                size === 'minimised' ? 'h-11' : size === 'normal' ? 'h-[min(560px,calc(100vh-6rem))]' : '',
            )}
            onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                    event.preventDefault();
                    void send();
                } else if ((event.metaKey || event.ctrlKey) && event.shiftKey && ['c', 'b'].includes(event.key.toLowerCase())) {
                    event.preventDefault();
                    setShowCopies(true);
                    const field = event.key.toLowerCase() === 'c' ? 'Cc' : 'Bcc';
                    const composer = event.currentTarget;
                    window.setTimeout(() => composer.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)?.focus());
                }
                event.stopPropagation();
            }}
        >
            <header
                className="bg-muted flex h-11 shrink-0 cursor-pointer items-center gap-1 px-4 text-sm font-medium"
                onClick={() => setSize(size === 'minimised' ? 'normal' : 'minimised')}
            >
                <span className="min-w-0 flex-1 truncate">{subject || 'New message'}</span>
                <button
                    type="button"
                    aria-label="Minimise"
                    className="rounded p-1 hover:bg-black/10"
                    onClick={(event) => (event.stopPropagation(), setSize(size === 'minimised' ? 'normal' : 'minimised'))}
                >
                    <Minus className="size-4" />
                </button>
                <button
                    type="button"
                    aria-label={size === 'full' ? 'Exit full screen' : 'Full screen'}
                    className="rounded p-1 hover:bg-black/10"
                    onClick={(event) => (event.stopPropagation(), setSize(size === 'full' ? 'normal' : 'full'))}
                >
                    {size === 'full' ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
                </button>
                <button
                    type="button"
                    aria-label="Save and close"
                    className="rounded p-1 hover:bg-black/10"
                    onClick={(event) => (event.stopPropagation(), void close())}
                >
                    <X className="size-4" />
                </button>
            </header>
            {size !== 'minimised' && (
                <>
                    {writing.addresses.length > 1 && (
                        <label className="flex items-center gap-2 border-b px-3 py-1.5 text-sm">
                            <span className="text-muted-foreground w-10">From</span>
                            <select
                                className="min-w-0 flex-1 bg-transparent outline-none"
                                aria-label="From"
                                value={from}
                                onChange={(event) => {
                                    const next = event.target.value;
                                    if (signatureFor && signatureFor(next) !== signatureFor(from)) switchSignature(signatureFor(next) || null);
                                    setFrom(next);
                                }}
                            >
                                {writing.addresses.map((address) => (
                                    <option key={address} value={address}>
                                        {address}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                    <Recipients
                        label="To"
                        people={to}
                        onChange={(next) => (setTo(next), (dirty.current = true))}
                        onTyping={(text) => (typing.current.to = text)}
                        autoFocus={!start.to?.length}
                    />
                    {showCopies ? (
                        <>
                            <Recipients label="Cc" people={cc} onChange={setCc} onTyping={(text) => (typing.current.cc = text)} />
                            <Recipients label="Bcc" people={bcc} onChange={setBcc} onTyping={(text) => (typing.current.bcc = text)} />
                        </>
                    ) : (
                        <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground self-end px-3 pt-1 text-xs"
                            onClick={() => setShowCopies(true)}
                            // Out of the Tab order: Tab goes from To to Subject; ⌘⇧C and ⌘⇧B add Cc and Bcc.
                            tabIndex={-1}
                            title="Add Cc (⌘⇧C) or Bcc (⌘⇧B)"
                        >
                            Cc / Bcc
                        </button>
                    )}
                    {outside.length > 0 && (
                        <p role="status" className="border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                            {outside.join(', ')} {outside.length === 1 ? 'isn’t' : 'aren’t'} on the demo. Mail reaches people on the demo only, so{' '}
                            {outside.length === 1 ? 'this address won’t' : 'these addresses won’t'} get it.{' '}
                            <a href={route('help.show', 'self-hosting')} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                                How to mail anyone
                            </a>
                        </p>
                    )}
                    <input
                        aria-label="Subject"
                        placeholder="Subject"
                        value={subject}
                        onChange={(event) => setSubject(event.target.value)}
                        className="border-b px-3 py-2 text-sm outline-none"
                    />
                    <div className="min-h-0 flex-1 overflow-y-auto" onClick={() => editor?.commands.focus()}>
                        <EditorContent editor={editor} />
                    </div>
                    {attachments.length > 0 && (
                        <ul className="flex flex-wrap gap-2 border-t px-3 py-2">
                            {attachments.map((attachment) => (
                                <li key={attachment.id} className="bg-muted flex items-center gap-1 rounded-md py-1 pr-1 pl-2 text-xs">
                                    <Paperclip className="size-3" />
                                    <span className="max-w-48 truncate">{attachment.name}</span>
                                    <button
                                        type="button"
                                        aria-label={`Remove ${attachment.name}`}
                                        className="hover:bg-background rounded p-0.5"
                                        onClick={() => {
                                            void requestJson('DELETE', route('mail.attachments.destroy', attachment.id));
                                            setAttachments((current) => current.filter((each) => each.id !== attachment.id));
                                        }}
                                    >
                                        <X className="size-3" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <footer className="flex items-center gap-1 border-t px-3 py-2">
                        <div className="flex">
                            <Button
                                className="rounded-l-full rounded-r-none px-6"
                                disabled={sending}
                                onClick={() => void send()}
                                title="Send (⌘Enter)"
                            >
                                Send
                            </Button>
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        className="rounded-l-none rounded-r-full border-l border-white/30 px-2"
                                        disabled={sending}
                                        aria-label="More send options"
                                        title="More send options"
                                    >
                                        <ChevronDown className="size-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" side="top" className="w-80">
                                    <DropdownMenuLabel>Schedule send</DropdownMenuLabel>
                                    {scheduleChoices().map((choice) => (
                                        <DropdownMenuItem key={choice.label} onSelect={() => void send(choice.at)}>
                                            <span className="flex-1 whitespace-nowrap">{choice.label}</span>
                                            <span className="text-muted-foreground text-xs">{whenLabel(choice.at)}</span>
                                        </DropdownMenuItem>
                                    ))}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onSelect={() => setPickingTime(true)}>
                                        <CalendarClock /> Pick date and time
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                        <div className="ml-2 flex items-center">
                            {tool('Bold', !!editor?.isActive('bold'), () => editor?.chain().focus().toggleBold().run(), <Bold className="size-4" />)}
                            {tool(
                                'Italic',
                                !!editor?.isActive('italic'),
                                () => editor?.chain().focus().toggleItalic().run(),
                                <Italic className="size-4" />,
                            )}
                            {tool(
                                'Underline',
                                !!editor?.isActive('underline'),
                                () => editor?.chain().focus().toggleUnderline().run(),
                                <Underline className="size-4" />,
                            )}
                            {tool(
                                'Bulleted list',
                                !!editor?.isActive('bulletList'),
                                () => editor?.chain().focus().toggleBulletList().run(),
                                <List className="size-4" />,
                            )}
                            {tool(
                                'Numbered list',
                                !!editor?.isActive('orderedList'),
                                () => editor?.chain().focus().toggleOrderedList().run(),
                                <ListOrdered className="size-4" />,
                            )}
                            {tool(
                                'Link',
                                !!editor?.isActive('link'),
                                () => {
                                    const url = prompt('Link to', editor?.getAttributes('link').href ?? 'https://');
                                    if (url === null) return;
                                    if (url === '') editor?.chain().focus().unsetLink().run();
                                    else editor?.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
                                },
                                <Link2 className="size-4" />,
                            )}
                            {tool('Attach files', false, () => files.current?.click(), <Paperclip className="size-4" />)}
                            {tool('Insert files using Drive', false, () => setDrivePicker(true), <HardDrive className="size-4" />)}
                            {tool('Insert photo', false, () => photos.current?.click(), <ImageIcon className="size-4" />)}
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <button
                                        type="button"
                                        aria-label="Insert signature"
                                        title="Insert signature"
                                        className="rounded p-1.5 hover:bg-black/5 dark:hover:bg-white/10"
                                    >
                                        <PenLine className="size-4" />
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" side="top">
                                    <DropdownMenuItem onSelect={() => switchSignature(null)}>No signature</DropdownMenuItem>
                                    {writing.signatures.map((each) => (
                                        <DropdownMenuItem key={each.id} onSelect={() => switchSignature(each.html)}>
                                            {each.name}
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <button
                                        type="button"
                                        aria-label="Templates"
                                        title="Templates"
                                        className="rounded p-1.5 hover:bg-black/5 dark:hover:bg-white/10"
                                    >
                                        <FileText className="size-4" />
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" side="top" className="w-56">
                                    {templates.length === 0 && <DropdownMenuItem disabled>No templates yet</DropdownMenuItem>}
                                    {templates.map((template) => (
                                        <DropdownMenuItem key={template.id} onSelect={() => insertTemplate(template)}>
                                            {template.name}
                                        </DropdownMenuItem>
                                    ))}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onSelect={() => void saveTemplate()}>Save draft as template</DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                        <span className="text-muted-foreground ml-2 min-w-0 flex-1 truncate text-xs" aria-live="polite">
                            {status}
                        </span>
                        <button
                            type="button"
                            aria-label="Discard draft"
                            title="Discard draft"
                            className="text-muted-foreground rounded p-1.5 hover:bg-black/5"
                            onClick={() => void discard()}
                        >
                            <Trash2 className="size-4" />
                        </button>
                        <input
                            ref={files}
                            type="file"
                            multiple
                            hidden
                            onChange={(event) => (void attach(event.target.files), (event.target.value = ''))}
                        />
                        <input
                            ref={photos}
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={(event) => (insertImages(event.target.files), (event.target.value = ''))}
                        />
                    </footer>
                </>
            )}
            {pickingTime && (
                <PickTimeDialog
                    open
                    title="Schedule send"
                    action="Schedule send"
                    onPick={(at) => (setPickingTime(false), void send(at))}
                    onClose={() => setPickingTime(false)}
                />
            )}
            <DrivePicker
                open={drivePicker}
                onAttach={(items) => void attachFromDrive(items)}
                onLink={linkFromDrive}
                onClose={() => setDrivePicker(false)}
            />
        </section>
    );
}
