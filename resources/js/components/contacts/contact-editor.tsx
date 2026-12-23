import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { requestJson } from '@/lib/drive';
import { BriefcaseBusiness, Cake, Camera, Globe, Mail, MapPin, Phone, Plus, StickyNote, Tag, Trash2, User, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

export interface Entry {
    value: string;
    label?: string | null;
}

export interface Address {
    street?: string;
    city?: string;
    region?: string;
    postcode?: string;
    country?: string;
    label?: string | null;
}

export interface Contact {
    id: string;
    name: string;
    prefix: string | null;
    given_name: string | null;
    middle_name: string | null;
    family_name: string | null;
    suffix: string | null;
    nickname: string | null;
    company: string | null;
    job_title: string | null;
    department: string | null;
    birthday: string | null;
    notes: string | null;
    emails: Entry[] | null;
    phones: Entry[] | null;
    addresses: Address[] | null;
    websites: Entry[] | null;
    starred: boolean;
    labels: string[];
    photo_url: string | null;
    trashed_at: string | null;
    updated_at: string;
}

export interface Label {
    id: string;
    name: string;
    contacts_count: number;
}

const LABELS = [
    ['', 'No label'],
    ['mobile', 'Mobile'],
    ['home', 'Home'],
    ['work', 'Work'],
    ['main', 'Main'],
    ['fax', 'Fax'],
    ['other', 'Other'],
] as const;

export const labelName = (label: string | null | undefined) => LABELS.find(([key]) => key === (label ?? ''))?.[1] ?? '';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A birthday in words: "17 May 1990", or "17 May" without a year. */
export function birthdayText(value: string | null): string {
    if (!value) return '';
    const [year, month, day] = value.startsWith('--') ? ['', value.slice(2, 4), value.slice(5, 7)] : value.split('-');
    return `${Number(day)} ${MONTHS[Number(month) - 1]}${year ? ` ${year}` : ''}`;
}

type Draft = Omit<Contact, 'id' | 'name' | 'trashed_at' | 'updated_at' | 'photo_url'>;

/** A picture as a square JPEG of at most 256 pixels, cut from its middle. */
export function squarePhoto(file: File, size = 256): Promise<string> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        const url = URL.createObjectURL(file);
        image.onload = () => {
            const side = Math.min(image.naturalWidth, image.naturalHeight);
            const target = Math.min(size, side);
            const canvas = Object.assign(document.createElement('canvas'), { width: target, height: target });
            canvas
                .getContext('2d')!
                .drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, target, target);
            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('That file isn’t a picture.'));
        };
        image.src = url;
    });
}

const empty = (): Draft => ({
    prefix: null,
    given_name: null,
    middle_name: null,
    family_name: null,
    suffix: null,
    nickname: null,
    company: null,
    job_title: null,
    department: null,
    birthday: null,
    notes: null,
    emails: [{ value: '', label: null }],
    phones: [{ value: '', label: null }],
    addresses: [],
    websites: [],
    starred: false,
    labels: [],
});

function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
    return (
        <div className="flex gap-3">
            <span className="text-muted-foreground mt-2.5 size-5 shrink-0 [&_svg]:size-5">{icon}</span>
            <div className="min-w-0 flex-1 space-y-2">{children}</div>
        </div>
    );
}

function LabelSelect({ value, onChange }: { value: string | null | undefined; onChange: (label: string | null) => void }) {
    return (
        <select
            value={value ?? ''}
            onChange={(event) => onChange(event.target.value || null)}
            className="border-input bg-background h-9 w-28 shrink-0 rounded-md border px-2 text-sm"
            aria-label="Label"
        >
            {LABELS.map(([key, name]) => (
                <option key={key} value={key}>
                    {name}
                </option>
            ))}
        </select>
    );
}

interface Props {
    /** The contact to edit; "new" for a new one (optionally pre-filled); null when closed. */
    contact: Contact | 'new' | null;
    prefill?: Partial<Draft>;
    labels: Label[];
    onClose: () => void;
    onSaved: (contact: Contact) => void;
}

/** Create or edit a contact: names, work, email addresses, phone numbers, addresses, birthday, websites, notes and labels. */
export function ContactEditor({ contact, prefill, labels, onClose, onSaved }: Props) {
    const [draft, setDraft] = useState<Draft>(empty);
    const [more, setMore] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    // A new picture (data: URI), null to take it away, undefined to leave it as it is.
    const [photo, setPhoto] = useState<string | null | undefined>(undefined);
    const photoInput = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (contact === null) return;
        setPhoto(undefined);
        const start = contact === 'new' ? { ...empty(), ...prefill } : { ...empty(), ...contact };
        setDraft({
            ...start,
            emails: start.emails?.length ? start.emails : [{ value: '', label: null }],
            phones: start.phones?.length ? start.phones : [{ value: '', label: null }],
            addresses: start.addresses ?? [],
            websites: start.websites ?? [],
        });
        setMore(contact !== 'new' && !!(contact.prefix || contact.middle_name || contact.suffix || contact.nickname || contact.department));
        setErrors({});
    }, [contact, prefill]);

    const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
    const list = <K extends 'emails' | 'phones' | 'websites'>(key: K) => draft[key] ?? [];
    const setEntry = (key: 'emails' | 'phones' | 'websites', index: number, change: Partial<Entry>) =>
        set(
            key,
            list(key).map((entry, at) => (at === index ? { ...entry, ...change } : entry)),
        );
    // The birthday's parts are kept apart, so a day picked before the month isn't lost.
    const [parts, setParts] = useState({ year: '', month: '', day: '' });
    useEffect(() => {
        if (contact === null) return;
        const value = (contact === 'new' ? prefill?.birthday : contact.birthday) ?? '';
        const [year, month, day] = value.startsWith('--') ? ['', value.slice(2, 4), value.slice(5, 7)] : value ? value.split('-') : ['', '', ''];
        setParts({ year, month, day });
    }, [contact, prefill]);
    const { year, month, day } = parts;
    const setBirthday = (part: 'year' | 'month' | 'day', value: string) => {
        const next = { ...parts, [part]: value };
        setParts(next);
        set('birthday', next.month && next.day ? `${next.year || '-'}-${next.month.padStart(2, '0')}-${next.day.padStart(2, '0')}` : null);
    };

    const save = async () => {
        setSaving(true);
        setErrors({});
        const payload = {
            ...draft,
            emails: list('emails').filter((entry) => entry.value.trim()),
            phones: list('phones').filter((entry) => entry.value.trim()),
            websites: list('websites').filter((entry) => entry.value.trim()),
            addresses: (draft.addresses ?? []).filter((address) => Object.entries(address).some(([key, value]) => key !== 'label' && value?.trim())),
            ...(photo !== undefined ? { photo } : {}),
        };
        try {
            const saved = await requestJson<Contact>(
                contact === 'new' ? 'POST' : 'PATCH',
                contact === 'new' ? route('contacts.store') : route('contacts.update', (contact as Contact).id),
                payload,
            );
            onSaved(saved);
        } catch (error) {
            const failure = error as Error & { errors?: Record<string, string[]> };
            setErrors(
                failure.errors
                    ? Object.fromEntries(Object.entries(failure.errors).map(([key, messages]) => [key, messages[0]]))
                    : { form: failure.message },
            );
        } finally {
            setSaving(false);
        }
    };

    const error = (key: string) => errors[key] && <p className="text-xs text-red-600">{errors[key]}</p>;
    const text = (key: keyof Draft, placeholder: string) => (
        <Input
            value={(draft[key] as string | null) ?? ''}
            onChange={(event) => set(key, (event.target.value || null) as never)}
            placeholder={placeholder}
            aria-label={placeholder}
        />
    );

    return (
        <Dialog open={contact !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{contact === 'new' ? 'Create contact' : 'Edit contact'}</DialogTitle>
                </DialogHeader>
                <form
                    className="space-y-5"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void save();
                    }}
                >
                    {errors.form && <p className="text-sm text-red-600">{errors.form}</p>}
                    <div className="flex items-center gap-4">
                        {(() => {
                            const shown = photo !== undefined ? photo : contact !== 'new' ? (contact?.photo_url ?? null) : null;
                            return (
                                <>
                                    <button
                                        type="button"
                                        className="bg-muted text-muted-foreground flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full"
                                        aria-label={shown ? 'Change photo' : 'Add photo'}
                                        onClick={() => photoInput.current?.click()}
                                    >
                                        {shown ? <img src={shown} alt="" className="size-full object-cover" /> : <Camera className="size-7" />}
                                    </button>
                                    <div className="flex gap-2">
                                        <Button type="button" variant="outline" size="sm" onClick={() => photoInput.current?.click()}>
                                            {shown ? 'Change photo' : 'Add photo'}
                                        </Button>
                                        {shown && (
                                            <Button type="button" variant="ghost" size="sm" onClick={() => setPhoto(null)}>
                                                Remove
                                            </Button>
                                        )}
                                    </div>
                                </>
                            );
                        })()}
                        <input
                            ref={photoInput}
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = '';
                                if (file)
                                    squarePhoto(file).then(setPhoto, (failure: Error) =>
                                        setErrors((current) => ({ ...current, photo: failure.message })),
                                    );
                            }}
                        />
                    </div>
                    {error('photo')}
                    <Row icon={<User />}>
                        {more && text('prefix', 'Prefix')}
                        {text('given_name', 'First name')}
                        {more && text('middle_name', 'Middle name')}
                        {text('family_name', 'Last name')}
                        {more && text('suffix', 'Suffix')}
                        {more && text('nickname', 'Nickname')}
                        {error('given_name')}
                        <button type="button" className="text-primary text-sm hover:underline" onClick={() => setMore(!more)}>
                            {more ? 'Show less' : 'Show more'}
                        </button>
                    </Row>
                    <Row icon={<BriefcaseBusiness />}>
                        {text('company', 'Company')}
                        {text('job_title', 'Job title')}
                        {more && text('department', 'Department')}
                    </Row>
                    <Row icon={<Mail />}>
                        {list('emails').map((entry, index) => (
                            <div key={index} className="flex gap-2">
                                <Input
                                    type="email"
                                    value={entry.value}
                                    onChange={(event) => setEntry('emails', index, { value: event.target.value })}
                                    placeholder="Email"
                                    aria-label="Email"
                                />
                                <LabelSelect value={entry.label} onChange={(label) => setEntry('emails', index, { label })} />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Remove email"
                                    onClick={() =>
                                        set(
                                            'emails',
                                            list('emails').filter((_, at) => at !== index),
                                        )
                                    }
                                >
                                    <X />
                                </Button>
                            </div>
                        ))}
                        {Object.entries(errors)
                            .filter(([key]) => key.startsWith('emails.'))
                            .map(([key, message]) => (
                                <p key={key} className="text-xs text-red-600">
                                    {message}
                                </p>
                            ))}
                        <button
                            type="button"
                            className="text-primary flex items-center gap-1 text-sm hover:underline"
                            onClick={() => set('emails', [...list('emails'), { value: '', label: null }])}
                        >
                            <Plus className="size-4" /> Add email
                        </button>
                    </Row>
                    <Row icon={<Phone />}>
                        {list('phones').map((entry, index) => (
                            <div key={index} className="flex gap-2">
                                <Input
                                    type="tel"
                                    value={entry.value}
                                    onChange={(event) => setEntry('phones', index, { value: event.target.value })}
                                    placeholder="Phone"
                                    aria-label="Phone"
                                />
                                <LabelSelect value={entry.label} onChange={(label) => setEntry('phones', index, { label })} />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Remove phone"
                                    onClick={() =>
                                        set(
                                            'phones',
                                            list('phones').filter((_, at) => at !== index),
                                        )
                                    }
                                >
                                    <X />
                                </Button>
                            </div>
                        ))}
                        {Object.entries(errors)
                            .filter(([key]) => key.startsWith('phones.'))
                            .map(([key, message]) => (
                                <p key={key} className="text-xs text-red-600">
                                    {message}
                                </p>
                            ))}
                        <button
                            type="button"
                            className="text-primary flex items-center gap-1 text-sm hover:underline"
                            onClick={() => set('phones', [...list('phones'), { value: '', label: null }])}
                        >
                            <Plus className="size-4" /> Add phone
                        </button>
                    </Row>
                    <Row icon={<MapPin />}>
                        {(draft.addresses ?? []).map((address, index) => {
                            const change = (part: keyof Address, value: string | null) =>
                                set(
                                    'addresses',
                                    (draft.addresses ?? []).map((each, at) => (at === index ? { ...each, [part]: value ?? undefined } : each)),
                                );
                            return (
                                <div key={index} className="space-y-2 rounded-md border p-2">
                                    <Input
                                        value={address.street ?? ''}
                                        onChange={(event) => change('street', event.target.value)}
                                        placeholder="Street address"
                                        aria-label="Street address"
                                    />
                                    <div className="grid grid-cols-2 gap-2">
                                        <Input
                                            value={address.postcode ?? ''}
                                            onChange={(event) => change('postcode', event.target.value)}
                                            placeholder="Postcode"
                                            aria-label="Postcode"
                                        />
                                        <Input
                                            value={address.city ?? ''}
                                            onChange={(event) => change('city', event.target.value)}
                                            placeholder="City"
                                            aria-label="City"
                                        />
                                        <Input
                                            value={address.region ?? ''}
                                            onChange={(event) => change('region', event.target.value)}
                                            placeholder="Region"
                                            aria-label="Region"
                                        />
                                        <Input
                                            value={address.country ?? ''}
                                            onChange={(event) => change('country', event.target.value)}
                                            placeholder="Country"
                                            aria-label="Country"
                                        />
                                    </div>
                                    <div className="flex justify-between">
                                        <LabelSelect value={address.label} onChange={(label) => change('label', label)} />
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() =>
                                                set(
                                                    'addresses',
                                                    (draft.addresses ?? []).filter((_, at) => at !== index),
                                                )
                                            }
                                        >
                                            <Trash2 /> Remove
                                        </Button>
                                    </div>
                                </div>
                            );
                        })}
                        <button
                            type="button"
                            className="text-primary flex items-center gap-1 text-sm hover:underline"
                            onClick={() => set('addresses', [...(draft.addresses ?? []), {}])}
                        >
                            <Plus className="size-4" /> Add address
                        </button>
                    </Row>
                    <Row icon={<Cake />}>
                        <div className="flex gap-2">
                            <select
                                value={day ?? ''}
                                onChange={(event) => setBirthday('day', event.target.value)}
                                className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                                aria-label="Birthday day"
                            >
                                <option value="">Day</option>
                                {Array.from({ length: 31 }, (_, index) => String(index + 1).padStart(2, '0')).map((value) => (
                                    <option key={value} value={value}>
                                        {Number(value)}
                                    </option>
                                ))}
                            </select>
                            <select
                                value={month ?? ''}
                                onChange={(event) => setBirthday('month', event.target.value)}
                                className="border-input bg-background h-9 flex-1 rounded-md border px-2 text-sm"
                                aria-label="Birthday month"
                            >
                                <option value="">Month</option>
                                {MONTHS.map((name, index) => (
                                    <option key={name} value={String(index + 1).padStart(2, '0')}>
                                        {name}
                                    </option>
                                ))}
                            </select>
                            <Input
                                value={year}
                                onChange={(event) => setBirthday('year', event.target.value.replace(/\D/g, '').slice(0, 4))}
                                placeholder="Year (optional)"
                                aria-label="Birthday year"
                                className="w-36"
                            />
                        </div>
                        {error('birthday')}
                    </Row>
                    <Row icon={<Globe />}>
                        {list('websites').map((entry, index) => (
                            <div key={index} className="flex gap-2">
                                <Input
                                    type="url"
                                    value={entry.value}
                                    onChange={(event) => setEntry('websites', index, { value: event.target.value })}
                                    placeholder="https://"
                                    aria-label="Website"
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Remove website"
                                    onClick={() =>
                                        set(
                                            'websites',
                                            list('websites').filter((_, at) => at !== index),
                                        )
                                    }
                                >
                                    <X />
                                </Button>
                            </div>
                        ))}
                        {Object.entries(errors)
                            .filter(([key]) => key.startsWith('websites.'))
                            .map(([key, message]) => (
                                <p key={key} className="text-xs text-red-600">
                                    {message}
                                </p>
                            ))}
                        <button
                            type="button"
                            className="text-primary flex items-center gap-1 text-sm hover:underline"
                            onClick={() => set('websites', [...list('websites'), { value: '', label: null }])}
                        >
                            <Plus className="size-4" /> Add website
                        </button>
                    </Row>
                    <Row icon={<StickyNote />}>
                        <textarea
                            value={draft.notes ?? ''}
                            onChange={(event) => set('notes', event.target.value || null)}
                            placeholder="Notes"
                            aria-label="Notes"
                            rows={3}
                            className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
                        />
                    </Row>
                    {labels.length > 0 && (
                        <Row icon={<Tag />}>
                            <div className="flex flex-wrap gap-2">
                                {labels.map((label) => (
                                    <label key={label.id} className="flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm">
                                        <input
                                            type="checkbox"
                                            checked={draft.labels.includes(label.id)}
                                            onChange={(event) =>
                                                set(
                                                    'labels',
                                                    event.target.checked ? [...draft.labels, label.id] : draft.labels.filter((id) => id !== label.id),
                                                )
                                            }
                                        />
                                        {label.name}
                                    </label>
                                ))}
                            </div>
                        </Row>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={saving}>
                            {saving ? 'Saving…' : 'Save'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
