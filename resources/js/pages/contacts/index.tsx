import { birthdayText, type Contact, ContactEditor, type Label, labelName } from '@/components/contacts/contact-editor';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import { formatDate, postJson, requestJson } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    Building2,
    Cake,
    Clock,
    Download,
    Globe,
    History,
    Mail,
    MapPin,
    MoreVertical,
    Pencil,
    Phone,
    Plus,
    RotateCcw,
    Search,
    Star,
    StickyNote,
    Tag,
    Trash2,
    Upload,
    UserPlus,
    UserRound,
    Users,
    Wand2,
    X,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

type View = 'contacts' | 'frequent' | 'other' | 'directory' | 'merge' | 'trash' | 'label';

interface Props {
    view: View;
    label: string | null;
    contacts: Contact[];
    labels: Label[];
    counts: { contacts: number; trash: number };
    frequent: { email: string; name: string | null; uses: number; contact_id: string | null }[];
    others: { email: string; name: string | null; last_used_at: string | null }[];
    directory: { id: number; name: string; email: string; role: string | null }[];
    duplicates: string[][];
}

const AVATAR = ['bg-sky-600', 'bg-emerald-600', 'bg-amber-600', 'bg-rose-600', 'bg-violet-600', 'bg-teal-600', 'bg-orange-600', 'bg-indigo-600'];

export function Avatar({ name, photo, className }: { name: string; photo?: string | null; className?: string }) {
    const hash = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0);
    if (photo) return <img src={photo} alt="" className={cn('size-9 shrink-0 rounded-full object-cover', className)} />;
    return (
        <span
            className={cn(
                'flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-medium text-white',
                AVATAR[hash % AVATAR.length],
                className,
            )}
            aria-hidden="true"
        >
            {(name.trim()[0] ?? '?').toUpperCase()}
        </span>
    );
}

const matches = (contact: Contact, query: string) =>
    !query ||
    [
        contact.name,
        contact.company,
        contact.job_title,
        contact.notes,
        ...(contact.emails ?? []).map((email) => email.value),
        ...(contact.phones ?? []).map((phone) => phone.value),
    ].some((value) => value?.toLowerCase().includes(query));

export default function Contacts({ view, label, contacts, labels, counts, frequent, others, directory, duplicates }: Props) {
    const { notice } = usePage<SharedData>().props;
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [editing, setEditing] = useState<Contact | 'new' | null>(null);
    const [prefill, setPrefill] = useState<Partial<Contact> | undefined>(undefined);
    // A contact from a link (search results) opens straight away.
    const [viewing, setViewing] = useState<Contact | null>(
        () => contacts.find((each) => each.id === new URLSearchParams(window.location.search).get('contact')) ?? null,
    );
    const [importing, setImporting] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [labelDialog, setLabelDialog] = useState<Label | 'new' | null>(null);
    const [message, setMessage] = useState<string | null>(notice);
    const query = search.trim().toLowerCase();
    const shown = useMemo(() => contacts.filter((contact) => matches(contact, query)), [contacts, query]);
    const byId = useMemo(() => new Map(contacts.map((contact) => [contact.id, contact])), [contacts]);
    const currentLabel = labels.find((each) => each.id === label);

    useEffect(() => setSelected(new Set()), [view, label]);
    useEffect(() => setMessage(notice), [notice]);

    const reload = () => router.reload({ only: ['contacts', 'labels', 'counts', 'frequent', 'others', 'duplicates'] });
    const batch = (action: string, extra: Record<string, unknown> = {}, ids = [...selected]) =>
        router.post(
            route('contacts.batch'),
            { action, ids, ...extra },
            {
                preserveScroll: true,
                onSuccess: () => action !== 'star' && action !== 'unstar' && action !== 'label' && action !== 'unlabel' && setSelected(new Set()),
            },
        );

    const addPerson = async (email: string, name: string | null) => {
        const contact = await postJson<Contact>(route('contacts.add'), { email, name });
        reload();
        setMessage(`${contact.name} is in your contacts now.`);
    };

    const toggle = (id: string) =>
        setSelected((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const searchBox = (
        <div className="relative max-w-3xl">
            <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
            <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search contacts"
                className="bg-muted h-11 rounded-full pl-11"
            />
        </div>
    );

    const nav = (href: string, icon: ReactNode, text: string, active: boolean, count?: number) => (
        <Link
            href={href}
            className={cn(
                'flex h-9 items-center gap-3 rounded-full px-4 text-sm',
                active ? 'bg-primary/15 text-primary font-medium' : 'hover:bg-muted',
            )}
        >
            <span className="[&_svg]:size-4">{icon}</span>
            <span className="flex-1 truncate">{text}</span>
            {count !== undefined && count > 0 && <span className="text-xs">{count}</span>}
        </Link>
    );

    const title = {
        contacts: 'Contacts',
        frequent: 'Frequently contacted',
        other: 'Other contacts',
        directory: 'Directory',
        merge: 'Merge and fix',
        trash: 'Trash',
        label: currentLabel?.name ?? 'Label',
    }[view];
    const inTrash = view === 'trash';
    const allSelected = shown.length > 0 && shown.every((contact) => selected.has(contact.id));

    return (
        <AppLayout app="contacts" search={searchBox}>
            <Head title={title} />
            <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 pb-4 md:flex-row md:gap-2 md:pl-2">
                <aside className="flex w-full shrink-0 flex-col gap-1 md:w-60 md:pl-2">
                    <Button
                        size="lg"
                        variant="outline"
                        className="bg-background hover:bg-background mb-3 h-14 w-fit rounded-2xl border-none px-5 text-base shadow-md hover:shadow-lg"
                        onClick={() => {
                            setPrefill(currentLabel ? { labels: [currentLabel.id] } : undefined);
                            setEditing('new');
                        }}
                    >
                        <UserPlus className="size-5" /> Create contact
                    </Button>
                    {nav(route('contacts.index'), <UserRound />, 'Contacts', view === 'contacts', counts.contacts)}
                    {nav(route('contacts.view', 'frequent'), <Clock />, 'Frequently contacted', view === 'frequent')}
                    {nav(route('contacts.view', 'other'), <History />, 'Other contacts', view === 'other')}
                    {nav(route('contacts.view', 'directory'), <Building2 />, 'Directory', view === 'directory')}
                    <p className="text-muted-foreground mt-4 px-4 text-xs font-medium tracking-wide uppercase">Fix and manage</p>
                    {nav(route('contacts.view', 'merge'), <Wand2 />, 'Merge and fix', view === 'merge')}
                    <button
                        type="button"
                        className="hover:bg-muted flex h-9 items-center gap-3 rounded-full px-4 text-sm"
                        onClick={() => setImporting(true)}
                    >
                        <Upload className="size-4" /> Import
                    </button>
                    <button
                        type="button"
                        className="hover:bg-muted flex h-9 items-center gap-3 rounded-full px-4 text-sm"
                        onClick={() => setExporting(true)}
                    >
                        <Download className="size-4" /> Export
                    </button>
                    {nav(route('contacts.view', 'trash'), <Trash2 />, 'Trash', view === 'trash', counts.trash)}
                    <div className="mt-4 flex items-center justify-between px-4">
                        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Labels</p>
                        <Button variant="ghost" size="icon" className="size-7" aria-label="Create label" onClick={() => setLabelDialog('new')}>
                            <Plus />
                        </Button>
                    </div>
                    {labels.map((each) => (
                        <div key={each.id} className="group relative">
                            {nav(route('contacts.label', each.id), <Tag />, each.name, view === 'label' && label === each.id, each.contacts_count)}
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="absolute top-1 right-8 size-7 opacity-0 group-hover:opacity-100 focus:opacity-100"
                                        aria-label={`Options for ${each.name}`}
                                    >
                                        <MoreVertical />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start">
                                    <DropdownMenuItem onSelect={() => setLabelDialog(each)}>
                                        <Pencil /> Rename
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onSelect={() =>
                                            confirm(`Delete the label “${each.name}”? The contacts stay.`) &&
                                            requestJson('DELETE', route('contacts.labels.destroy', each.id)).then(() =>
                                                view === 'label' && label === each.id ? router.visit(route('contacts.index')) : reload(),
                                            )
                                        }
                                    >
                                        <Trash2 /> Delete label
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                    ))}
                </aside>

                <section className="bg-background flex min-w-0 flex-1 flex-col rounded-2xl p-4" aria-label={title}>
                    <div className="mb-3 flex min-h-10 items-center gap-2">
                        {selected.size > 0 ? (
                            <div
                                className="bg-muted flex h-10 min-w-0 flex-1 items-center gap-1 rounded-full px-1 text-sm"
                                role="toolbar"
                                aria-label="Selection"
                            >
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-full"
                                    aria-label="Clear selection"
                                    onClick={() => setSelected(new Set())}
                                >
                                    <X />
                                </Button>
                                <span className="mr-2 font-medium">{selected.size} selected</span>
                                {inTrash ? (
                                    <>
                                        <Button variant="ghost" size="sm" className="rounded-full" onClick={() => batch('restore')}>
                                            <RotateCcw /> Recover
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="rounded-full text-red-600"
                                            onClick={() => confirm('Delete these contacts forever?') && batch('purge')}
                                        >
                                            <Trash2 /> Delete forever
                                        </Button>
                                    </>
                                ) : (
                                    <>
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <Button variant="ghost" size="sm" className="rounded-full">
                                                    <Tag /> Manage labels
                                                </Button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="start" className="w-56">
                                                {labels.length === 0 && (
                                                    <DropdownMenuLabel className="text-muted-foreground text-xs">No labels yet</DropdownMenuLabel>
                                                )}
                                                {labels.map((each) => {
                                                    const all = [...selected].every((id) => byId.get(id)?.labels.includes(each.id));
                                                    return (
                                                        <DropdownMenuItem
                                                            key={each.id}
                                                            onSelect={() => batch(all ? 'unlabel' : 'label', { label: each.id })}
                                                        >
                                                            <input type="checkbox" readOnly checked={all} className="pointer-events-none" />{' '}
                                                            {each.name}
                                                        </DropdownMenuItem>
                                                    );
                                                })}
                                                <DropdownMenuSeparator />
                                                <DropdownMenuItem onSelect={() => setLabelDialog('new')}>
                                                    <Plus /> Create label
                                                </DropdownMenuItem>
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="size-8 rounded-full"
                                            aria-label="Export"
                                            title="Export"
                                            onClick={() => setExporting(true)}
                                        >
                                            <Download />
                                        </Button>
                                        {selected.size >= 2 && selected.size <= 50 && (
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="rounded-full"
                                                onClick={() =>
                                                    postJson(route('contacts.merge'), { ids: [...selected] }).then(
                                                        () => (setSelected(new Set()), reload(), setMessage('Contacts merged.')),
                                                        (error) => setMessage((error as Error).message),
                                                    )
                                                }
                                            >
                                                <Wand2 /> Merge
                                            </Button>
                                        )}
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="size-8 rounded-full"
                                            aria-label="Delete"
                                            title="Delete"
                                            onClick={() => batch('trash')}
                                        >
                                            <Trash2 />
                                        </Button>
                                    </>
                                )}
                            </div>
                        ) : (
                            <h1 className="flex-1 text-xl">
                                {title}
                                {(view === 'contacts' || view === 'label') && (
                                    <span className="text-muted-foreground ml-2 text-base">({contacts.length})</span>
                                )}
                            </h1>
                        )}
                        {inTrash && contacts.length > 0 && selected.size === 0 && (
                            <Button
                                variant="ghost"
                                onClick={() =>
                                    confirm('Delete everything in the trash forever?') &&
                                    batch(
                                        'purge',
                                        {},
                                        contacts.map((contact) => contact.id),
                                    )
                                }
                            >
                                Empty trash
                            </Button>
                        )}
                    </div>
                    {message && (
                        <div className="mb-3 flex items-center gap-3 rounded-lg bg-amber-100 px-4 py-2 text-sm text-amber-900" role="status">
                            {message}
                            <button className="ml-auto font-medium underline" onClick={() => setMessage(null)}>
                                Dismiss
                            </button>
                        </div>
                    )}

                    {(view === 'contacts' || view === 'label' || view === 'trash') &&
                        (shown.length === 0 ? (
                            <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 py-20 text-center">
                                <Users className="size-12 opacity-40" />
                                <p>
                                    {query
                                        ? 'No contacts match your search.'
                                        : inTrash
                                          ? 'Trash is empty. Contacts you delete stay here until you empty it.'
                                          : 'No contacts yet. Create one, or import them from a .csv or .vcf file.'}
                                </p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full table-fixed text-sm">
                                    <thead className="text-muted-foreground border-b text-left text-xs">
                                        <tr>
                                            <th className="w-10 py-2 pl-2">
                                                <input
                                                    type="checkbox"
                                                    aria-label="Select all"
                                                    checked={allSelected}
                                                    onChange={() =>
                                                        setSelected(allSelected ? new Set() : new Set(shown.map((contact) => contact.id)))
                                                    }
                                                />
                                            </th>
                                            <th className="py-2 font-medium">Name</th>
                                            <th className="hidden py-2 font-medium md:table-cell">Email</th>
                                            <th className="hidden w-40 py-2 font-medium lg:table-cell">Phone number</th>
                                            <th className="hidden py-2 font-medium xl:table-cell">Job title & company</th>
                                            <th className="hidden w-44 py-2 font-medium lg:table-cell">Labels</th>
                                            <th className="w-12" />
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {shown.map((contact) => (
                                            <tr
                                                key={contact.id}
                                                aria-selected={selected.has(contact.id)}
                                                className={cn(
                                                    'group hover:bg-muted/60 cursor-pointer border-b',
                                                    selected.has(contact.id) && 'bg-primary/10',
                                                )}
                                                onClick={() => setViewing(contact)}
                                            >
                                                <td className="py-2 pl-2" onClick={(event) => event.stopPropagation()}>
                                                    <input
                                                        type="checkbox"
                                                        aria-label={`Select ${contact.name}`}
                                                        checked={selected.has(contact.id)}
                                                        onChange={() => toggle(contact.id)}
                                                    />
                                                </td>
                                                <td className="py-2">
                                                    <span className="flex min-w-0 items-center gap-3">
                                                        <Avatar name={contact.name} photo={contact.photo_url} className="size-8" />
                                                        <span className="truncate">{contact.name}</span>
                                                    </span>
                                                </td>
                                                <td className="text-muted-foreground hidden truncate md:table-cell">{contact.emails?.[0]?.value}</td>
                                                <td className="text-muted-foreground hidden truncate lg:table-cell">{contact.phones?.[0]?.value}</td>
                                                <td className="text-muted-foreground hidden truncate xl:table-cell">
                                                    {[contact.job_title, contact.company].filter(Boolean).join(', ')}
                                                </td>
                                                <td className="hidden lg:table-cell">
                                                    <span className="flex flex-wrap gap-1">
                                                        {contact.labels.slice(0, 2).map((id) => (
                                                            <span key={id} className="bg-muted truncate rounded-full px-2 py-0.5 text-xs">
                                                                {labels.find((each) => each.id === id)?.name}
                                                            </span>
                                                        ))}
                                                        {contact.labels.length > 2 && (
                                                            <span className="text-muted-foreground text-xs">+{contact.labels.length - 2}</span>
                                                        )}
                                                    </span>
                                                </td>
                                                <td onClick={(event) => event.stopPropagation()}>
                                                    {!inTrash && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className={cn(
                                                                'size-8',
                                                                !contact.starred && 'opacity-0 group-hover:opacity-100 focus:opacity-100',
                                                            )}
                                                            aria-label={contact.starred ? `Unstar ${contact.name}` : `Star ${contact.name}`}
                                                            onClick={() => batch(contact.starred ? 'unstar' : 'star', {}, [contact.id])}
                                                        >
                                                            <Star className={cn(contact.starred && 'fill-amber-400 text-amber-400')} />
                                                        </Button>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ))}

                    {(view === 'frequent' || view === 'other') && (
                        <ul className="divide-y">
                            {(view === 'frequent' ? frequent : others)
                                .filter((person) => !query || `${person.name ?? ''} ${person.email}`.toLowerCase().includes(query))
                                .map((person) => {
                                    const contactId = 'contact_id' in person ? person.contact_id : null;
                                    return (
                                        <li key={person.email} className="flex items-center gap-3 py-2">
                                            <Avatar name={person.name || person.email} className="size-8" />
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm">{person.name || person.email}</p>
                                                <p className="text-muted-foreground truncate text-xs">
                                                    {person.email}
                                                    {'uses' in person && ` · ${person.uses} ${person.uses === 1 ? 'message' : 'messages'}`}
                                                    {'last_used_at' in person && person.last_used_at && ` · last ${formatDate(person.last_used_at)}`}
                                                </p>
                                            </div>
                                            {contactId ? (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => byId.has(contactId) && setViewing(byId.get(contactId)!)}
                                                >
                                                    In contacts
                                                </Button>
                                            ) : (
                                                <Button variant="outline" size="sm" onClick={() => void addPerson(person.email, person.name)}>
                                                    <UserPlus /> Add to contacts
                                                </Button>
                                            )}
                                        </li>
                                    );
                                })}
                            {(view === 'frequent' ? frequent : others).length === 0 && (
                                <p className="text-muted-foreground py-16 text-center text-sm">
                                    {view === 'frequent'
                                        ? 'People you write to often will show up here.'
                                        : 'People you write to in Mail who aren’t in your contacts show up here.'}
                                </p>
                            )}
                        </ul>
                    )}

                    {view === 'directory' && (
                        <ul className="divide-y">
                            {directory
                                .filter((person) => !query || `${person.name} ${person.email}`.toLowerCase().includes(query))
                                .map((person) => (
                                    <li key={person.id} className="flex items-center gap-3 py-2">
                                        <Avatar name={person.name} className="size-8" />
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm">{person.name}</p>
                                            <p className="text-muted-foreground truncate text-xs">{person.email}</p>
                                        </div>
                                        <Button variant="ghost" size="icon" asChild aria-label={`Email ${person.name}`}>
                                            <a href={route('mail.index', { compose: person.email })}>
                                                <Mail />
                                            </a>
                                        </Button>
                                        <Button variant="outline" size="sm" onClick={() => void addPerson(person.email, person.name)}>
                                            <UserPlus /> Add to contacts
                                        </Button>
                                    </li>
                                ))}
                        </ul>
                    )}

                    {view === 'merge' && (
                        <div className="space-y-3">
                            {duplicates.length === 0 ? (
                                <p className="text-muted-foreground py-16 text-center text-sm">
                                    No duplicates. Contacts with the same name, email address or phone number would show up here.
                                </p>
                            ) : (
                                <>
                                    <div className="flex items-center justify-between">
                                        <p className="text-muted-foreground text-sm">
                                            {duplicates.length} {duplicates.length === 1 ? 'group of contacts looks' : 'groups of contacts look'} like
                                            the same person.
                                        </p>
                                        <Button
                                            onClick={() =>
                                                Promise.all(duplicates.map((ids) => postJson(route('contacts.merge'), { ids }))).then(
                                                    () => (reload(), setMessage('All duplicates merged.')),
                                                    (error) => setMessage((error as Error).message),
                                                )
                                            }
                                        >
                                            Merge all
                                        </Button>
                                    </div>
                                    {duplicates.map((ids) => (
                                        <div key={ids.join()} className="flex items-center gap-4 rounded-xl border p-3">
                                            <ul className="min-w-0 flex-1 space-y-2">
                                                {ids
                                                    .map((id) => byId.get(id))
                                                    .filter((contact): contact is Contact => !!contact)
                                                    .map((contact) => (
                                                        <li key={contact.id} className="flex items-center gap-3">
                                                            <Avatar name={contact.name} photo={contact.photo_url} className="size-8" />
                                                            <div className="min-w-0">
                                                                <p className="truncate text-sm">{contact.name}</p>
                                                                <p className="text-muted-foreground truncate text-xs">
                                                                    {[
                                                                        ...(contact.emails ?? []).map((email) => email.value),
                                                                        ...(contact.phones ?? []).map((phone) => phone.value),
                                                                    ].join(' · ')}
                                                                </p>
                                                            </div>
                                                        </li>
                                                    ))}
                                            </ul>
                                            <Button
                                                variant="outline"
                                                onClick={() =>
                                                    postJson(route('contacts.merge'), { ids }).then(() => (reload(), setMessage('Contacts merged.')))
                                                }
                                            >
                                                Merge
                                            </Button>
                                        </div>
                                    ))}
                                </>
                            )}
                        </div>
                    )}
                </section>
            </div>

            <ContactView
                contact={viewing}
                labels={labels}
                onClose={() => setViewing(null)}
                onEdit={(contact) => {
                    setViewing(null);
                    setEditing(contact);
                }}
                onTrash={(contact) => {
                    setViewing(null);
                    batch(contact.trashed_at ? 'restore' : 'trash', {}, [contact.id]);
                }}
            />
            <ContactEditor
                contact={editing}
                prefill={prefill}
                labels={labels}
                onClose={() => setEditing(null)}
                onSaved={(contact) => {
                    setEditing(null);
                    reload();
                    setViewing(contact);
                }}
            />
            <LabelDialog label={labelDialog} onClose={() => setLabelDialog(null)} onSaved={() => (setLabelDialog(null), reload())} />
            <ImportDialog open={importing} onClose={() => setImporting(false)} />
            <ExportDialog
                open={exporting}
                selected={[...selected]}
                labels={labels}
                currentLabel={currentLabel ?? null}
                onClose={() => setExporting(false)}
            />
        </AppLayout>
    );
}

function ContactView({
    contact,
    labels,
    onClose,
    onEdit,
    onTrash,
}: {
    contact: Contact | null;
    labels: Label[];
    onClose: () => void;
    onEdit: (contact: Contact) => void;
    onTrash: (contact: Contact) => void;
}) {
    const row = (icon: ReactNode, children: ReactNode) => (
        <div className="flex gap-3">
            <span className="text-muted-foreground mt-0.5 [&_svg]:size-5">{icon}</span>
            <div className="min-w-0 flex-1 space-y-1 text-sm">{children}</div>
        </div>
    );
    return (
        <Dialog open={contact !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
                {contact && (
                    <>
                        <DialogHeader className="flex-row items-center gap-4 space-y-0">
                            <Avatar name={contact.name} photo={contact.photo_url} className="size-16 text-2xl" />
                            <div className="min-w-0">
                                <DialogTitle className="truncate text-xl">{contact.name}</DialogTitle>
                                {(contact.job_title || contact.company) && (
                                    <DialogDescription>
                                        {[contact.job_title, contact.company, contact.department].filter(Boolean).join(', ')}
                                    </DialogDescription>
                                )}
                                <div className="mt-1 flex flex-wrap gap-1">
                                    {contact.labels.map((id) => (
                                        <span key={id} className="bg-muted rounded-full px-2 py-0.5 text-xs">
                                            {labels.find((each) => each.id === id)?.name}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </DialogHeader>
                        <div className="space-y-4">
                            {!!contact.emails?.length &&
                                row(
                                    <Mail />,
                                    contact.emails.map((email) => (
                                        <p key={email.value}>
                                            <a className="text-primary hover:underline" href={route('mail.index', { compose: email.value })}>
                                                {email.value}
                                            </a>
                                            {email.label && <span className="text-muted-foreground"> · {labelName(email.label)}</span>}
                                        </p>
                                    )),
                                )}
                            {!!contact.phones?.length &&
                                row(
                                    <Phone />,
                                    contact.phones.map((phone) => (
                                        <p key={phone.value}>
                                            <a className="hover:underline" href={`tel:${phone.value.replace(/[^\d+]/g, '')}`}>
                                                {phone.value}
                                            </a>
                                            {phone.label && <span className="text-muted-foreground"> · {labelName(phone.label)}</span>}
                                        </p>
                                    )),
                                )}
                            {!!contact.addresses?.length &&
                                row(
                                    <MapPin />,
                                    contact.addresses.map((address, index) => (
                                        <p key={index} className="whitespace-pre-line">
                                            {[
                                                address.street,
                                                [address.postcode, address.city].filter(Boolean).join(' '),
                                                address.region,
                                                address.country,
                                            ]
                                                .filter(Boolean)
                                                .join('\n')}
                                            {address.label && <span className="text-muted-foreground"> · {labelName(address.label)}</span>}
                                        </p>
                                    )),
                                )}
                            {contact.birthday && row(<Cake />, <p>{birthdayText(contact.birthday)}</p>)}
                            {!!contact.websites?.length &&
                                row(
                                    <Globe />,
                                    contact.websites.map((site) => (
                                        <p key={site.value}>
                                            <a
                                                className="text-primary hover:underline"
                                                href={site.value}
                                                target="_blank"
                                                rel="noopener noreferrer nofollow"
                                            >
                                                {site.value}
                                            </a>
                                        </p>
                                    )),
                                )}
                            {contact.notes && row(<StickyNote />, <p className="whitespace-pre-line">{contact.notes}</p>)}
                        </div>
                        <DialogFooter className="gap-2">
                            <Button variant="ghost" onClick={() => onTrash(contact)}>
                                {contact.trashed_at ? <RotateCcw /> : <Trash2 />} {contact.trashed_at ? 'Recover' : 'Delete'}
                            </Button>
                            {!contact.trashed_at && (
                                <Button onClick={() => onEdit(contact)}>
                                    <Pencil /> Edit
                                </Button>
                            )}
                        </DialogFooter>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}

function LabelDialog({ label, onClose, onSaved }: { label: Label | 'new' | null; onClose: () => void; onSaved: () => void }) {
    const [name, setName] = useState('');
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        setName(label && label !== 'new' ? label.name : '');
        setError(null);
    }, [label]);
    const save = () =>
        requestJson(
            label === 'new' ? 'POST' : 'PATCH',
            label === 'new' ? route('contacts.labels.store') : route('contacts.labels.update', (label as Label).id),
            { name },
        ).then(onSaved, (e) => setError((e as Error).message));
    return (
        <Dialog open={label !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-sm">
                <DialogHeader>
                    <DialogTitle>{label === 'new' ? 'Create label' : 'Rename label'}</DialogTitle>
                </DialogHeader>
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        void save();
                    }}
                    className="space-y-3"
                >
                    <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} aria-label="Label name" />
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={!name.trim()}>
                            Save
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const input = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File | null>(null);
    const [busy, setBusy] = useState(false);
    const { errors } = usePage<SharedData & { errors: Record<string, string> }>().props;
    useEffect(() => setFile(null), [open]);
    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Import contacts</DialogTitle>
                    <DialogDescription>
                        Choose a vCard (.vcf) file, or a .csv file exported from Google Contacts or Outlook. Imported contacts get a label with
                        today’s date.
                    </DialogDescription>
                </DialogHeader>
                <input
                    ref={input}
                    type="file"
                    accept=".vcf,.csv,text/vcard,text/csv"
                    hidden
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
                <Button variant="outline" className="w-fit" onClick={() => input.current?.click()}>
                    <Upload /> {file ? file.name : 'Select file'}
                </Button>
                {errors.file && <p className="text-sm text-red-600">{errors.file}</p>}
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        disabled={!file || busy}
                        onClick={() => {
                            setBusy(true);
                            router.post(
                                route('contacts.import'),
                                { file },
                                { forceFormData: true, preserveScroll: true, onSuccess: onClose, onFinish: () => setBusy(false) },
                            );
                        }}
                    >
                        {busy ? 'Importing…' : 'Import'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function ExportDialog({
    open,
    selected,
    labels,
    currentLabel,
    onClose,
}: {
    open: boolean;
    selected: string[];
    labels: Label[];
    currentLabel: Label | null;
    onClose: () => void;
}) {
    const [which, setWhich] = useState<string>('all');
    const [format, setFormat] = useState<'csv' | 'vcf'>('csv');
    useEffect(
        () => setWhich(selected.length ? 'selected' : currentLabel ? `label:${currentLabel.id}` : 'all'),
        [open, selected.length, currentLabel],
    );
    const url = () =>
        route('contacts.export', {
            format,
            ...(which === 'selected' ? { ids: selected } : which.startsWith('label:') ? { label: which.slice(6) } : {}),
        });
    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Export contacts</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 text-sm">
                    <select
                        value={which}
                        onChange={(event) => setWhich(event.target.value)}
                        className="border-input bg-background h-9 w-full rounded-md border px-2"
                        aria-label="Which contacts"
                    >
                        {selected.length > 0 && <option value="selected">Selected contacts ({selected.length})</option>}
                        <option value="all">All contacts</option>
                        {labels.map((label) => (
                            <option key={label.id} value={`label:${label.id}`}>
                                {label.name} ({label.contacts_count})
                            </option>
                        ))}
                    </select>
                    <fieldset className="space-y-2">
                        <legend className="mb-1 font-medium">Export as</legend>
                        <label className="flex items-center gap-2">
                            <input type="radio" checked={format === 'csv'} onChange={() => setFormat('csv')} /> Google CSV
                        </label>
                        <label className="flex items-center gap-2">
                            <input type="radio" checked={format === 'vcf'} onChange={() => setFormat('vcf')} /> vCard (for iOS Contacts, Outlook and
                            others)
                        </label>
                    </fieldset>
                </div>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button asChild onClick={onClose}>
                        <a href={url()}>
                            <Download /> Export
                        </a>
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
