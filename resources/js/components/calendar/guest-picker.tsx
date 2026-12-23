import { LOCATION_ICONS, locationName } from '@/components/calendar/working-location';
import { findPeople, freeBusy, type Guest, type Person } from '@/lib/calendar';
import { cn } from '@/lib/utils';
import { Users, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useState } from 'react';

const FIRST_HOUR = 7;
const LAST_HOUR = 21;
const valid = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** Guests: colleagues suggested as you type, anyone else by address, and whether each is optional. */
export function GuestPicker({ guests, onChange }: { guests: Guest[]; onChange: (guests: Guest[]) => void }) {
    const [text, setText] = useState('');
    const [suggestions, setSuggestions] = useState<Person[]>([]);

    useEffect(() => {
        if (!text.trim()) return setSuggestions([]);
        const timer = window.setTimeout(
            () =>
                findPeople(text.trim(), true).then(
                    ({ people }) => setSuggestions(people.filter((person) => !guests.some((guest) => guest.email === person.email))),
                    () => setSuggestions([]),
                ),
            150,
        );
        return () => window.clearTimeout(timer);
    }, [text, guests]);

    const add = (guest: Guest) => {
        onChange([...guests, guest]);
        setText('');
        setSuggestions([]);
    };
    const keys = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'Enter' && event.key !== ',') return;
        event.preventDefault();
        if (suggestions[0]) add({ email: suggestions[0].email, name: suggestions[0].name });
        else if (valid(text.trim())) add({ email: text.trim().toLowerCase(), name: null });
    };

    return (
        <div className="space-y-2">
            <div className="relative flex items-center gap-2">
                <Users className="text-muted-foreground size-4 shrink-0" />
                <input
                    aria-label="Add guests"
                    placeholder="Add guests"
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={keys}
                    onBlur={() => valid(text.trim()) && add({ email: text.trim().toLowerCase(), name: null })}
                    className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
                />
                {suggestions.length > 0 && (
                    <ul
                        role="listbox"
                        className="bg-popover absolute top-full left-6 z-50 mt-1 w-80 overflow-hidden rounded-lg border py-1 shadow-lg"
                    >
                        {suggestions.map((person) => (
                            <li key={person.email} role="option" aria-selected={false}>
                                <button
                                    type="button"
                                    className="hover:bg-muted flex w-full flex-col px-3 py-1.5 text-left text-sm"
                                    onMouseDown={(event) => (event.preventDefault(), add({ email: person.email, name: person.name }))}
                                >
                                    <span className="font-medium">{person.name}</span>
                                    <span className="text-muted-foreground text-xs">{person.email}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            {guests.length > 0 && (
                <ul className="space-y-1 pl-6">
                    {guests.map((guest) => (
                        <li key={guest.email} className="group flex items-center gap-2 text-sm">
                            <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-full text-xs">
                                {(guest.name || guest.email)[0].toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1 truncate">
                                {guest.name || guest.email}
                                {guest.name && <span className="text-muted-foreground"> · {guest.email}</span>}
                                {guest.optional && <span className="text-muted-foreground"> · optional</span>}
                            </span>
                            <button
                                type="button"
                                className="text-muted-foreground text-xs opacity-0 group-hover:opacity-100 hover:underline focus:opacity-100"
                                onClick={() =>
                                    onChange(guests.map((each) => (each.email === guest.email ? { ...each, optional: !each.optional } : each)))
                                }
                            >
                                {guest.optional ? 'Mark required' : 'Mark optional'}
                            </button>
                            <button
                                type="button"
                                aria-label={`Remove ${guest.name || guest.email}`}
                                className="rounded p-0.5 hover:bg-black/5"
                                onClick={() => onChange(guests.filter((each) => each.email !== guest.email))}
                            >
                                <X className="size-4" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/** "Find a time": everyone's busy time that day, and a click to move the event to a free slot. */
export function FindATime({
    day,
    start,
    end,
    emails,
    onPick,
}: {
    day: Date;
    start: Date;
    end: Date;
    emails: string[];
    onPick: (start: Date) => void;
}) {
    const [busy, setBusy] = useState<Record<string, { start: string; end: string }[] | null>>({});
    const [locations, setLocations] = useState<Record<string, { type: string; label: string | null } | null>>({});
    const key = emails.join(',');

    useEffect(() => {
        if (!emails.length) return;
        freeBusy(emails, day).then(
            ({ busy, locations }) => {
                setBusy(busy);
                setLocations(locations ?? {});
            },
            () => {
                setBusy({});
                setLocations({});
            },
        );
    }, [key, day.toDateString()]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!emails.length) return null;
    const hours = LAST_HOUR - FIRST_HOUR;
    const offset = (date: Date) => ((date.getHours() + date.getMinutes() / 60 - FIRST_HOUR) / hours) * 100;
    const length = (from: Date, to: Date) => ((to.getTime() - from.getTime()) / 3_600_000 / hours) * 100;

    return (
        <section className="space-y-1 rounded-lg border p-3 text-xs" aria-label="Find a time">
            <div className="flex">
                <span className="w-40 shrink-0 font-medium">Find a time</span>
                <div className="text-muted-foreground relative h-4 flex-1">
                    {Array.from({ length: hours / 2 + 1 }, (_, index) => (
                        <span key={index} className="absolute -translate-x-1/2" style={{ left: `${((index * 2) / hours) * 100}%` }}>
                            {FIRST_HOUR + index * 2}
                        </span>
                    ))}
                </div>
            </div>
            {emails.map((email) => (
                <div key={email} className="flex items-center">
                    <span className="w-40 shrink-0 pr-2">
                        <span className="block truncate" title={email}>
                            {email}
                        </span>
                        {locations[email] && <WhereTheyWork location={locations[email]} />}
                    </span>
                    <div
                        className="bg-muted/50 relative h-5 flex-1 cursor-pointer overflow-hidden rounded"
                        onClick={(event) => {
                            const rect = event.currentTarget.getBoundingClientRect();
                            const hour = FIRST_HOUR + Math.floor(((event.clientX - rect.left) / rect.width) * hours * 2) / 2;
                            onPick(new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(hour), (hour % 1) * 60));
                        }}
                    >
                        {busy[email] === null && <span className="text-muted-foreground absolute inset-0 px-2 leading-5">Calendar not shared</span>}
                        {(busy[email] ?? []).map((block, index) => {
                            const from = new Date(block.start);
                            const to = new Date(block.end);
                            return (
                                <span
                                    key={index}
                                    className="absolute inset-y-0 rounded bg-neutral-400/70"
                                    style={{
                                        left: `${Math.max(0, offset(from))}%`,
                                        width: `${Math.max(0, Math.min(100 - Math.max(0, offset(from)), length(from, to)))}%`,
                                    }}
                                />
                            );
                        })}
                        <span
                            className={cn('border-primary bg-primary/20 absolute inset-y-0 rounded border-2')}
                            style={{
                                left: `${Math.min(100, Math.max(0, offset(start)))}%`,
                                width: `${Math.max(0, Math.min(100 - Math.max(0, offset(start)), length(start, end)))}%`,
                            }}
                        />
                    </div>
                </div>
            ))}
        </section>
    );
}

/** Under a guest's address: where they work that day. */
function WhereTheyWork({ location }: { location: { type: string; label: string | null } }) {
    const Icon = LOCATION_ICONS[location.type as keyof typeof LOCATION_ICONS];

    return (
        <span className="text-muted-foreground flex items-center gap-1 truncate text-[11px]">
            {Icon && <Icon className="size-3 shrink-0" aria-hidden />}
            <span className="truncate">{locationName(location)}</span>
        </span>
    );
}
