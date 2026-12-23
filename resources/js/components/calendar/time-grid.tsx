import { WorkingLocationChip } from '@/components/calendar/working-location';
import {
    addDays,
    addMinutes,
    type DayLocation,
    formatTime,
    HOUR,
    layout,
    minutesIntoDay,
    type Occurrence,
    occurrenceRange,
    sameDay,
    startOfDay,
} from '@/lib/calendar';
import { cn } from '@/lib/utils';
import { useEffect, useRef, useState } from 'react';

const SNAP = 15;

const dateKey = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;

interface Props {
    days: Date[];
    occurrences: Occurrence[];
    /** Shaded outside these hours. */
    workingHours?: { days: number[]; start: string; end: string } | null;
    /** Where you work each day (by date), with a way to change it for a day. */
    locations?: Record<string, DayLocation>;
    onLocation?: (date: string, type: 'home' | 'office' | 'other' | 'none' | 'usual', label?: string) => void;
    onCreate: (start: Date, end: Date, allDay: boolean) => void;
    onOpen: (occurrence: Occurrence, anchor: DOMRect) => void;
    onMove: (occurrence: Occurrence, start: Date, end: Date) => void;
}

type Drag =
    | { kind: 'create'; day: number; from: number; to: number }
    | { kind: 'move'; occurrence: Occurrence; grab: number; day: number; minute: number; moved: boolean; anchor: DOMRect }
    | { kind: 'resize'; occurrence: Occurrence; end: number };

/** The day and week views: hours down the side, a column per day, all-day events across the top. */
export function TimeGrid({ days, occurrences, workingHours, locations, onLocation, onCreate, onOpen, onMove }: Props) {
    const scroller = useRef<HTMLDivElement>(null);
    const columns = useRef<HTMLDivElement>(null);
    const [drag, setDrag] = useState<Drag | null>(null);
    const [now, setNow] = useState(() => new Date());

    useEffect(() => {
        if (scroller.current) scroller.current.scrollTop = HOUR * 7.5;
        const timer = window.setInterval(() => setNow(new Date()), 60_000);
        return () => window.clearInterval(timer);
    }, []);

    const first = startOfDay(days[0]);
    const ranged = occurrences.map((occurrence) => ({ occurrence, ...occurrenceRange(occurrence) }));
    // Across the top: all-day events, and anything lasting a day or more.
    const long = ranged.filter((each) => each.occurrence.all_day || each.end.getTime() - each.start.getTime() >= 86_400_000);
    const timed = ranged.filter((each) => !long.includes(each));

    /** Where the pointer is: which day column, and how many minutes into the day (snapped). */
    const point = (event: { clientX: number; clientY: number }) => {
        const rect = columns.current!.getBoundingClientRect();
        const day = Math.max(0, Math.min(days.length - 1, Math.floor(((event.clientX - rect.left) / rect.width) * days.length)));
        const minute = Math.max(0, Math.min(24 * 60, Math.round((((event.clientY - rect.top) / HOUR) * 60) / SNAP) * SNAP));
        return { day, minute };
    };

    useEffect(() => {
        if (!drag) return;
        const move = (event: PointerEvent) => {
            const { day, minute } = point(event);
            setDrag((current) => {
                if (!current) return current;
                if (current.kind === 'create') return { ...current, to: minute };
                if (current.kind === 'resize')
                    return { ...current, end: Math.max(minute, minutesIntoDay(occurrenceRange(current.occurrence).start) + SNAP) };
                const moved = current.moved || day !== current.day || Math.abs(minute - current.grab - current.minute) >= SNAP;
                return { ...current, day, minute: minute - current.grab, moved };
            });
        };
        const up = () => {
            setDrag((current) => {
                if (!current) return null;
                if (current.kind === 'create') {
                    const [from, to] =
                        current.from === current.to
                            ? [current.from, current.from + 60]
                            : [Math.min(current.from, current.to), Math.max(current.from, current.to)];
                    onCreate(addMinutes(days[current.day], from), addMinutes(days[current.day], to), false);
                } else if (current.kind === 'resize') {
                    const { start } = occurrenceRange(current.occurrence);
                    onMove(current.occurrence, start, addMinutes(startOfDay(start), current.end));
                } else if (current.moved) {
                    const { start, end } = occurrenceRange(current.occurrence);
                    const newStart = addMinutes(days[current.day], current.minute);
                    onMove(current.occurrence, newStart, new Date(newStart.getTime() + end.getTime() - start.getTime()));
                } else {
                    onOpen(current.occurrence, current.anchor);
                }
                return null;
            });
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up, { once: true });
        return () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
        };
    });

    // All-day rows: each event takes the first row that's free across its days.
    const rows: number[][] = [];
    const bars = long
        .map((each) => {
            const from = Math.max(0, Math.round((startOfDay(each.start).getTime() - first.getTime()) / 86_400_000));
            const endDay = each.occurrence.all_day ? each.end : addDays(startOfDay(each.end), each.end.getHours() || each.end.getMinutes() ? 1 : 0);
            const to = Math.min(days.length, Math.round((startOfDay(endDay).getTime() - first.getTime()) / 86_400_000));
            return { ...each, from, to: Math.max(to, from + 1) };
        })
        .filter((bar) => bar.from < days.length && bar.to > 0)
        .map((bar) => {
            let row = rows.findIndex((taken) => taken.every((day) => day < bar.from || day >= bar.to));
            if (row === -1) row = rows.push([]) - 1;
            for (let day = bar.from; day < bar.to; day++) rows[row].push(day);
            return { ...bar, row };
        });

    const preview =
        drag?.kind === 'create'
            ? { day: drag.day, from: Math.min(drag.from, drag.to), to: Math.max(drag.from, drag.to, Math.min(drag.from, drag.to) + SNAP) }
            : null;

    return (
        <div className="flex min-h-0 flex-1 flex-col select-none">
            {/* Day headings */}
            <div className="flex border-b pr-3">
                <div className="w-16 shrink-0" />
                {days.map((day) => {
                    const today = sameDay(day, now);
                    return (
                        <div key={day.toISOString()} className="group flex min-w-0 flex-1 flex-col items-center py-2">
                            <span className={cn('text-[11px] font-medium uppercase', today ? 'text-primary' : 'text-muted-foreground')}>
                                {day.toLocaleDateString(undefined, { weekday: 'short' })}
                            </span>
                            <span
                                className={cn(
                                    'mt-0.5 flex size-11 items-center justify-center rounded-full text-2xl',
                                    today && 'bg-primary text-primary-foreground',
                                )}
                            >
                                {day.getDate()}
                            </span>
                            {onLocation && (
                                <WorkingLocationChip
                                    day={day}
                                    location={locations?.[dateKey(day)]}
                                    onChange={(type, label) => onLocation(dateKey(day), type, label)}
                                />
                            )}
                        </div>
                    );
                })}
            </div>
            {/* All-day */}
            <div className="relative flex border-b pr-3" style={{ minHeight: Math.max(1, rows.length) * 24 + 8 }}>
                <div className="text-muted-foreground w-16 shrink-0 pt-1 pr-2 text-right text-[10px]">all-day</div>
                <div className="relative flex flex-1">
                    {days.map((day, index) => (
                        <div
                            key={day.toISOString()}
                            className="flex-1 border-l"
                            onClick={() => onCreate(days[index], addDays(days[index], 1), true)}
                        />
                    ))}
                    {bars.map((bar) => (
                        <button
                            key={bar.occurrence.key}
                            type="button"
                            className="absolute truncate rounded px-2 text-left text-xs leading-5 font-medium text-white"
                            style={{
                                top: bar.row * 24 + 4,
                                left: `calc(${(bar.from / days.length) * 100}% + 2px)`,
                                width: `calc(${((bar.to - bar.from) / days.length) * 100}% - 4px)`,
                                background: bar.occurrence.color,
                            }}
                            onClick={(event) => onOpen(bar.occurrence, event.currentTarget.getBoundingClientRect())}
                        >
                            {bar.occurrence.title || '(No title)'}
                        </button>
                    ))}
                </div>
            </div>
            {/* Hours */}
            <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
                <div className="relative flex" style={{ height: HOUR * 24 }}>
                    <div className="w-16 shrink-0">
                        {Array.from({ length: 24 }, (_, hour) => (
                            <div key={hour} className="text-muted-foreground relative pr-2 text-right text-[10px]" style={{ height: HOUR }}>
                                {hour > 0 && <span className="relative -top-2">{formatTime(new Date(2000, 0, 1, hour))}</span>}
                            </div>
                        ))}
                    </div>
                    <div ref={columns} className="relative flex flex-1">
                        {days.map((day, index) => {
                            const dayEnd = addDays(day, 1);
                            const items = layout(
                                timed
                                    .filter((each) => each.start < dayEnd && each.end > day)
                                    .map((each) => ({
                                        ...each,
                                        start: each.start < day ? day : each.start,
                                        end: each.end > dayEnd ? dayEnd : each.end,
                                    })),
                            );
                            return (
                                <div
                                    key={day.toISOString()}
                                    className="relative flex-1 border-l"
                                    style={{
                                        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR - 1}px, var(--border) ${HOUR - 1}px, var(--border) ${HOUR}px)`,
                                    }}
                                    onPointerDown={(event) => {
                                        if (event.button !== 0 || event.target !== event.currentTarget) return;
                                        const { minute } = point(event);
                                        setDrag({ kind: 'create', day: index, from: minute, to: minute });
                                    }}
                                >
                                    {workingHours &&
                                        (() => {
                                            const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
                                            const working = workingHours.days.includes(((day.getDay() + 6) % 7) + 1);
                                            const shade = (from: number, to: number) => (
                                                <div
                                                    key={from}
                                                    className="bg-muted/60 pointer-events-none absolute inset-x-0"
                                                    style={{ top: (from / 60) * HOUR, height: ((to - from) / 60) * HOUR }}
                                                />
                                            );
                                            return working
                                                ? [shade(0, minutes(workingHours.start)), shade(minutes(workingHours.end), 24 * 60)]
                                                : shade(0, 24 * 60);
                                        })()}
                                    {items.map((item) => {
                                        const moving = drag?.kind === 'move' && drag.moved && drag.occurrence.key === item.occurrence.key;
                                        const resizing = drag?.kind === 'resize' && drag.occurrence.key === item.occurrence.key;
                                        const top = (minutesIntoDay(item.start) / 60) * HOUR;
                                        const bottom = resizing ? (drag.end / 60) * HOUR : ((minutesIntoDay(item.end) || 24 * 60) / 60) * HOUR;
                                        const short = bottom - top < HOUR * 0.75;
                                        return (
                                            <div
                                                key={item.occurrence.key}
                                                role="button"
                                                tabIndex={0}
                                                aria-label={`${item.occurrence.title || '(No title)'}, ${formatTime(item.start)} to ${formatTime(item.end)}`}
                                                className={cn(
                                                    'absolute cursor-pointer overflow-hidden rounded-md border border-white/70 px-1.5 text-xs leading-tight text-white shadow-sm',
                                                    moving && 'opacity-40',
                                                    item.occurrence.status === 'tentative' && 'opacity-80',
                                                    item.occurrence.kind !== 'event' &&
                                                        'bg-[repeating-linear-gradient(45deg,rgba(255,255,255,.22)_0_6px,transparent_6px_12px)]',
                                                )}
                                                style={{
                                                    top,
                                                    height: Math.max(bottom - top, 16),
                                                    left: `calc(${(item.column / item.columns) * 100}% + 1px)`,
                                                    width: `calc(${(1 / item.columns) * 100}% - 3px)`,
                                                    // An invitation you haven't answered: an outline.
                                                    ...(item.occurrence.response === 'needs_action' || item.occurrence.response === 'tentative'
                                                        ? {
                                                              backgroundColor: 'var(--background)',
                                                              color: item.occurrence.color,
                                                              borderColor: item.occurrence.color,
                                                          }
                                                        : { backgroundColor: item.occurrence.color }),
                                                }}
                                                onPointerDown={(event) => {
                                                    if (event.button !== 0) return;
                                                    event.stopPropagation();
                                                    const { day, minute } = point(event);
                                                    const anchor = event.currentTarget.getBoundingClientRect();
                                                    setDrag({
                                                        kind: 'move',
                                                        occurrence: item.occurrence,
                                                        grab: minute - minutesIntoDay(occurrenceRange(item.occurrence).start),
                                                        day,
                                                        minute: minutesIntoDay(occurrenceRange(item.occurrence).start),
                                                        moved: false,
                                                        anchor,
                                                    });
                                                }}
                                                onKeyDown={(event) =>
                                                    event.key === 'Enter' && onOpen(item.occurrence, event.currentTarget.getBoundingClientRect())
                                                }
                                            >
                                                <span className={cn('block font-medium', short ? 'truncate' : 'line-clamp-2')}>
                                                    {item.occurrence.title || '(No title)'}
                                                    {short && <span className="font-normal">, {formatTime(item.start)}</span>}
                                                </span>
                                                {!short && (
                                                    <span className="block truncate opacity-90">
                                                        {formatTime(item.start)} – {formatTime(item.end)}
                                                        {item.occurrence.location ? `, ${item.occurrence.location}` : ''}
                                                    </span>
                                                )}
                                                <span
                                                    className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
                                                    onPointerDown={(event) => {
                                                        event.stopPropagation();
                                                        setDrag({
                                                            kind: 'resize',
                                                            occurrence: item.occurrence,
                                                            end: minutesIntoDay(item.end) || 24 * 60,
                                                        });
                                                    }}
                                                />
                                            </div>
                                        );
                                    })}
                                    {drag?.kind === 'move' && drag.moved && drag.day === index && (
                                        <div
                                            className="pointer-events-none absolute right-1 left-0 rounded-md px-1.5 text-xs text-white shadow-lg"
                                            style={{
                                                top: (drag.minute / 60) * HOUR,
                                                height:
                                                    ((occurrenceRange(drag.occurrence).end.getTime() -
                                                        occurrenceRange(drag.occurrence).start.getTime()) /
                                                        3_600_000) *
                                                    HOUR,
                                                background: drag.occurrence.color,
                                            }}
                                        >
                                            {drag.occurrence.title || '(No title)'}, {formatTime(addMinutes(day, drag.minute))}
                                        </div>
                                    )}
                                    {preview && preview.day === index && (
                                        <div
                                            className="bg-primary/80 pointer-events-none absolute right-1 left-0 rounded-md px-1.5 text-xs text-white"
                                            style={{ top: (preview.from / 60) * HOUR, height: ((preview.to - preview.from) / 60) * HOUR }}
                                        >
                                            (No title), {formatTime(addMinutes(day, preview.from))} – {formatTime(addMinutes(day, preview.to))}
                                        </div>
                                    )}
                                    {sameDay(day, now) && (
                                        <div
                                            className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-red-500"
                                            style={{ top: (minutesIntoDay(now) / 60) * HOUR }}
                                        >
                                            <span className="absolute -top-1 -left-1.5 size-3 rounded-full bg-red-500" />
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}
