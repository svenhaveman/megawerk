import {
    type CalendarInfo,
    describeRule,
    type EventDetails,
    formatTime,
    loadEvent,
    type Occurrence,
    occurrenceRange,
    respond,
    type Response,
} from '@/lib/calendar';
import { cn } from '@/lib/utils';
import { CalendarDays, Check, CircleHelp, Clock, DoorOpen, MapPin, Pencil, Repeat, Trash2, Users, Video, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const WIDTH = 400;

/** What you see when you click an event: when, where, who, and buttons to edit or delete it. */
export function EventCard({
    occurrence,
    anchor,
    calendars,
    onEdit,
    onAnswered,
    onDelete,
    onClose,
}: {
    occurrence: Occurrence;
    anchor: DOMRect;
    calendars: CalendarInfo[];
    onEdit: (details: EventDetails) => void;
    onAnswered: () => void;
    onDelete: (details: EventDetails) => void;
    onClose: () => void;
}) {
    const [details, setDetails] = useState<EventDetails | null>(null);
    const card = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState({ left: 0, top: 0 });

    useEffect(() => {
        loadEvent(occurrence.id).then(setDetails, () => onClose());
        const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
        window.addEventListener('keydown', escape);
        return () => window.removeEventListener('keydown', escape);
    }, [occurrence.id]); // eslint-disable-line react-hooks/exhaustive-deps

    // Beside the event, kept on screen.
    useLayoutEffect(() => {
        const height = card.current?.offsetHeight ?? 200;
        const left = anchor.right + 8 + WIDTH < window.innerWidth ? anchor.right + 8 : Math.max(8, anchor.left - WIDTH - 8);
        setPosition({ left, top: Math.max(8, Math.min(anchor.top, window.innerHeight - height - 8)) });
    }, [anchor, details]);

    const { start, end } = occurrenceRange(occurrence);
    const calendar = calendars.find((each) => each.id === occurrence.calendar_id);
    const lastDay = occurrence.all_day ? new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1) : end;
    const when = occurrence.all_day
        ? start.toDateString() === lastDay.toDateString()
            ? start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
            : `${start.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })} – ${lastDay.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`
        : `${start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · ${formatTime(start)} – ${formatTime(end)}`;

    return (
        <>
            <div className="fixed inset-0 z-40" onClick={onClose} />
            <div
                ref={card}
                role="dialog"
                aria-label={occurrence.title || '(No title)'}
                className="bg-background fixed z-50 rounded-xl border p-2 shadow-2xl"
                style={{ ...position, width: WIDTH }}
            >
                <div className="flex justify-end gap-1">
                    {details?.can_edit && (
                        <>
                            <button
                                type="button"
                                aria-label="Edit event"
                                title="Edit event"
                                className="rounded-full p-2 hover:bg-black/5"
                                onClick={() => onEdit(details)}
                            >
                                <Pencil className="size-4" />
                            </button>
                            <button
                                type="button"
                                aria-label="Delete event"
                                title="Delete event"
                                className="rounded-full p-2 hover:bg-black/5"
                                onClick={() => onDelete(details)}
                            >
                                <Trash2 className="size-4" />
                            </button>
                        </>
                    )}
                    <button type="button" aria-label="Close" className="rounded-full p-2 hover:bg-black/5" onClick={onClose}>
                        <X className="size-4" />
                    </button>
                </div>
                <div className="space-y-3 px-3 pb-3">
                    <div className="flex gap-3">
                        <span className="mt-1.5 size-3.5 shrink-0 rounded" style={{ background: occurrence.color }} />
                        <div>
                            <h2 className="text-xl leading-tight">{occurrence.title || '(No title)'}</h2>
                            <p className="text-muted-foreground mt-1 text-sm">{when}</p>
                            {details?.rrule && (
                                <p className="text-muted-foreground flex items-center gap-1 text-sm">
                                    <Repeat className="size-3.5" /> {describeRule(details.rrule)}
                                </p>
                            )}
                        </div>
                    </div>
                    {(details?.meeting_code ?? occurrence.meeting_code) && (
                        <div className="flex items-center gap-3 text-sm">
                            <Video className="text-muted-foreground size-4 shrink-0" />
                            <a
                                href={route('meet.show', (details?.meeting_code ?? occurrence.meeting_code) as string)}
                                target="_blank"
                                rel="noopener"
                                className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 font-medium hover:opacity-90"
                            >
                                Join with MegaWerk Meet
                            </a>
                            <span className="text-muted-foreground">{details?.meeting_code ?? occurrence.meeting_code}</span>
                        </div>
                    )}
                    {occurrence.location && (
                        <p className="flex gap-3 text-sm">
                            <MapPin className="text-muted-foreground size-4 shrink-0" /> {occurrence.location}
                        </p>
                    )}
                    {details?.rooms && details.rooms.length > 0 && (
                        <div className="flex gap-3 text-sm">
                            <DoorOpen className="text-muted-foreground size-4 shrink-0" />
                            <ul>
                                {details.rooms.map((room) => (
                                    <li key={room.id}>
                                        {room.name}
                                        {room.response === 'declined' && <span className="ml-1 text-red-600">· Declined (already booked)</span>}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {details && details.attendees.length > 0 && (
                        <div className="flex gap-3 text-sm">
                            <Users className="text-muted-foreground size-4 shrink-0" />
                            <div>
                                <p>
                                    {details.attendees.length} guests
                                    <span className="text-muted-foreground">
                                        {' '}
                                        · {details.attendees.filter((each) => each.response === 'accepted').length} yes,{' '}
                                        {details.attendees.filter((each) => each.response === 'declined').length} no,{' '}
                                        {details.attendees.filter((each) => each.response === 'tentative' || each.response === 'needs_action').length}{' '}
                                        awaiting
                                    </span>
                                </p>
                                <ul className="mt-1 space-y-0.5">
                                    {details.attendees.map((attendee) => (
                                        <li key={attendee.email} className="flex items-center gap-1.5">
                                            {attendee.response === 'accepted' ? (
                                                <Check className="size-3.5 text-green-600" aria-label="Going" />
                                            ) : attendee.response === 'declined' ? (
                                                <X className="size-3.5 text-red-600" aria-label="Not going" />
                                            ) : (
                                                <CircleHelp
                                                    className="text-muted-foreground size-3.5"
                                                    aria-label={attendee.response === 'tentative' ? 'Maybe' : 'Awaiting'}
                                                />
                                            )}
                                            <span className={cn(attendee.response === 'declined' && 'line-through opacity-70')}>
                                                {attendee.name || attendee.email}
                                            </span>
                                            {attendee.organizer && <span className="text-muted-foreground text-xs">organizer</span>}
                                            {attendee.optional && <span className="text-muted-foreground text-xs">optional</span>}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    )}
                    {details?.description && <p className="text-sm whitespace-pre-wrap">{details.description}</p>}
                    {details?.reminders && details.reminders.length > 0 && (
                        <p className="text-muted-foreground flex gap-3 text-sm">
                            <Clock className="size-4 shrink-0" />
                            {details.reminders
                                .map((reminder) => (reminder.minutes ? `${reminder.minutes} minutes before` : 'At the start'))
                                .join(', ')}
                        </p>
                    )}
                    {details?.my_response && (
                        <div className="flex items-center gap-2 border-t pt-3 text-sm" role="group" aria-label="Going?">
                            <span className="mr-auto">Going?</span>
                            {(
                                [
                                    ['accepted', 'Yes'],
                                    ['declined', 'No'],
                                    ['tentative', 'Maybe'],
                                ] as [Response, string][]
                            ).map(([value, label]) => (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={details.my_response === value}
                                    className={cn(
                                        'rounded-full border px-3 py-1',
                                        details.my_response === value && 'bg-primary/10 border-primary text-primary font-medium',
                                    )}
                                    onClick={() => respond(details.id, value).then(() => (loadEvent(details.id).then(setDetails), onAnswered()))}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    )}
                    {calendar && (
                        <p className="text-muted-foreground flex gap-3 text-sm">
                            <CalendarDays className="size-4 shrink-0" /> {calendar.name}
                        </p>
                    )}
                </div>
            </div>
        </>
    );
}
