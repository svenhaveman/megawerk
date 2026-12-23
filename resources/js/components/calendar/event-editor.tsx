import { FindATime, GuestPicker } from '@/components/calendar/guest-picker';
import { RoomPicker } from '@/components/calendar/room-picker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    addDays,
    type BookedRoom,
    type CalendarInfo,
    describeRule,
    type EventKind,
    fromLocal,
    type Guest,
    isoDate,
    isoTime,
    localZone,
    repeatPresets,
} from '@/lib/calendar';
import { Bell, CalendarDays, Clock, MapPin, Plus, Repeat, Text, Video, X } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

export interface EventDraft {
    title: string;
    calendar_id: string;
    all_day: boolean;
    start: Date;
    end: Date;
    timezone: string;
    rrule: string | null;
    location: string;
    description: string;
    color: string | null;
    busy: boolean;
    visibility: string;
    reminders: { minutes: number; method: 'popup' | 'email' }[];
    guests: Guest[];
    rooms: BookedRoom[];
    kind: EventKind;
    auto_decline: boolean;
    decline_message: string;
    /** MegaWerk Meet video conferencing: on, and the meeting's code once it has one. */
    meet: boolean;
    meeting_code: string | null;
}

const REMINDERS = [0, 5, 10, 15, 30, 60, 120, 1440, 10080];
const reminderLabel = (minutes: number) =>
    minutes === 0
        ? 'At the start'
        : minutes < 60
          ? `${minutes} minutes before`
          : minutes < 1440
            ? `${minutes / 60} hours before`
            : minutes < 10080
              ? `${minutes / 1440} day before`
              : '1 week before';
const DAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** The full event editor: when, how it repeats, where, what, which calendar, and reminders. */
export function EventEditor({
    draft: initial,
    calendars,
    colors,
    isNew,
    eventId,
    onSave,
    onClose,
}: {
    draft: EventDraft;
    calendars: CalendarInfo[];
    colors: string[];
    isNew: boolean;
    /** The event being edited, so its own room bookings don't count as taken. */
    eventId?: string;
    onSave: (draft: EventDraft) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState(initial);
    const [custom, setCustom] = useState(false);
    const set = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
    const presets = useMemo(() => repeatPresets(draft.start), [draft.start]);
    const zones = useMemo(() => {
        try {
            return (Intl as unknown as { supportedValuesOf: (key: string) => string[] }).supportedValuesOf('timeZone');
        } catch {
            return [draft.timezone];
        }
    }, [draft.timezone]);
    const editable = calendars.filter((each) => each.role === 'owner' || each.role === 'writer');
    // An all-day event's end date is shown inclusive, as people say it ("until Friday").
    const lastDay = draft.all_day ? addDays(draft.end, -1) : draft.end;

    const setStart = (date: string, time: string) => {
        const start = draft.all_day ? fromLocal(date, '00:00') : fromLocal(date, time);
        if (Number.isNaN(start.getTime())) return;
        set('start', start);
        set('end', new Date(start.getTime() + (draft.end.getTime() - draft.start.getTime())));
    };
    const setEnd = (date: string, time: string) => {
        const end = draft.all_day ? addDays(fromLocal(date, '00:00'), 1) : fromLocal(date, time);
        if (!Number.isNaN(end.getTime()))
            set('end', end > draft.start ? end : draft.all_day ? addDays(draft.start, 1) : new Date(draft.start.getTime() + 3_600_000));
    };
    const rule = Object.fromEntries(
        (draft.rrule ?? '')
            .split(';')
            .filter(Boolean)
            .map((part) => part.split('=') as [string, string]),
    );
    const setRule = (patch: Record<string, string | null>) => {
        const next = { FREQ: 'WEEKLY', ...rule, ...patch };
        set(
            'rrule',
            Object.entries(next)
                .filter(([, value]) => value !== null && value !== '')
                .map(([key, value]) => `${key}=${value}`)
                .join(';'),
        );
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        onSave(draft);
    };

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle className="sr-only">{isNew ? 'New event' : 'Edit event'}</DialogTitle>
                        <DialogDescription className="sr-only">Title, time, repeating, place, description, calendar and reminders.</DialogDescription>
                        <input
                            autoFocus
                            aria-label="Title"
                            placeholder="Add title"
                            value={draft.title}
                            onChange={(event) => set('title', event.target.value)}
                            className="border-b-primary w-full border-b-2 bg-transparent pb-1 text-2xl outline-none"
                        />
                    </DialogHeader>

                    <div className="flex gap-1" role="radiogroup" aria-label="Event type">
                        {(
                            [
                                ['event', 'Event'],
                                ['out_of_office', 'Out of office'],
                                ['focus_time', 'Focus time'],
                            ] as [EventKind, string][]
                        ).map(([kind, label]) => (
                            <button
                                key={kind}
                                type="button"
                                role="radio"
                                aria-checked={draft.kind === kind}
                                className={
                                    draft.kind === kind
                                        ? 'bg-primary/10 text-primary rounded-md px-3 py-1 text-sm font-medium'
                                        : 'rounded-md px-3 py-1 text-sm hover:bg-black/5'
                                }
                                onClick={() =>
                                    setDraft((current) => ({
                                        ...current,
                                        kind,
                                        busy: true,
                                        auto_decline: kind !== 'event',
                                        title:
                                            current.title || (kind === 'out_of_office' ? 'Out of office' : kind === 'focus_time' ? 'Focus time' : ''),
                                        decline_message:
                                            current.decline_message ||
                                            (kind === 'out_of_office'
                                                ? 'I’m out of office and will reply when I’m back.'
                                                : kind === 'focus_time'
                                                  ? 'I’m focusing; let’s find another time.'
                                                  : ''),
                                    }))
                                }
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    {draft.kind !== 'event' && (
                        <div className="space-y-2 rounded-lg border p-3 text-sm">
                            <label className="flex items-center gap-2">
                                <Checkbox checked={draft.auto_decline} onCheckedChange={(on) => set('auto_decline', on === true)} />
                                Automatically decline invitations at this time
                            </label>
                            {draft.auto_decline && (
                                <Input
                                    aria-label="Decline message"
                                    value={draft.decline_message}
                                    onChange={(event) => set('decline_message', event.target.value)}
                                />
                            )}
                        </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Clock className="text-muted-foreground size-4" />
                        <Input
                            type="date"
                            aria-label="Start date"
                            className="w-40"
                            value={isoDate(draft.start)}
                            onChange={(event) => setStart(event.target.value, isoTime(draft.start))}
                        />
                        {!draft.all_day && (
                            <Input
                                type="time"
                                aria-label="Start time"
                                step={900}
                                className="w-28"
                                value={isoTime(draft.start)}
                                onChange={(event) => setStart(isoDate(draft.start), event.target.value)}
                            />
                        )}
                        <span>to</span>
                        {!draft.all_day && (
                            <Input
                                type="time"
                                aria-label="End time"
                                step={900}
                                className="w-28"
                                value={isoTime(draft.end)}
                                onChange={(event) => setEnd(isoDate(draft.end), event.target.value)}
                            />
                        )}
                        <Input
                            type="date"
                            aria-label="End date"
                            className="w-40"
                            value={isoDate(lastDay)}
                            onChange={(event) => setEnd(event.target.value, isoTime(draft.end))}
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-4 pl-6 text-sm">
                        <label className="flex items-center gap-2">
                            <Checkbox
                                checked={draft.all_day}
                                onCheckedChange={(on) => {
                                    const allDay = on === true;
                                    setDraft((current) => {
                                        const start = allDay
                                            ? new Date(current.start.getFullYear(), current.start.getMonth(), current.start.getDate())
                                            : fromLocal(isoDate(current.start), '09:00');
                                        return {
                                            ...current,
                                            all_day: allDay,
                                            start,
                                            end: allDay ? addDays(start, 1) : new Date(start.getTime() + 3_600_000),
                                        };
                                    });
                                }}
                            />
                            All day
                        </label>
                        {!draft.all_day && (
                            <select
                                aria-label="Time zone"
                                className="border-input bg-background max-w-56 rounded-md border px-2 py-1"
                                value={draft.timezone}
                                onChange={(event) => set('timezone', event.target.value)}
                            >
                                {zones.map((zone) => (
                                    <option key={zone} value={zone}>
                                        {zone.replace(/_/g, ' ')}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Repeat className="text-muted-foreground size-4" />
                        <select
                            aria-label="Repeat"
                            className="border-input bg-background rounded-md border px-2 py-1"
                            value={custom ? 'custom' : (presets.find((preset) => preset.rule === draft.rrule)?.rule ?? (draft.rrule ? 'custom' : ''))}
                            onChange={(event) => {
                                if (event.target.value === 'custom') {
                                    setCustom(true);
                                    if (!draft.rrule) set('rrule', presets[2].rule);
                                } else {
                                    setCustom(false);
                                    set('rrule', event.target.value || null);
                                }
                            }}
                        >
                            {presets.map((preset) => (
                                <option key={preset.label} value={preset.rule ?? ''}>
                                    {preset.label}
                                </option>
                            ))}
                            <option value="custom">
                                {draft.rrule && !presets.some((preset) => preset.rule === draft.rrule) ? describeRule(draft.rrule) : 'Custom…'}
                            </option>
                        </select>
                    </div>
                    {(custom || (draft.rrule && !presets.some((preset) => preset.rule === draft.rrule))) && draft.rrule && (
                        <fieldset className="space-y-3 rounded-lg border p-3 pl-6 text-sm" aria-label="Custom repeat">
                            <div className="flex items-center gap-2">
                                Repeat every
                                <Input
                                    type="number"
                                    min={1}
                                    max={99}
                                    aria-label="Interval"
                                    className="w-16"
                                    value={rule.INTERVAL ?? '1'}
                                    onChange={(event) => setRule({ INTERVAL: event.target.value === '1' ? null : event.target.value })}
                                />
                                <select
                                    aria-label="Unit"
                                    className="border-input bg-background rounded-md border px-2 py-1"
                                    value={rule.FREQ}
                                    onChange={(event) =>
                                        setRule({ FREQ: event.target.value, BYDAY: event.target.value === 'WEEKLY' ? (rule.BYDAY ?? null) : null })
                                    }
                                >
                                    <option value="DAILY">day</option>
                                    <option value="WEEKLY">week</option>
                                    <option value="MONTHLY">month</option>
                                    <option value="YEARLY">year</option>
                                </select>
                            </div>
                            {rule.FREQ === 'WEEKLY' && (
                                <div className="flex items-center gap-1">
                                    Repeat on
                                    {DAY_CODES.map((code, index) => {
                                        const on = (rule.BYDAY ?? '').split(',').includes(code);
                                        return (
                                            <button
                                                key={code}
                                                type="button"
                                                aria-pressed={on}
                                                aria-label={new Date(2024, 0, 1 + index).toLocaleDateString(undefined, { weekday: 'long' })}
                                                className={
                                                    on
                                                        ? 'bg-primary text-primary-foreground size-7 rounded-full text-xs'
                                                        : 'bg-muted size-7 rounded-full text-xs'
                                                }
                                                onClick={() => {
                                                    const days = new Set((rule.BYDAY ?? '').split(',').filter(Boolean));
                                                    if (on) days.delete(code);
                                                    else days.add(code);
                                                    setRule({ BYDAY: DAY_CODES.filter((day) => days.has(day)).join(',') || null });
                                                }}
                                            >
                                                {new Date(2024, 0, 1 + index).toLocaleDateString(undefined, { weekday: 'narrow' })}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                            <div className="space-y-1.5">
                                Ends
                                <label className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        name="ends"
                                        checked={!rule.UNTIL && !rule.COUNT}
                                        onChange={() => setRule({ UNTIL: null, COUNT: null })}
                                    />{' '}
                                    Never
                                </label>
                                <label className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        name="ends"
                                        checked={!!rule.UNTIL}
                                        onChange={() => setRule({ COUNT: null, UNTIL: isoDate(addDays(draft.start, 90)).replace(/-/g, '') })}
                                    />{' '}
                                    On
                                    <Input
                                        type="date"
                                        aria-label="Ends on"
                                        className="w-40"
                                        disabled={!rule.UNTIL}
                                        value={rule.UNTIL ? `${rule.UNTIL.slice(0, 4)}-${rule.UNTIL.slice(4, 6)}-${rule.UNTIL.slice(6, 8)}` : ''}
                                        onChange={(event) =>
                                            setRule({ UNTIL: event.target.value.replace(/-/g, '') + (draft.all_day ? '' : 'T235959Z') })
                                        }
                                    />
                                </label>
                                <label className="flex items-center gap-2">
                                    <input type="radio" name="ends" checked={!!rule.COUNT} onChange={() => setRule({ UNTIL: null, COUNT: '13' })} />{' '}
                                    After
                                    <Input
                                        type="number"
                                        min={1}
                                        max={999}
                                        aria-label="Occurrences"
                                        className="w-20"
                                        disabled={!rule.COUNT}
                                        value={rule.COUNT ?? ''}
                                        onChange={(event) => setRule({ COUNT: event.target.value })}
                                    />
                                    occurrences
                                </label>
                            </div>
                        </fieldset>
                    )}

                    <GuestPicker guests={draft.guests} onChange={(guests) => set('guests', guests)} />
                    {!draft.all_day && draft.kind === 'event' && (
                        <RoomPicker
                            rooms={draft.rooms}
                            start={draft.start}
                            end={draft.end}
                            eventId={eventId}
                            onChange={(rooms) =>
                                setDraft((current) => ({
                                    ...current,
                                    rooms,
                                    // The room is the location when there's none yet.
                                    location: current.location || (rooms[0] && !current.rooms.length ? rooms[0].name : current.location),
                                }))
                            }
                        />
                    )}
                    {!draft.all_day && draft.guests.length > 0 && (
                        <FindATime
                            day={draft.start}
                            start={draft.start}
                            end={draft.end}
                            emails={draft.guests.map((guest) => guest.email)}
                            onPick={(start) =>
                                setDraft((current) => ({
                                    ...current,
                                    start,
                                    end: new Date(start.getTime() + (current.end.getTime() - current.start.getTime())),
                                }))
                            }
                        />
                    )}
                    {draft.kind === 'event' && (
                        <div className="flex items-center gap-2">
                            <Video className="text-muted-foreground size-4" />
                            {draft.meet ? (
                                <span className="flex flex-1 items-center gap-2 text-sm">
                                    {draft.meeting_code ? (
                                        <a
                                            href={route('meet.show', draft.meeting_code)}
                                            target="_blank"
                                            rel="noopener"
                                            className="text-primary font-medium hover:underline"
                                        >
                                            Join with MegaWerk Meet
                                        </a>
                                    ) : (
                                        <span className="font-medium">MegaWerk Meet video conferencing</span>
                                    )}
                                    {draft.meeting_code && <span className="text-muted-foreground">{draft.meeting_code}</span>}
                                    <button
                                        type="button"
                                        aria-label="Remove video conferencing"
                                        title="Remove video conferencing"
                                        className="ml-auto rounded p-1 hover:bg-black/5"
                                        onClick={() => setDraft((current) => ({ ...current, meet: false }))}
                                    >
                                        <X className="size-4" />
                                    </button>
                                </span>
                            ) : (
                                <Button type="button" variant="outline" size="sm" onClick={() => setDraft((current) => ({ ...current, meet: true }))}>
                                    Add MegaWerk Meet video conferencing
                                </Button>
                            )}
                        </div>
                    )}
                    <div className="flex items-center gap-2">
                        <MapPin className="text-muted-foreground size-4" />
                        <Input
                            aria-label="Location"
                            placeholder="Add location"
                            value={draft.location}
                            onChange={(event) => set('location', event.target.value)}
                        />
                    </div>
                    <div className="flex items-start gap-2">
                        <Text className="text-muted-foreground mt-2 size-4" />
                        <textarea
                            aria-label="Description"
                            placeholder="Add description"
                            rows={4}
                            value={draft.description}
                            onChange={(event) => set('description', event.target.value)}
                            className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
                        />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <CalendarDays className="text-muted-foreground size-4" />
                        <select
                            aria-label="Calendar"
                            className="border-input bg-background rounded-md border px-2 py-1"
                            value={draft.calendar_id}
                            onChange={(event) => set('calendar_id', event.target.value)}
                        >
                            {editable.map((calendar) => (
                                <option key={calendar.id} value={calendar.id}>
                                    {calendar.name}
                                </option>
                            ))}
                        </select>
                        <span className="ml-2 flex items-center gap-1" role="radiogroup" aria-label="Event colour">
                            <button
                                type="button"
                                role="radio"
                                aria-checked={!draft.color}
                                title="Calendar colour"
                                className="size-5 rounded-full border-2"
                                style={{
                                    background: editable.find((each) => each.id === draft.calendar_id)?.color,
                                    borderColor: draft.color ? 'transparent' : 'currentColor',
                                }}
                                onClick={() => set('color', null)}
                            />
                            {colors.map((color) => (
                                <button
                                    key={color}
                                    type="button"
                                    role="radio"
                                    aria-checked={draft.color === color}
                                    aria-label={color}
                                    className="size-5 rounded-full border-2"
                                    style={{ background: color, borderColor: draft.color === color ? 'currentColor' : 'transparent' }}
                                    onClick={() => set('color', color)}
                                />
                            ))}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-6 text-sm">
                        <select
                            aria-label="Show as"
                            className="border-input bg-background rounded-md border px-2 py-1"
                            value={draft.busy ? 'busy' : 'free'}
                            onChange={(event) => set('busy', event.target.value === 'busy')}
                        >
                            <option value="busy">Busy</option>
                            <option value="free">Free</option>
                        </select>
                        <select
                            aria-label="Visibility"
                            className="border-input bg-background rounded-md border px-2 py-1"
                            value={draft.visibility}
                            onChange={(event) => set('visibility', event.target.value)}
                        >
                            <option value="default">Default visibility</option>
                            <option value="public">Public</option>
                            <option value="private">Private</option>
                        </select>
                    </div>

                    <div className="space-y-1.5 text-sm">
                        {draft.reminders.map((reminder, index) => (
                            <div key={index} className="flex items-center gap-2">
                                <Bell className="text-muted-foreground size-4" />
                                <select
                                    aria-label="Reminder"
                                    className="border-input bg-background rounded-md border px-2 py-1"
                                    value={reminder.minutes}
                                    onChange={(event) =>
                                        set(
                                            'reminders',
                                            draft.reminders.map((each, i) => (i === index ? { ...each, minutes: Number(event.target.value) } : each)),
                                        )
                                    }
                                >
                                    {REMINDERS.map((minutes) => (
                                        <option key={minutes} value={minutes}>
                                            {reminderLabel(minutes)}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    aria-label="Remove reminder"
                                    className="rounded p-1 hover:bg-black/5"
                                    onClick={() =>
                                        set(
                                            'reminders',
                                            draft.reminders.filter((_, i) => i !== index),
                                        )
                                    }
                                >
                                    <X className="size-4" />
                                </button>
                            </div>
                        ))}
                        {draft.reminders.length < 5 && (
                            <button
                                type="button"
                                className="text-primary flex items-center gap-1 pl-6 text-sm"
                                onClick={() => set('reminders', [...draft.reminders, { minutes: 10, method: 'popup' }])}
                            >
                                <Plus className="size-4" /> Add notification
                            </button>
                        )}
                    </div>

                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button>Save</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

export const draftFor = (calendarId: string, start: Date, end: Date, allDay: boolean, reminders?: EventDraft['reminders']): EventDraft => ({
    title: '',
    calendar_id: calendarId,
    all_day: allDay,
    start,
    end,
    timezone: localZone(),
    rrule: null,
    location: '',
    description: '',
    color: null,
    busy: !allDay,
    visibility: 'default',
    reminders: allDay ? [] : (reminders ?? [{ minutes: 10, method: 'popup' }]),
    guests: [],
    rooms: [],
    kind: 'event',
    auto_decline: false,
    decline_message: '',
    meet: false,
    meeting_code: null,
});
