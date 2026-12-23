import { type Birthday, BIRTHDAY_COLOR, BirthdayCard, BIRTHDAYS_CALENDAR } from '@/components/calendar/birthday-card';
import { BookingPagesDialog } from '@/components/calendar/booking-pages';
import { AddColleagueDialog, CalendarSettingsDialog, SharingDialog } from '@/components/calendar/calendar-dialogs';
import { EventCard } from '@/components/calendar/event-card';
import { draftFor, type EventDraft, EventEditor } from '@/components/calendar/event-editor';
import { MiniMonth } from '@/components/calendar/mini-month';
import { MonthGrid } from '@/components/calendar/month-grid';
import {
    BrowseRoomsDialog,
    loadRoomBookings,
    ROOM_COLORS,
    type RoomBookings,
    roomCalendar,
    roomOccurrences,
} from '@/components/calendar/room-calendars';
import { ScheduleList } from '@/components/calendar/schedule-list';
import { ScopeDialog } from '@/components/calendar/scope-dialog';
import { type DueTask, TASK_COLOR, TaskCard, TASKS_CALENDAR } from '@/components/calendar/task-card';
import { TimeGrid } from '@/components/calendar/time-grid';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import AppLayout from '@/layouts/app-layout';
import {
    addDays,
    addMinutes,
    type CalendarInfo,
    type CalendarSettingsData,
    type DayLocation,
    type EventDetails,
    formatTime,
    loadEvents,
    type Occurrence,
    occurrenceRange,
    type Scope,
    startOfDay,
    step,
    type View,
    viewRange,
    viewTitle,
} from '@/lib/calendar';
import { requestJson } from '@/lib/drive';
import { Head, router } from '@inertiajs/react';
import { CalendarCheck, ChevronDown, ChevronLeft, ChevronRight, MoreVertical, Plus, Settings, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

interface Props {
    calendars: CalendarInfo[];
    colors: string[];
    settings: CalendarSettingsData;
}

const VIEWS: { key: View; label: string; shortcut: string }[] = [
    { key: 'day', label: 'Day', shortcut: 'd' },
    { key: 'week', label: 'Week', shortcut: 'w' },
    { key: 'month', label: 'Month', shortcut: 'm' },
    { key: 'schedule', label: 'Schedule', shortcut: 'a' },
];
const remembered = <T,>(key: string, fallback: T): T => {
    try {
        return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback;
    } catch {
        return fallback;
    }
};
const remember = (key: string, value: unknown) => {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // Private windows may refuse; the view just isn't remembered.
    }
};

/** What the server needs from an edited event. All-day dates are dates; times go as instants. */
const payload = (draft: EventDraft) => ({
    title: draft.title,
    calendar_id: draft.calendar_id,
    all_day: draft.all_day,
    start: draft.all_day
        ? `${draft.start.getFullYear()}-${String(draft.start.getMonth() + 1).padStart(2, '0')}-${String(draft.start.getDate()).padStart(2, '0')}`
        : draft.start.toISOString(),
    end: draft.all_day
        ? `${draft.end.getFullYear()}-${String(draft.end.getMonth() + 1).padStart(2, '0')}-${String(draft.end.getDate()).padStart(2, '0')}`
        : draft.end.toISOString(),
    timezone: draft.timezone,
    rrule: draft.rrule,
    location: draft.location || null,
    description: draft.description || null,
    color: draft.color,
    busy: draft.busy,
    visibility: draft.visibility,
    reminders: draft.reminders,
    kind: draft.kind,
    auto_decline: draft.auto_decline,
    decline_message: draft.decline_message || null,
    guests: draft.guests.map((guest) => ({ email: guest.email, name: guest.name, optional: !!guest.optional })),
    rooms: draft.rooms.map((room) => room.id),
    meet: draft.meet,
});
const dateOnly = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const timeOnly = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** A contact's birthday, as an all-day event. */
const birthdayOccurrence = (birthday: Birthday): Occurrence => {
    const [year, month, day] = birthday.date.split('-').map(Number);
    return {
        ...taskOccurrence({ id: birthday.contact_id, due_date: birthday.date, due_time: null } as DueTask),
        key: `birthday:${birthday.contact_id}:${birthday.date}`,
        calendar_id: BIRTHDAYS_CALENDAR,
        title: `${birthday.name}’s birthday`,
        end: dateOnly(addDays(new Date(year, month - 1, day), 1)),
        color: BIRTHDAY_COLOR,
        status: 'confirmed',
    };
};

/** A task with a due date, shown in the grid like an event: at its time, or all day. */
const taskOccurrence = (task: DueTask): Occurrence => {
    const [year, month, day] = (task.due_date ?? '').split('-').map(Number);
    const start = task.due_time ? new Date(year, month - 1, day, Number(task.due_time.slice(0, 2)), Number(task.due_time.slice(3, 5))) : null;
    return {
        id: task.id,
        key: `task:${task.id}`,
        calendar_id: TASKS_CALENDAR,
        title: `${task.completed ? '✓ ' : ''}${task.title || '(No title)'}`,
        location: null,
        start: start ? start.toISOString() : (task.due_date as string),
        end: start ? addMinutes(start, 30).toISOString() : dateOnly(addDays(new Date(year, month - 1, day), 1)),
        all_day: !start,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        color: TASK_COLOR,
        status: task.completed ? 'tentative' : 'confirmed',
        busy: false,
        recurring: false,
        series_id: null,
        original_start: null,
        guests: 0,
        hidden: false,
        role: 'owner',
        response: null,
        kind: 'event',
        auto_decline: false,
        reminders: [],
    };
};

export default function CalendarIndex({ calendars, colors, settings }: Props) {
    const [view, setView] = useState<View>(() => remembered('calendar.view', 'week'));
    // A date from a link (search results): that day, else today.
    const [date, setDate] = useState(() => {
        const [year, month, day] = (new URLSearchParams(window.location.search).get('date') ?? '').split('-').map(Number);
        return year && month && day ? new Date(year, month - 1, day) : startOfDay(new Date());
    });
    const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
    const [hidden, setHidden] = useState<string[]>(() => remembered('calendar.hidden', []));
    const [card, setCard] = useState<{ occurrence: Occurrence; anchor: DOMRect } | null>(null);
    const [editor, setEditor] = useState<{ draft: EventDraft; occurrence?: Occurrence; details?: EventDetails } | null>(null);
    const [scopePrompt, setScopePrompt] = useState<{ action: 'edit' | 'delete'; resolve: (scope: Scope | null) => void } | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [sharing, setSharing] = useState<CalendarInfo | null>(null);
    const [addingColleague, setAddingColleague] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [bookingOpen, setBookingOpen] = useState(false);
    const [importing, setImporting] = useState<CalendarInfo | null>(null);
    const [tasks, setTasks] = useState<DueTask[]>([]);
    const [taskCard, setTaskCard] = useState<{ task: DueTask; anchor: DOMRect } | null>(null);
    const [birthdays, setBirthdays] = useState<Birthday[]>([]);
    const [locations, setLocations] = useState<Record<string, DayLocation>>({});
    const [birthdayCard, setBirthdayCard] = useState<{ birthday: Birthday; anchor: DOMRect } | null>(null);
    // Room calendars you browse, kept in this browser.
    const [rooms, setRooms] = useState<{ id: string; name: string }[]>(() => remembered('calendar.rooms', []));
    const [roomBookings, setRoomBookings] = useState<RoomBookings[]>([]);
    const [browsingRooms, setBrowsingRooms] = useState(false);

    const range = useMemo(() => viewRange(view, date), [view, date]);
    const writable = calendars.find((each) => each.is_primary) ?? calendars.find((each) => each.role === 'owner' || each.role === 'writer');

    const refresh = useCallback(() => {
        loadEvents(range.start, range.end).then(
            ({ events }) => setOccurrences(events),
            (error) => setNotice((error as Error).message),
        );
        requestJson<{ tasks: DueTask[] }>('GET', route('tasks.due', { start: dateOnly(range.start), end: dateOnly(addDays(range.end, -1)) })).then(
            (result) => setTasks(result.tasks),
            () => setTasks([]),
        );
        if (view === 'day' || view === 'week')
            requestJson<{ locations: DayLocation[] }>(
                'GET',
                route('calendar.working-locations', { start: dateOnly(range.start), end: dateOnly(addDays(range.end, -1)) }),
            ).then(
                (result) => setLocations(Object.fromEntries(result.locations.map((each) => [each.date, each]))),
                () => setLocations({}),
            );
        requestJson<{ birthdays: Birthday[] }>(
            'GET',
            route('contacts.birthdays', { start: dateOnly(range.start), end: dateOnly(addDays(range.end, -1)) }),
        ).then(
            (result) => setBirthdays(result.birthdays),
            () => setBirthdays([]),
        );
        if (rooms.length)
            loadRoomBookings(
                rooms.map((room) => room.id),
                range.start,
                range.end,
            ).then(
                (result) => setRoomBookings(result.rooms),
                () => setRoomBookings([]),
            );
        else setRoomBookings([]);
    }, [range, view, rooms]);
    useEffect(refresh, [refresh]);
    useEffect(() => remember('calendar.view', view), [view]);
    useEffect(() => remember('calendar.hidden', hidden), [hidden]);
    useEffect(() => remember('calendar.rooms', rooms), [rooms]);

    const roomOrder = rooms.map((room) => room.id);
    const shown = [
        ...occurrences,
        ...tasks.map(taskOccurrence),
        ...birthdays.map(birthdayOccurrence),
        ...roomOccurrences(roomBookings, roomOrder),
    ].filter((occurrence) => !hidden.includes(occurrence.calendar_id));
    const changeTask = (task: DueTask, changes: Partial<DueTask>) => {
        setTasks((current) => current.map((each) => (each.id === task.id ? { ...each, ...changes } : each)));
        requestJson('PATCH', route('tasks.update', task.id), changes).then(refresh, (error) => (fail(error), refresh()));
    };
    const ask = (action: 'edit' | 'delete') => new Promise<Scope | null>((resolve) => setScopePrompt({ action, resolve }));
    const fail = (error: unknown) => setNotice((error as Error).message);

    const create = (start: Date, end: Date, allDay: boolean) => {
        if (!writable) return setNotice('You have no calendar you can add events to.');
        setCard(null);
        setEditor({ draft: draftFor(writable.id, start, end, allDay, settings.default_reminders) });
    };
    const createNow = () => {
        const start = addMinutes(startOfDay(date), Math.ceil((new Date().getHours() * 60 + new Date().getMinutes() + 1) / 30) * 30);
        create(start, addMinutes(start, 60), false);
    };

    const save = async (draft: EventDraft) => {
        try {
            if (!editor?.details) {
                await requestJson('POST', route('calendar.events.store'), payload(draft));
            } else {
                const recurring = editor.occurrence?.recurring;
                const scope = recurring ? await ask('edit') : 'all';
                if (!scope) return;
                await requestJson('PATCH', route('calendar.events.update', editor.details.id), {
                    ...payload(draft),
                    scope,
                    occurrence: editor.occurrence?.original_start ?? null,
                });
            }
            setEditor(null);
            refresh();
        } catch (error) {
            fail(error);
        }
    };

    const move = async (occurrence: Occurrence, start: Date, end: Date) => {
        const task = occurrence.calendar_id === TASKS_CALENDAR && tasks.find((each) => each.id === occurrence.id);
        if (task) return changeTask(task, { due_date: dateOnly(start), due_time: occurrence.all_day ? null : timeOnly(start) });
        // Birthdays stay where they are (change them in Contacts), and so do rooms' bookings.
        if (occurrence.calendar_id === BIRTHDAYS_CALENDAR || occurrence.calendar_id.startsWith('room:')) return refresh();
        try {
            const scope = occurrence.recurring ? await ask('edit') : 'all';
            if (!scope) return;
            await requestJson('PATCH', route('calendar.events.update', occurrence.id), {
                all_day: occurrence.all_day,
                start: occurrence.all_day ? dateOnly(start) : start.toISOString(),
                end: occurrence.all_day ? dateOnly(end) : end.toISOString(),
                scope,
                occurrence: occurrence.original_start,
            });
            refresh();
        } catch (error) {
            fail(error);
            refresh();
        }
    };

    const remove = async (occurrence: Occurrence) => {
        try {
            const scope = occurrence.recurring ? await ask('delete') : 'all';
            if (!scope) return;
            await requestJson('DELETE', route('calendar.events.destroy', occurrence.id), { scope, occurrence: occurrence.original_start });
            setCard(null);
            setNotice('Event deleted.');
            refresh();
        } catch (error) {
            fail(error);
        }
    };

    const edit = (occurrence: Occurrence, details: EventDetails) => {
        const { start, end } = occurrenceRange(occurrence);
        setCard(null);
        setEditor({
            occurrence,
            details,
            draft: {
                title: details.title,
                calendar_id: details.calendar_id,
                all_day: details.all_day,
                start,
                end,
                timezone: details.timezone,
                rrule: details.rrule,
                location: details.location ?? '',
                description: details.description ?? '',
                color: details.color,
                busy: details.busy,
                visibility: details.visibility,
                reminders: details.reminders ?? [],
                guests: details.attendees.filter((attendee) => !attendee.organizer),
                rooms: details.rooms ?? [],
                kind: details.kind,
                auto_decline: details.auto_decline,
                decline_message: details.decline_message ?? '',
                meet: !!details.meeting_code,
                meeting_code: details.meeting_code ?? null,
            },
        });
    };

    // Keyboard shortcuts.
    useEffect(() => {
        const keys = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            if (event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, select, [contenteditable=true], [role=dialog]'))
                return;
            const views: Record<string, View> = {
                d: 'day',
                '1': 'day',
                w: 'week',
                '2': 'week',
                m: 'month',
                '3': 'month',
                a: 'schedule',
                '4': 'schedule',
            };
            if (views[event.key]) return setView(views[event.key]);
            if (event.key === 't') return setDate(startOfDay(new Date()));
            if (event.key === 'j' || event.key === 'n') return setDate((current) => step(view, current, 1));
            if (event.key === 'k' || event.key === 'p') return setDate((current) => step(view, current, -1));
            if (event.key === 'c') {
                event.preventDefault();
                createNow();
            }
        };
        window.addEventListener('keydown', keys);
        return () => window.removeEventListener('keydown', keys);
    });

    const days = view === 'day' ? [range.start] : Array.from({ length: view === 'week' ? 7 : 42 }, (_, index) => addDays(range.start, index));
    const open = (occurrence: Occurrence, anchor: DOMRect) => {
        const task = occurrence.calendar_id === TASKS_CALENDAR && tasks.find((each) => each.id === occurrence.id);
        const birthday =
            occurrence.calendar_id === BIRTHDAYS_CALENDAR && birthdays.find((each) => occurrence.key === `birthday:${each.contact_id}:${each.date}`);
        if (task) setTaskCard({ task, anchor });
        else if (birthday) setBirthdayCard({ birthday, anchor });
        else if (occurrence.calendar_id.startsWith('room:'))
            setNotice(
                `${occurrence.location}: ${occurrence.title}, ${formatTime(new Date(occurrence.start))} – ${formatTime(new Date(occurrence.end))}`,
            );
        else setCard({ occurrence, anchor });
    };

    return (
        <AppLayout app="calendar">
            <Head title={`${viewTitle(view, date)} - Calendar`} />
            <aside className="flex h-[calc(100svh-4rem)] w-64 shrink-0 flex-col gap-4 overflow-y-auto pb-4" aria-label="Calendars">
                <Button
                    className="text-foreground dark:bg-primary/30 mx-2 h-14 w-36 justify-start gap-3 rounded-2xl bg-[hsl(206,100%,88%)] px-5 shadow-none hover:bg-[hsl(206,100%,84%)] hover:shadow-md"
                    onClick={createNow}
                >
                    <Plus className="size-5" /> Create
                </Button>
                <MiniMonth selected={date} onSelect={(day) => setDate(day)} />
                <button
                    type="button"
                    className="hover:bg-muted mx-2 flex h-9 items-center gap-3 rounded-full px-3 text-sm"
                    onClick={() => setBookingOpen(true)}
                >
                    <CalendarCheck className="size-4" /> Booking pages
                </button>
                <section className="px-2">
                    <div className="flex items-center justify-between pr-1 pl-3 text-sm font-medium">
                        My calendars
                        <button
                            type="button"
                            aria-label="Add a calendar"
                            title="Add a calendar"
                            className="rounded-full p-1 hover:bg-black/5"
                            onClick={() => {
                                const name = prompt('Name of the new calendar');
                                if (name?.trim())
                                    requestJson('POST', route('calendar.calendars.store'), {
                                        name: name.trim(),
                                        color: colors[calendars.length % colors.length],
                                    }).then(() => router.reload({ only: ['calendars'] }), fail);
                            }}
                        >
                            <Plus className="size-4" />
                        </button>
                    </div>
                    <ul className="mt-1">
                        {calendars
                            .filter((calendar) => calendar.role === 'owner')
                            .map((calendar) => (
                                <li key={calendar.id} className="group flex items-center gap-2 rounded-md py-1 pr-1 pl-3 text-sm hover:bg-black/5">
                                    <Checkbox
                                        aria-label={`Show ${calendar.name}`}
                                        checked={!hidden.includes(calendar.id)}
                                        onCheckedChange={(on) =>
                                            setHidden((current) => (on ? current.filter((id) => id !== calendar.id) : [...current, calendar.id]))
                                        }
                                        style={{ background: hidden.includes(calendar.id) ? undefined : calendar.color, borderColor: calendar.color }}
                                    />
                                    <span className="min-w-0 flex-1 truncate">{calendar.name}</span>
                                    {calendar.role === 'owner' && (
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <button
                                                    type="button"
                                                    aria-label={`Options for ${calendar.name}`}
                                                    className="rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
                                                >
                                                    <MoreVertical className="size-4" />
                                                </button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent>
                                                <div className="grid grid-cols-6 gap-1.5 p-2" role="radiogroup" aria-label="Calendar colour">
                                                    {colors.map((color) => (
                                                        <button
                                                            key={color}
                                                            type="button"
                                                            role="radio"
                                                            aria-checked={calendar.color === color}
                                                            aria-label={color}
                                                            className="size-5 rounded-full border-2"
                                                            style={{
                                                                background: color,
                                                                borderColor: calendar.color === color ? 'currentColor' : 'transparent',
                                                            }}
                                                            onClick={() =>
                                                                requestJson('PATCH', route('calendar.calendars.update', calendar.id), { color }).then(
                                                                    () => (router.reload({ only: ['calendars'] }), refresh()),
                                                                    fail,
                                                                )
                                                            }
                                                        />
                                                    ))}
                                                </div>
                                                <DropdownMenuSeparator />
                                                <DropdownMenuItem
                                                    onSelect={() => {
                                                        const name = prompt('Rename calendar', calendar.name);
                                                        if (name?.trim())
                                                            requestJson('PATCH', route('calendar.calendars.update', calendar.id), {
                                                                name: name.trim(),
                                                            }).then(() => router.reload({ only: ['calendars'] }), fail);
                                                    }}
                                                >
                                                    Rename
                                                </DropdownMenuItem>
                                                <DropdownMenuItem onSelect={() => setSharing(calendar)}>Settings and sharing</DropdownMenuItem>
                                                <DropdownMenuItem asChild>
                                                    <a href={route('calendar.calendars.export', calendar.id)}>Export (.ics)</a>
                                                </DropdownMenuItem>
                                                <DropdownMenuItem onSelect={() => setImporting(calendar)}>Import events (.ics)</DropdownMenuItem>
                                                {!calendar.is_primary && (
                                                    <DropdownMenuItem
                                                        className="text-red-600"
                                                        onSelect={() =>
                                                            confirm(`Delete “${calendar.name}” and all its events?`) &&
                                                            requestJson('DELETE', route('calendar.calendars.destroy', calendar.id)).then(
                                                                () => (router.reload({ only: ['calendars'] }), refresh()),
                                                                fail,
                                                            )
                                                        }
                                                    >
                                                        Delete
                                                    </DropdownMenuItem>
                                                )}
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    )}
                                </li>
                            ))}
                        <li className="flex items-center gap-2 rounded-md py-1 pr-1 pl-3 text-sm hover:bg-black/5">
                            <Checkbox
                                aria-label="Show Tasks"
                                checked={!hidden.includes(TASKS_CALENDAR)}
                                onCheckedChange={(on) =>
                                    setHidden((current) => (on ? current.filter((id) => id !== TASKS_CALENDAR) : [...current, TASKS_CALENDAR]))
                                }
                                style={{ background: hidden.includes(TASKS_CALENDAR) ? undefined : TASK_COLOR, borderColor: TASK_COLOR }}
                            />
                            <span className="min-w-0 flex-1 truncate">Tasks</span>
                        </li>
                        <li className="flex items-center gap-2 rounded-md py-1 pr-1 pl-3 text-sm hover:bg-black/5">
                            <Checkbox
                                aria-label="Show Birthdays"
                                checked={!hidden.includes(BIRTHDAYS_CALENDAR)}
                                onCheckedChange={(on) =>
                                    setHidden((current) =>
                                        on ? current.filter((id) => id !== BIRTHDAYS_CALENDAR) : [...current, BIRTHDAYS_CALENDAR],
                                    )
                                }
                                style={{ background: hidden.includes(BIRTHDAYS_CALENDAR) ? undefined : BIRTHDAY_COLOR, borderColor: BIRTHDAY_COLOR }}
                            />
                            <span className="min-w-0 flex-1 truncate">Birthdays</span>
                        </li>
                    </ul>
                </section>
                <section className="px-2">
                    <div className="flex items-center justify-between pr-1 pl-3 text-sm font-medium">
                        Other calendars
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button
                                    type="button"
                                    aria-label="Add other calendars"
                                    title="Add other calendars"
                                    className="rounded-full p-1 hover:bg-black/5"
                                >
                                    <Plus className="size-4" />
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => setAddingColleague(true)}>A colleague’s calendar</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setBrowsingRooms(true)}>Browse rooms</DropdownMenuItem>
                                <DropdownMenuItem
                                    onSelect={() => {
                                        const url = prompt('Address of the calendar (https:// or webcal://)');
                                        if (url?.trim())
                                            requestJson('POST', route('calendar.subscriptions.url'), { url: url.trim() }).then(
                                                () => (
                                                    router.reload({ only: ['calendars'] }),
                                                    refresh(),
                                                    setNotice('Calendar added. It updates every hour.')
                                                ),
                                                fail,
                                            );
                                    }}
                                >
                                    From URL
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                    <ul className="mt-1">
                        {calendars
                            .filter((calendar) => calendar.role !== 'owner')
                            .map((calendar) => (
                                <li key={calendar.id} className="group flex items-center gap-2 rounded-md py-1 pr-1 pl-3 text-sm hover:bg-black/5">
                                    <Checkbox
                                        aria-label={`Show ${calendar.name}`}
                                        checked={!hidden.includes(calendar.id)}
                                        onCheckedChange={(on) =>
                                            setHidden((current) => (on ? current.filter((id) => id !== calendar.id) : [...current, calendar.id]))
                                        }
                                        style={{ background: hidden.includes(calendar.id) ? undefined : calendar.color, borderColor: calendar.color }}
                                    />
                                    <span
                                        className="min-w-0 flex-1 truncate"
                                        title={
                                            calendar.role === 'free_busy'
                                                ? 'Free/busy only'
                                                : calendar.role === 'writer'
                                                  ? 'You can make changes'
                                                  : 'All details'
                                        }
                                    >
                                        {calendar.name}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label={`Remove ${calendar.name} from your list`}
                                        title="Remove from your list"
                                        className="rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
                                        onClick={() =>
                                            requestJson(
                                                'DELETE',
                                                route(calendar.source ? 'calendar.calendars.destroy' : 'calendar.subscriptions.destroy', calendar.id),
                                            ).then(() => (router.reload({ only: ['calendars'] }), refresh()), fail)
                                        }
                                    >
                                        <X className="size-4" />
                                    </button>
                                </li>
                            ))}
                        {rooms.map((room, index) => {
                            const color = ROOM_COLORS[index % ROOM_COLORS.length];
                            const id = roomCalendar(room.id);
                            return (
                                <li key={id} className="group flex items-center gap-2 rounded-md py-1 pr-1 pl-3 text-sm hover:bg-black/5">
                                    <Checkbox
                                        aria-label={`Show ${room.name}`}
                                        checked={!hidden.includes(id)}
                                        onCheckedChange={(on) =>
                                            setHidden((current) => (on ? current.filter((each) => each !== id) : [...current, id]))
                                        }
                                        style={{ background: hidden.includes(id) ? undefined : color, borderColor: color }}
                                    />
                                    <span className="min-w-0 flex-1 truncate" title="Room">
                                        {room.name}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label={`Remove ${room.name} from your list`}
                                        title="Remove from your list"
                                        className="rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
                                        onClick={() => setRooms((current) => current.filter((each) => each.id !== room.id))}
                                    >
                                        <X className="size-4" />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            </aside>

            <main className="bg-background mr-4 mb-4 flex h-[calc(100svh-5rem)] min-w-0 flex-1 flex-col overflow-hidden rounded-2xl">
                <div className="flex items-center gap-2 border-b px-4 py-2">
                    <Button variant="outline" className="rounded-full" onClick={() => setDate(startOfDay(new Date()))} title="Today (t)">
                        Today
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-full"
                        aria-label="Previous"
                        title="Previous (k)"
                        onClick={() => setDate(step(view, date, -1))}
                    >
                        <ChevronLeft />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-full"
                        aria-label="Next"
                        title="Next (j)"
                        onClick={() => setDate(step(view, date, 1))}
                    >
                        <ChevronRight />
                    </Button>
                    <h1 className="ml-2 text-xl">{viewTitle(view, date)}</h1>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="ml-auto rounded-full"
                        aria-label="Calendar settings"
                        title="Calendar settings"
                        onClick={() => setSettingsOpen(true)}
                    >
                        <Settings />
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" className="rounded-full">
                                {VIEWS.find((each) => each.key === view)?.label} <ChevronDown />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {VIEWS.map((each) => (
                                <DropdownMenuItem key={each.key} onSelect={() => setView(each.key)}>
                                    <span className="flex-1">{each.label}</span>
                                    <span className="text-muted-foreground text-xs uppercase">{each.shortcut}</span>
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
                {notice && (
                    <div className="flex items-center gap-3 border-b bg-amber-50 px-4 py-1.5 text-sm dark:bg-amber-950" role="status">
                        {notice}
                        <button className="ml-auto underline" onClick={() => setNotice(null)}>
                            Dismiss
                        </button>
                    </div>
                )}
                {view === 'month' ? (
                    <MonthGrid
                        month={date}
                        days={days}
                        occurrences={shown}
                        onCreate={create}
                        onOpen={open}
                        onMove={(o, s, e) => void move(o, s, e)}
                        onDay={(day) => (setDate(day), setView('day'))}
                    />
                ) : view === 'schedule' ? (
                    <ScheduleList from={range.start} days={30} occurrences={shown} onOpen={open} />
                ) : (
                    <TimeGrid
                        days={days}
                        occurrences={shown}
                        workingHours={settings.working_hours}
                        locations={locations}
                        onLocation={(date, type, label) =>
                            requestJson<{ locations: DayLocation[] }>('PUT', route('calendar.working-locations.set', date), { type, label }).then(
                                (result) =>
                                    setLocations((current) => {
                                        const next = { ...current };
                                        delete next[date];
                                        result.locations.forEach((each) => (next[each.date] = each));
                                        return next;
                                    }),
                                fail,
                            )
                        }
                        onCreate={create}
                        onOpen={open}
                        onMove={(o, s, e) => void move(o, s, e)}
                    />
                )}
            </main>

            {card && (
                <EventCard
                    occurrence={card.occurrence}
                    anchor={card.anchor}
                    calendars={calendars}
                    onEdit={(details) => edit(card.occurrence, details)}
                    onAnswered={refresh}
                    onDelete={() => void remove(card.occurrence)}
                    onClose={() => setCard(null)}
                />
            )}
            {birthdayCard && <BirthdayCard birthday={birthdayCard.birthday} anchor={birthdayCard.anchor} onClose={() => setBirthdayCard(null)} />}
            {taskCard && (
                <TaskCard
                    task={tasks.find((each) => each.id === taskCard.task.id) ?? taskCard.task}
                    anchor={taskCard.anchor}
                    onComplete={(completed) => changeTask(taskCard.task, { completed })}
                    onDelete={() => {
                        setTaskCard(null);
                        setTasks((current) => current.filter((each) => each.id !== taskCard.task.id));
                        requestJson('DELETE', route('tasks.destroy', taskCard.task.id)).then(() => setNotice('Task deleted.'), fail);
                    }}
                    onClose={() => setTaskCard(null)}
                />
            )}
            {editor && (
                <EventEditor
                    key={editor.details?.id ?? 'new'}
                    draft={editor.draft}
                    calendars={calendars}
                    colors={colors}
                    isNew={!editor.details}
                    eventId={editor.details?.series_id ?? editor.details?.id}
                    onSave={(draft) => void save(draft)}
                    onClose={() => setEditor(null)}
                />
            )}
            {sharing && (
                <SharingDialog calendar={sharing} onDone={() => (setSharing(null), setNotice('Sharing saved.'))} onClose={() => setSharing(null)} />
            )}
            {importing && (
                <input
                    type="file"
                    accept=".ics,text/calendar"
                    hidden
                    ref={(input) => input?.click()}
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        const calendar = importing;
                        setImporting(null);
                        if (!file) return;
                        const body = new FormData();
                        body.append('file', file);
                        const token = decodeURIComponent(document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '');
                        fetch(route('calendar.calendars.import', calendar.id), {
                            method: 'POST',
                            body,
                            headers: { 'X-XSRF-TOKEN': token, Accept: 'application/json' },
                        })
                            .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
                            .then(({ ok, data }) =>
                                ok
                                    ? (setNotice(`${data.imported} events imported into ${calendar.name}.`), refresh())
                                    : setNotice(data.message ?? 'Import failed.'),
                            );
                    }}
                />
            )}
            {bookingOpen && <BookingPagesDialog calendars={calendars} onClose={() => (setBookingOpen(false), refresh())} />}
            {settingsOpen && (
                <CalendarSettingsDialog
                    settings={settings}
                    onSaved={() => (setSettingsOpen(false), router.reload({ only: ['settings'] }), setNotice('Settings saved.'))}
                    onClose={() => setSettingsOpen(false)}
                />
            )}
            <BrowseRoomsDialog
                open={browsingRooms}
                shown={roomOrder}
                start={range.start}
                end={range.end}
                onChange={(ids, names) => setRooms(ids.map((id) => ({ id, name: names[id] ?? rooms.find((room) => room.id === id)?.name ?? '' })))}
                onClose={() => setBrowsingRooms(false)}
            />
            {addingColleague && (
                <AddColleagueDialog
                    onDone={() => (setAddingColleague(false), router.reload({ only: ['calendars'] }), refresh())}
                    onClose={() => setAddingColleague(false)}
                />
            )}
            {scopePrompt && (
                <ScopeDialog
                    action={scopePrompt.action}
                    onChoose={(scope) => (scopePrompt.resolve(scope), setScopePrompt(null))}
                    onCancel={() => (scopePrompt.resolve(null), setScopePrompt(null), refresh())}
                />
            )}
        </AppLayout>
    );
}
