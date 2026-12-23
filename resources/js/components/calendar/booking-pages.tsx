import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { type CalendarInfo, localZone } from '@/lib/calendar';
import { requestJson } from '@/lib/drive';
import { Check, Copy, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

type Hours = Record<string, [string, string][]>;

interface BookingPage {
    id: string;
    calendar_id: string;
    title: string;
    description: string | null;
    duration: number;
    buffer_before: number;
    buffer_after: number;
    availability: Hours;
    timezone: string;
    min_notice: number;
    max_days: number;
    max_per_day: number | null;
    location: string | null;
    active: boolean;
    url: string;
    upcoming: number;
}

type Draft = Omit<BookingPage, 'id' | 'url' | 'upcoming'>;

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DURATIONS = [15, 20, 30, 45, 60, 90, 120, 180, 240];

const workingHours = (): Hours => Object.fromEntries(['1', '2', '3', '4', '5'].map((day) => [day, [['09:00', '17:00'] as [string, string]]]));

/** Appointment schedules: booking pages people outside use to pick a free time in your calendar. */
export function BookingPagesDialog({ calendars, onClose }: { calendars: CalendarInfo[]; onClose: () => void }) {
    const own = calendars.filter((calendar) => calendar.role === 'owner' && !calendar.source);
    const [pages, setPages] = useState<BookingPage[] | null>(null);
    const [editing, setEditing] = useState<BookingPage | 'new' | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState<string | null>(null);

    const load = useCallback(
        () =>
            requestJson<{ pages: BookingPage[] }>('GET', route('calendar.booking-pages.index')).then(
                ({ pages }) => setPages(pages),
                (e) => setError((e as Error).message),
            ),
        [],
    );
    useEffect(() => void load(), [load]);

    const start = (page: BookingPage | 'new') => {
        setEditing(page);
        setError(null);
        setDraft(
            page === 'new'
                ? {
                      calendar_id: own.find((calendar) => calendar.is_primary)?.id ?? own[0]?.id ?? '',
                      title: 'Appointment',
                      description: null,
                      duration: 30,
                      buffer_before: 0,
                      buffer_after: 0,
                      availability: workingHours(),
                      timezone: localZone(),
                      min_notice: 240,
                      max_days: 60,
                      max_per_day: null,
                      location: null,
                      active: true,
                  }
                : { ...page },
        );
    };

    const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => (current ? { ...current, [key]: value } : current));
    const setHours = (day: string, hours: [string, string][]) => draft && set('availability', { ...draft.availability, [day]: hours });

    const save = async () => {
        if (!draft) return;
        setError(null);
        try {
            await requestJson(
                editing === 'new' ? 'POST' : 'PATCH',
                editing === 'new' ? route('calendar.booking-pages.store') : route('calendar.booking-pages.update', (editing as BookingPage).id),
                {
                    ...draft,
                    availability: Object.fromEntries(Object.entries(draft.availability).filter(([, hours]) => hours.length)),
                },
            );
            setEditing(null);
            void load();
        } catch (e) {
            setError((e as Error).message);
        }
    };

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{editing ? (editing === 'new' ? 'New booking page' : 'Edit booking page') : 'Booking pages'}</DialogTitle>
                    {!editing && (
                        <DialogDescription>
                            Share a link so people can book time with you. Only times you’re free show; bookings go in your calendar and the guest
                            gets an invitation.
                        </DialogDescription>
                    )}
                </DialogHeader>
                {error && <p className="text-sm text-red-600">{error}</p>}

                {!editing && (
                    <div className="space-y-2">
                        {pages === null && <p className="text-muted-foreground text-sm">Loading…</p>}
                        {pages?.length === 0 && <p className="text-muted-foreground text-sm">No booking pages yet.</p>}
                        {pages?.map((page) => (
                            <div key={page.id} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate font-medium">
                                        {page.title} {!page.active && <span className="text-muted-foreground font-normal">· off</span>}
                                    </p>
                                    <p className="text-muted-foreground truncate text-xs">
                                        {page.duration} minutes · {page.upcoming} upcoming {page.upcoming === 1 ? 'booking' : 'bookings'}
                                    </p>
                                </div>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Copy link"
                                    title="Copy link"
                                    onClick={() => void navigator.clipboard.writeText(page.url).then(() => setCopied(page.id))}
                                >
                                    {copied === page.id ? <Check /> : <Copy />}
                                </Button>
                                <Button variant="ghost" size="icon" asChild aria-label="Open the booking page">
                                    <a href={page.url} target="_blank" rel="noopener">
                                        <ExternalLink />
                                    </a>
                                </Button>
                                <Button variant="ghost" size="icon" aria-label={`Edit ${page.title}`} onClick={() => start(page)}>
                                    <Pencil />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Delete ${page.title}`}
                                    onClick={() =>
                                        confirm(`Delete “${page.title}”? Its link stops working; bookings stay in your calendar.`) &&
                                        requestJson('DELETE', route('calendar.booking-pages.destroy', page.id)).then(load)
                                    }
                                >
                                    <Trash2 />
                                </Button>
                            </div>
                        ))}
                        <Button variant="outline" onClick={() => start('new')} disabled={own.length === 0}>
                            <Plus /> New booking page
                        </Button>
                    </div>
                )}

                {editing && draft && (
                    <form
                        className="space-y-4 text-sm"
                        onSubmit={(event) => {
                            event.preventDefault();
                            void save();
                        }}
                    >
                        <Input aria-label="Title" value={draft.title} onChange={(event) => set('title', event.target.value)} placeholder="Title" />
                        <div className="grid grid-cols-2 gap-3">
                            <label className="space-y-1">
                                <span className="text-muted-foreground text-xs">Length</span>
                                <select
                                    value={draft.duration}
                                    onChange={(event) => set('duration', Number(event.target.value))}
                                    className="border-input bg-background h-9 w-full rounded-md border px-2"
                                >
                                    {DURATIONS.map((minutes) => (
                                        <option key={minutes} value={minutes}>
                                            {minutes < 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes > 60 ? 's' : ''}`}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="space-y-1">
                                <span className="text-muted-foreground text-xs">Calendar</span>
                                <select
                                    value={draft.calendar_id}
                                    onChange={(event) => set('calendar_id', event.target.value)}
                                    className="border-input bg-background h-9 w-full rounded-md border px-2"
                                >
                                    {own.map((calendar) => (
                                        <option key={calendar.id} value={calendar.id}>
                                            {calendar.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>
                        <fieldset className="space-y-2">
                            <legend className="mb-1 font-medium">Weekly hours ({draft.timezone})</legend>
                            {DAYS.map((name, index) => {
                                const day = String(index + 1);
                                const hours = draft.availability[day] ?? [];
                                return (
                                    <div key={day} className="flex items-start gap-3">
                                        <span className="w-24 pt-2">{name}</span>
                                        <div className="flex-1 space-y-1">
                                            {hours.length === 0 && <p className="text-muted-foreground pt-2">Unavailable</p>}
                                            {hours.map(([open, close], at) => (
                                                <div key={at} className="flex items-center gap-2">
                                                    <Input
                                                        type="time"
                                                        aria-label={`${name} from`}
                                                        value={open}
                                                        onChange={(event) =>
                                                            setHours(
                                                                day,
                                                                hours.map((range, i) => (i === at ? [event.target.value, range[1]] : range)),
                                                            )
                                                        }
                                                        className="w-28"
                                                    />
                                                    –
                                                    <Input
                                                        type="time"
                                                        aria-label={`${name} until`}
                                                        value={close}
                                                        onChange={(event) =>
                                                            setHours(
                                                                day,
                                                                hours.map((range, i) => (i === at ? [range[0], event.target.value] : range)),
                                                            )
                                                        }
                                                        className="w-28"
                                                    />
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        aria-label="Remove hours"
                                                        onClick={() =>
                                                            setHours(
                                                                day,
                                                                hours.filter((_, i) => i !== at),
                                                            )
                                                        }
                                                    >
                                                        <X />
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label={`Add hours on ${name}`}
                                            onClick={() => setHours(day, [...hours, hours.length ? ['13:00', '17:00'] : ['09:00', '17:00']])}
                                        >
                                            <Plus />
                                        </Button>
                                    </div>
                                );
                            })}
                        </fieldset>
                        <div className="grid grid-cols-2 gap-3">
                            <label className="space-y-1">
                                <span className="text-muted-foreground text-xs">Book at least (hours ahead)</span>
                                <Input
                                    type="number"
                                    min={0}
                                    value={draft.min_notice / 60}
                                    onChange={(event) => set('min_notice', Math.round(Number(event.target.value) * 60))}
                                />
                            </label>
                            <label className="space-y-1">
                                <span className="text-muted-foreground text-xs">At most (days ahead)</span>
                                <Input
                                    type="number"
                                    min={1}
                                    max={365}
                                    value={draft.max_days}
                                    onChange={(event) => set('max_days', Number(event.target.value))}
                                />
                            </label>
                            <label className="space-y-1">
                                <span className="text-muted-foreground text-xs">Buffer before (minutes)</span>
                                <Input
                                    type="number"
                                    min={0}
                                    max={240}
                                    value={draft.buffer_before}
                                    onChange={(event) => set('buffer_before', Number(event.target.value))}
                                />
                            </label>
                            <label className="space-y-1">
                                <span className="text-muted-foreground text-xs">Buffer after (minutes)</span>
                                <Input
                                    type="number"
                                    min={0}
                                    max={240}
                                    value={draft.buffer_after}
                                    onChange={(event) => set('buffer_after', Number(event.target.value))}
                                />
                            </label>
                            <label className="space-y-1">
                                <span className="text-muted-foreground text-xs">Bookings per day (empty: no limit)</span>
                                <Input
                                    type="number"
                                    min={1}
                                    value={draft.max_per_day ?? ''}
                                    onChange={(event) => set('max_per_day', event.target.value ? Number(event.target.value) : null)}
                                />
                            </label>
                            <label className="space-y-1">
                                <span className="text-muted-foreground text-xs">Location</span>
                                <Input
                                    value={draft.location ?? ''}
                                    onChange={(event) => set('location', event.target.value || null)}
                                    placeholder="e.g. a video call link"
                                />
                            </label>
                        </div>
                        <textarea
                            value={draft.description ?? ''}
                            onChange={(event) => set('description', event.target.value || null)}
                            placeholder="Description for the people booking"
                            aria-label="Description"
                            rows={2}
                            className="border-input bg-background w-full rounded-md border px-3 py-2"
                        />
                        <label className="flex items-center gap-2">
                            <input type="checkbox" checked={draft.active} onChange={(event) => set('active', event.target.checked)} /> Open for
                            bookings
                        </label>
                        <DialogFooter>
                            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                                Back
                            </Button>
                            <Button disabled={!draft.title.trim() || !draft.calendar_id}>Save</Button>
                        </DialogFooter>
                    </form>
                )}
            </DialogContent>
        </Dialog>
    );
}
