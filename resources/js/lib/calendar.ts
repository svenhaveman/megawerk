import { requestJson } from '@/lib/drive';

export interface CalendarInfo {
    id: string;
    name: string;
    description: string | null;
    timezone: string;
    is_primary: boolean;
    /** A feed you subscribed to by its address: read-only. */
    source: boolean;
    color: string;
    role: 'owner' | 'writer' | 'reader' | 'free_busy';
    owner: string | null;
}

/** One occurrence in a range, as the server lists them. */
export interface Occurrence {
    id: string;
    key: string;
    calendar_id: string;
    title: string;
    location: string | null;
    start: string;
    end: string;
    all_day: boolean;
    timezone: string;
    color: string;
    status: string;
    busy: boolean;
    recurring: boolean;
    series_id: string | null;
    original_start: string | null;
    guests: number;
    /** Only "Busy" may be shown: a free/busy calendar, or a private event. */
    hidden: boolean;
    role: CalendarInfo['role'] | 'guest';
    /** Your answer, when you're a guest. */
    response: Response | null;
    kind: EventKind;
    auto_decline: boolean;
    reminders: { minutes: number; method: 'popup' | 'email' }[];
    /** MegaWerk Meet video conferencing on the event. */
    meeting_code?: string | null;
}

export type EventKind = 'event' | 'out_of_office' | 'focus_time';

export interface WorkingLocation {
    type: 'home' | 'office' | 'other';
    label?: string | null;
}

/** Where you work on a day: the day's own choice (changed) or your usual place for that weekday. */
export interface DayLocation {
    date: string;
    type: WorkingLocation['type'] | 'none';
    label: string | null;
    changed: boolean;
}

export interface CalendarSettingsData {
    timezone: string | null;
    working_hours: { days: number[]; start: string; end: string } | null;
    /** Per weekday, 1 = Monday. */
    working_locations: Record<string, WorkingLocation>;
    default_reminders: { minutes: number; method: 'popup' | 'email' }[];
}

export type Response = 'needs_action' | 'accepted' | 'declined' | 'tentative';

/** A room (or other resource) booked for an event. */
export interface BookedRoom {
    id: string;
    name: string;
    capacity?: number | null;
    building?: string | null;
    response?: 'accepted' | 'declined';
}

export interface RoomOption {
    id: string;
    name: string;
    kind: 'room' | 'equipment' | 'other';
    capacity: number | null;
    building: string | null;
    floor: string | null;
    features: string[] | null;
    free: boolean;
}

export const findRooms = (start: Date, end: Date, event?: string) =>
    requestJson<{ rooms: RoomOption[] }>(
        'GET',
        route('calendar.rooms', { start: start.toISOString(), end: end.toISOString(), ...(event ? { event } : {}) }),
    );

export interface Guest {
    email: string;
    name: string | null;
    optional?: boolean;
    response?: Response;
    organizer?: boolean;
}

export interface Person {
    /** Null for someone from your contacts rather than the organization. */
    id: number | null;
    name: string;
    email: string;
    calendar_id: string | null;
}

export interface EventDetails {
    id: string;
    calendar_id: string;
    title: string;
    description: string | null;
    location: string | null;
    all_day: boolean;
    timezone: string;
    color: string | null;
    status: string;
    busy: boolean;
    visibility: string;
    reminders: { minutes: number; method: 'popup' | 'email' }[] | null;
    series_id: string | null;
    start: string;
    end: string;
    rrule: string | null;
    can_edit: boolean;
    hidden: boolean;
    organizer: { name: string; email: string } | null;
    attendees: Required<Guest>[];
    my_response: Response | null;
    rooms?: BookedRoom[];
    kind: EventKind;
    auto_decline: boolean;
    decline_message: string | null;
    meeting_code?: string | null;
}

export type View = 'day' | 'week' | 'month' | 'schedule';
export type Scope = 'this' | 'following' | 'all';

export const HOUR = 48; // pixels per hour in the day and week views
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// ---- Dates (in the viewer's own time zone) -------------------------------------------------

export const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
export const addDays = (date: Date, days: number) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, date.getHours(), date.getMinutes());
export const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000);
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/** Weeks start on Monday, as in most of Europe. */
export const startOfWeek = (date: Date) => addDays(startOfDay(date), -((date.getDay() + 6) % 7));
export const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
export const minutesIntoDay = (date: Date) => date.getHours() * 60 + date.getMinutes();
const pad = (n: number) => String(n).padStart(2, '0');
/** 2026-11-04, in local time. */
export const isoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** 14:30, in local time. */
export const isoTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
/** A local date and time, as an instant with the viewer's offset. */
export const fromLocal = (date: string, time: string) => new Date(`${date}T${time}`);

/** An all-day occurrence's dates are calendar dates: shown on those days wherever you are. */
export function occurrenceRange(occurrence: Pick<Occurrence, 'start' | 'end' | 'all_day'>): { start: Date; end: Date } {
    if (occurrence.all_day) {
        const [y1, m1, d1] = occurrence.start.slice(0, 10).split('-').map(Number);
        const [y2, m2, d2] = occurrence.end.slice(0, 10).split('-').map(Number);
        return { start: new Date(y1, m1 - 1, d1), end: new Date(y2, m2 - 1, d2) };
    }
    return { start: new Date(occurrence.start), end: new Date(occurrence.end) };
}

export const formatTime = (date: Date) => date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function viewRange(view: View, date: Date): { start: Date; end: Date } {
    switch (view) {
        case 'day':
            return { start: startOfDay(date), end: addDays(startOfDay(date), 1) };
        case 'week':
            return { start: startOfWeek(date), end: addDays(startOfWeek(date), 7) };
        case 'month': {
            const start = startOfWeek(startOfMonth(date));
            return { start, end: addDays(start, 42) };
        }
        case 'schedule':
            return { start: startOfDay(date), end: addDays(startOfDay(date), 30) };
    }
}

export function viewTitle(view: View, date: Date): string {
    if (view === 'day') return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    if (view === 'month') return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const { start, end } = viewRange(view, date);
    const last = addDays(end, -1);
    const sameMonth = start.getMonth() === last.getMonth();
    return `${start.toLocaleDateString(undefined, { day: 'numeric', month: sameMonth ? undefined : 'short' })} – ${last.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export function step(view: View, date: Date, direction: 1 | -1): Date {
    if (view === 'day') return addDays(date, direction);
    if (view === 'week') return addDays(date, 7 * direction);
    if (view === 'schedule') return addDays(date, 30 * direction);
    return new Date(date.getFullYear(), date.getMonth() + direction, 1);
}

// ---- Repeating events ----------------------------------------------------------------------

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const nth = (date: Date) => Math.ceil(date.getDate() / 7);
const ordinal = (n: number) => ['first', 'second', 'third', 'fourth', 'fifth'][n - 1] ?? `${n}th`;
const dayName = (date: Date) => date.toLocaleDateString(undefined, { weekday: 'long' });

/** The repeat choices for an event starting at this date. */
export function repeatPresets(date: Date): { label: string; rule: string | null }[] {
    return [
        { label: 'Does not repeat', rule: null },
        { label: 'Daily', rule: 'FREQ=DAILY' },
        { label: `Weekly on ${dayName(date)}`, rule: `FREQ=WEEKLY;BYDAY=${DAYS[date.getDay()]}` },
        { label: `Monthly on the ${ordinal(nth(date))} ${dayName(date)}`, rule: `FREQ=MONTHLY;BYDAY=${nth(date)}${DAYS[date.getDay()]}` },
        { label: `Annually on ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`, rule: 'FREQ=YEARLY' },
        { label: 'Every weekday (Monday to Friday)', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' },
    ];
}

/** A rule in words: "Weekly on Monday, Wednesday, 10 times". */
export function describeRule(rule: string | null): string | null {
    if (!rule) return null;
    const parts = Object.fromEntries(rule.split(';').map((part) => part.split('=') as [string, string]));
    const interval = Number(parts.INTERVAL ?? 1);
    const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[parts.FREQ] ?? 'time';
    let text =
        interval === 1
            ? ({ DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly', YEARLY: 'Annually' }[parts.FREQ] ?? 'Repeats')
            : `Every ${interval} ${unit}s`;
    if (parts.BYDAY) {
        const names: Record<string, string> = {
            MO: 'Monday',
            TU: 'Tuesday',
            WE: 'Wednesday',
            TH: 'Thursday',
            FR: 'Friday',
            SA: 'Saturday',
            SU: 'Sunday',
        };
        const days = parts.BYDAY.split(',').map((day: string) => {
            const match = day.match(/^(-?\d)?([A-Z]{2})$/);
            return match ? `${match[1] ? `${ordinal(Number(match[1]))} ` : ''}${names[match[2]]}` : day;
        });
        text += parts.BYDAY === 'MO,TU,WE,TH,FR' ? ' on weekdays' : ` on ${days.join(', ')}`;
    }
    if (parts.COUNT) text += `, ${parts.COUNT} times`;
    if (parts.UNTIL) {
        const u = parts.UNTIL;
        text += `, until ${new Date(`${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    return text;
}

// ---- Laying out overlapping events side by side ---------------------------------------------

/** Columns for events that overlap in time: each gets a column, and spans free ones to its right. */
export function layout<T extends { start: Date; end: Date }>(items: T[]): (T & { column: number; columns: number })[] {
    const sorted = [...items].sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());
    const placed: (T & { column: number; columns: number })[] = [];
    let cluster: (T & { column: number; columns: number })[] = [];
    let clusterEnd = 0;
    const close = () => {
        const columns = Math.max(1, ...cluster.map((item) => item.column + 1));
        cluster.forEach((item) => (item.columns = columns));
        cluster = [];
    };
    for (const item of sorted) {
        if (cluster.length && item.start.getTime() >= clusterEnd) close();
        const used = new Set(cluster.filter((other) => other.end.getTime() > item.start.getTime()).map((other) => other.column));
        let column = 0;
        while (used.has(column)) column++;
        const entry = { ...item, column, columns: 1 };
        cluster.push(entry);
        placed.push(entry);
        clusterEnd = Math.max(clusterEnd, item.end.getTime());
    }
    close();
    return placed;
}

// ---- Talking to the server -------------------------------------------------------------------

export const loadEvents = (start: Date, end: Date) =>
    requestJson<{ events: Occurrence[] }>('GET', route('calendar.events', { start: start.toISOString(), end: end.toISOString() }));
export const loadEvent = (id: string) => requestJson<EventDetails>('GET', route('calendar.events.show', id));
export const findPeople = (q: string, contacts = false) =>
    requestJson<{ people: Person[] }>('GET', route('calendar.people', contacts ? { q, contacts: 1 } : { q }));
export const respond = (id: string, response: Response) => requestJson('POST', route('calendar.events.respond', id), { response });
/** Colleagues' busy time between two moments, and where each works on that day (when they share their calendar). */
export const freeBusy = (emails: string[], day: Date) =>
    requestJson<{
        busy: Record<string, { start: string; end: string }[] | null>;
        locations: Record<string, { type: string; label: string | null } | null>;
    }>(
        'GET',
        route('calendar.free-busy', {
            emails,
            start: startOfDay(day).toISOString(),
            end: addDays(startOfDay(day), 1).toISOString(),
            day: isoDate(day),
        }),
    );
