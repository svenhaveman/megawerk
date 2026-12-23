import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { type CalendarInfo, findPeople, type Person, type WorkingLocation } from '@/lib/calendar';
import { requestJson } from '@/lib/drive';
import { X } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';

const ROLES = [
    { value: 'free_busy', label: 'See only free/busy (hide details)' },
    { value: 'reader', label: 'See all event details' },
    { value: 'writer', label: 'Make changes to events' },
];

function usePeople(query: string) {
    const [people, setPeople] = useState<Person[]>([]);
    useEffect(() => {
        const timer = window.setTimeout(
            () =>
                findPeople(query.trim()).then(
                    ({ people }) => setPeople(people),
                    () => setPeople([]),
                ),
            150,
        );
        return () => window.clearTimeout(timer);
    }, [query]);
    return people;
}

/** Add a colleague's calendar to your list: you see what they share with the organization, or with you. */
export function AddColleagueDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
    const [query, setQuery] = useState('');
    const [error, setError] = useState<string | null>(null);
    const people = usePeople(query);

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Add a colleague’s calendar</DialogTitle>
                    <DialogDescription>You’ll see what they share: usually when they’re free or busy.</DialogDescription>
                </DialogHeader>
                <Input
                    autoFocus
                    aria-label="Search people"
                    placeholder="Search for people"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                />
                <ul className="max-h-72 overflow-y-auto">
                    {people.map((person) => (
                        <li key={person.id}>
                            <button
                                type="button"
                                className="hover:bg-muted flex w-full flex-col rounded px-3 py-2 text-left text-sm"
                                onClick={() =>
                                    requestJson('POST', route('calendar.subscriptions.store'), { user_id: person.id }).then(onDone, (failure) =>
                                        setError((failure as Error).message),
                                    )
                                }
                            >
                                <span className="font-medium">{person.name}</span>
                                <span className="text-muted-foreground text-xs">{person.email}</span>
                            </button>
                        </li>
                    ))}
                </ul>
                {error && <p className="text-sm text-red-600">{error}</p>}
            </DialogContent>
        </Dialog>
    );
}

interface Share {
    id: number;
    name: string;
    email: string;
    role: string;
}

/** Settings and sharing: what the organization sees, and people with their own access. */
export function SharingDialog({ calendar, onDone, onClose }: { calendar: CalendarInfo; onDone: () => void; onClose: () => void }) {
    const [orgAccess, setOrgAccess] = useState<string>('free_busy');
    const [shares, setShares] = useState<Share[]>([]);
    const [query, setQuery] = useState('');
    const [error, setError] = useState<string | null>(null);
    const people = usePeople(query).filter((person) => !shares.some((share) => share.id === person.id));

    useEffect(() => {
        requestJson<{ org_access: string | null; people: Share[] }>('GET', route('calendar.calendars.sharing', calendar.id)).then(
            (result) => (setOrgAccess(result.org_access ?? ''), setShares(result.people)),
            (failure) => setError((failure as Error).message),
        );
    }, [calendar.id]);

    const save = () =>
        requestJson('PUT', route('calendar.calendars.share', calendar.id), {
            org_access: orgAccess || null,
            people: shares.map((share) => ({ id: share.id, role: share.role })),
        }).then(onDone, (failure) => setError((failure as Error).message));

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Sharing “{calendar.name}”</DialogTitle>
                    <DialogDescription>Who can see this calendar, and how much.</DialogDescription>
                </DialogHeader>
                <label className="block space-y-1 text-sm">
                    <span className="font-medium">Your organization</span>
                    <select
                        className="border-input bg-background block w-full rounded-md border px-2 py-1.5"
                        value={orgAccess}
                        onChange={(event) => setOrgAccess(event.target.value)}
                    >
                        <option value="">Not shared</option>
                        <option value="free_busy">See only free/busy (hide details)</option>
                        <option value="reader">See all event details</option>
                    </select>
                </label>
                <section className="space-y-2 text-sm">
                    <span className="font-medium">Specific people</span>
                    <ul className="space-y-1">
                        {shares.map((share) => (
                            <li key={share.id} className="flex items-center gap-2">
                                <span className="min-w-0 flex-1 truncate">
                                    {share.name} <span className="text-muted-foreground text-xs">{share.email}</span>
                                </span>
                                <select
                                    aria-label={`Access for ${share.name}`}
                                    className="border-input bg-background rounded-md border px-2 py-1"
                                    value={share.role}
                                    onChange={(event) =>
                                        setShares(shares.map((each) => (each.id === share.id ? { ...each, role: event.target.value } : each)))
                                    }
                                >
                                    {ROLES.map((role) => (
                                        <option key={role.value} value={role.value}>
                                            {role.label}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    aria-label={`Stop sharing with ${share.name}`}
                                    className="rounded p-1 hover:bg-black/5"
                                    onClick={() => setShares(shares.filter((each) => each.id !== share.id))}
                                >
                                    <X className="size-4" />
                                </button>
                            </li>
                        ))}
                    </ul>
                    <Input
                        aria-label="Add people"
                        placeholder="Add people from your organization"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                    />
                    {query.trim() && (
                        <ul className="max-h-40 overflow-y-auto rounded border">
                            {people
                                .filter((person): person is typeof person & { id: number } => person.id !== null)
                                .map((person) => (
                                    <li key={person.id}>
                                        <button
                                            type="button"
                                            className="hover:bg-muted w-full px-3 py-1.5 text-left"
                                            onClick={() => (
                                                setShares([...shares, { id: person.id, name: person.name, email: person.email, role: 'reader' }]),
                                                setQuery('')
                                            )}
                                        >
                                            {person.name} <span className="text-muted-foreground text-xs">{person.email}</span>
                                        </button>
                                    </li>
                                ))}
                        </ul>
                    )}
                </section>
                <SecretAddress calendar={calendar} />
                {error && <p className="text-sm text-red-600">{error}</p>}
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={() => void save()}>Save</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const REMINDER_CHOICES = [0, 5, 10, 15, 30, 60, 1440];

/** Calendar settings: working hours, default notifications, and browser notifications. */
export function CalendarSettingsDialog({
    settings,
    onSaved,
    onClose,
}: {
    settings: import('@/lib/calendar').CalendarSettingsData;
    onSaved: () => void;
    onClose: () => void;
}) {
    const [hours, setHours] = useState(settings.working_hours);
    const [reminders, setReminders] = useState(settings.default_reminders);
    const [places, setPlaces] = useState(settings.working_locations ?? {});
    const [permission, setPermission] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));
    const [error, setError] = useState<string | null>(null);

    const save = () =>
        requestJson('PUT', route('calendar.settings.update'), {
            working_hours: hours,
            working_locations: places,
            default_reminders: reminders,
            timezone: settings.timezone,
        }).then(onSaved, (failure) => setError((failure as Error).message));

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Calendar settings</DialogTitle>
                    <DialogDescription>Working hours show colleagues when to invite you; reminders are added to new events.</DialogDescription>
                </DialogHeader>
                <section className="space-y-2 text-sm">
                    <label className="flex items-center gap-2 font-medium">
                        <input
                            type="checkbox"
                            checked={!!hours}
                            onChange={(event) => setHours(event.target.checked ? { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' } : null)}
                        />
                        Working hours
                    </label>
                    {hours && (
                        <div className="space-y-2 pl-6">
                            <div className="flex gap-1">
                                {WEEKDAYS.map((day) => {
                                    const on = hours.days.includes(day);
                                    return (
                                        <button
                                            key={day}
                                            type="button"
                                            aria-pressed={on}
                                            aria-label={new Date(2024, 0, day).toLocaleDateString(undefined, { weekday: 'long' })}
                                            className={
                                                on
                                                    ? 'bg-primary text-primary-foreground size-8 rounded-full text-xs'
                                                    : 'bg-muted size-8 rounded-full text-xs'
                                            }
                                            onClick={() =>
                                                setHours({
                                                    ...hours,
                                                    days: on ? hours.days.filter((each) => each !== day) : [...hours.days, day].sort(),
                                                })
                                            }
                                        >
                                            {new Date(2024, 0, day).toLocaleDateString(undefined, { weekday: 'narrow' })}
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="flex items-center gap-2">
                                <Input
                                    type="time"
                                    aria-label="Start of working hours"
                                    className="w-28"
                                    value={hours.start}
                                    onChange={(event) => setHours({ ...hours, start: event.target.value })}
                                />
                                to
                                <Input
                                    type="time"
                                    aria-label="End of working hours"
                                    className="w-28"
                                    value={hours.end}
                                    onChange={(event) => setHours({ ...hours, end: event.target.value })}
                                />
                            </div>
                        </div>
                    )}
                </section>
                <section className="space-y-2 text-sm">
                    <span className="font-medium">Working location</span>
                    <p className="text-muted-foreground text-xs">Where you usually work each day. Change a single day from the day or week view.</p>
                    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5">
                        {WEEKDAYS.map((day) => {
                            const place = places[String(day)];
                            const set = (next: WorkingLocation | null) =>
                                setPlaces((current) => {
                                    const copy = { ...current };
                                    if (next) copy[String(day)] = next;
                                    else delete copy[String(day)];
                                    return copy;
                                });
                            const name = new Date(2024, 0, day).toLocaleDateString(undefined, { weekday: 'long' });
                            return (
                                <Fragment key={day}>
                                    <span className="w-24">{name}</span>
                                    <span className="flex gap-2">
                                        <select
                                            aria-label={`Working location on ${name}`}
                                            className="border-input bg-background rounded-md border px-2 py-1"
                                            value={place?.type ?? ''}
                                            onChange={(event) =>
                                                set(
                                                    event.target.value
                                                        ? { type: event.target.value as WorkingLocation['type'], label: place?.label ?? null }
                                                        : null,
                                                )
                                            }
                                        >
                                            <option value="">Not set</option>
                                            <option value="home">Home</option>
                                            <option value="office">Office</option>
                                            <option value="other">Somewhere else</option>
                                        </select>
                                        {place?.type === 'other' && (
                                            <Input
                                                aria-label={`Place on ${name}`}
                                                placeholder="Where?"
                                                maxLength={100}
                                                className="h-8"
                                                value={place.label ?? ''}
                                                onChange={(event) => set({ type: 'other', label: event.target.value })}
                                            />
                                        )}
                                    </span>
                                </Fragment>
                            );
                        })}
                    </div>
                </section>
                <section className="space-y-2 text-sm">
                    <span className="font-medium">Default notifications for new events</span>
                    {reminders.map((reminder, index) => (
                        <div key={index} className="flex items-center gap-2">
                            <select
                                aria-label="Notification method"
                                className="border-input bg-background rounded-md border px-2 py-1"
                                value={reminder.method}
                                onChange={(event) =>
                                    setReminders(
                                        reminders.map((each, i) =>
                                            i === index ? { ...each, method: event.target.value as 'popup' | 'email' } : each,
                                        ),
                                    )
                                }
                            >
                                <option value="popup">Notification</option>
                                <option value="email">Email</option>
                            </select>
                            <select
                                aria-label="Notification time"
                                className="border-input bg-background rounded-md border px-2 py-1"
                                value={reminder.minutes}
                                onChange={(event) =>
                                    setReminders(reminders.map((each, i) => (i === index ? { ...each, minutes: Number(event.target.value) } : each)))
                                }
                            >
                                {REMINDER_CHOICES.map((minutes) => (
                                    <option key={minutes} value={minutes}>
                                        {minutes === 0
                                            ? 'at the start'
                                            : minutes < 60
                                              ? `${minutes} minutes before`
                                              : minutes === 60
                                                ? '1 hour before'
                                                : '1 day before'}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                aria-label="Remove notification"
                                className="rounded p-1 hover:bg-black/5"
                                onClick={() => setReminders(reminders.filter((_, i) => i !== index))}
                            >
                                <X className="size-4" />
                            </button>
                        </div>
                    ))}
                    {reminders.length < 5 && (
                        <button
                            type="button"
                            className="text-primary text-sm"
                            onClick={() => setReminders([...reminders, { minutes: 10, method: 'popup' }])}
                        >
                            Add notification
                        </button>
                    )}
                </section>
                <section className="space-y-1 text-sm">
                    <span className="font-medium">Calendar apps on your phone or computer</span>
                    <p className="text-muted-foreground">
                        Add a CalDAV account with server <code className="bg-muted rounded px-1">{window.location.origin}/dav/</code>, your email
                        address and an app password from{' '}
                        <a className="text-primary underline-offset-4 hover:underline" href="/settings/mail-apps">
                            Settings → Mail apps
                        </a>
                        .
                    </p>
                </section>
                <section className="space-y-1 text-sm">
                    <span className="font-medium">Browser notifications</span>
                    {permission === 'granted' ? (
                        <p className="text-muted-foreground">On: reminders also show as notifications on this device.</p>
                    ) : permission === 'unsupported' ? (
                        <p className="text-muted-foreground">This browser doesn’t support notifications; reminders show inside MegaWerk.</p>
                    ) : (
                        <Button variant="outline" size="sm" onClick={() => Notification.requestPermission().then(setPermission)}>
                            Allow notifications on this device
                        </Button>
                    )}
                </section>
                {error && <p className="text-sm text-red-600">{error}</p>}
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={() => void save()}>Save</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** A calendar's secret iCal address, for apps that only read feeds: anyone with it sees the calendar. */
function SecretAddress({ calendar }: { calendar: CalendarInfo }) {
    const [url, setUrl] = useState<string | null>(null);
    const call = (method: 'GET' | 'POST' | 'DELETE') =>
        requestJson<{ url: string | null }>(method, route('calendar.calendars.feed-address', calendar.id)).then((result) => setUrl(result.url));

    return (
        <section className="space-y-1 text-sm">
            <span className="font-medium">Secret address in iCal format</span>
            <p className="text-muted-foreground text-xs">Anyone with this address sees every event. Reset it if it gets out.</p>
            {url ? (
                <div className="flex items-center gap-2">
                    <Input readOnly aria-label="Secret address" value={url} onFocus={(event) => event.target.select()} />
                    <Button variant="outline" size="sm" onClick={() => void call('POST')}>
                        Reset
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void call('DELETE')}>
                        Turn off
                    </Button>
                </div>
            ) : (
                <Button variant="outline" size="sm" onClick={() => void call('GET')}>
                    Show the secret address
                </Button>
            )}
        </section>
    );
}
