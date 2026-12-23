import { addDays, formatTime, type Occurrence, occurrenceRange, sameDay, startOfDay } from '@/lib/calendar';
import { cn } from '@/lib/utils';
import { useState } from 'react';

const SHOWN = 3;

interface Props {
    month: Date;
    days: Date[];
    occurrences: Occurrence[];
    onCreate: (start: Date, end: Date, allDay: boolean) => void;
    onOpen: (occurrence: Occurrence, anchor: DOMRect) => void;
    onMove: (occurrence: Occurrence, start: Date, end: Date) => void;
    onDay: (day: Date) => void;
}

/** Six weeks of the month: a few events per day, the rest behind "N more". Drag an event to another day to move it. */
export function MonthGrid({ month, days, occurrences, onCreate, onOpen, onMove, onDay }: Props) {
    const [dragging, setDragging] = useState<Occurrence | null>(null);
    const today = new Date();
    const ranged = occurrences.map((occurrence) => ({ occurrence, ...occurrenceRange(occurrence) }));

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="grid grid-cols-7 border-b">
                {days.slice(0, 7).map((day) => (
                    <div key={day.toISOString()} className="text-muted-foreground py-1.5 text-center text-[11px] font-medium uppercase">
                        {day.toLocaleDateString(undefined, { weekday: 'short' })}
                    </div>
                ))}
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
                {days.map((day) => {
                    const end = addDays(day, 1);
                    const items = ranged
                        .filter((each) => each.start < end && each.end > day)
                        .sort((a, b) => Number(b.occurrence.all_day) - Number(a.occurrence.all_day) || a.start.getTime() - b.start.getTime());
                    return (
                        <div
                            key={day.toISOString()}
                            className={cn(
                                'flex min-h-0 flex-col overflow-hidden border-r border-b p-1',
                                day.getMonth() !== month.getMonth() && 'bg-muted/30',
                            )}
                            onClick={(event) => event.target === event.currentTarget && onCreate(day, end, true)}
                            onDragOver={(event) => dragging && event.preventDefault()}
                            onDrop={(event) => {
                                event.preventDefault();
                                if (!dragging) return;
                                const { start, end: finish } = occurrenceRange(dragging);
                                const shift = startOfDay(day).getTime() - startOfDay(start).getTime();
                                onMove(dragging, new Date(start.getTime() + shift), new Date(finish.getTime() + shift));
                                setDragging(null);
                            }}
                        >
                            <button
                                type="button"
                                className={cn(
                                    'mx-auto mb-0.5 flex size-6 items-center justify-center rounded-full text-xs hover:bg-black/5',
                                    sameDay(day, today) && 'bg-primary text-primary-foreground hover:bg-primary',
                                    day.getMonth() !== month.getMonth() && 'text-muted-foreground',
                                )}
                                onClick={() => onDay(day)}
                            >
                                {day.getDate() === 1 ? day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : day.getDate()}
                            </button>
                            {items.slice(0, SHOWN).map(({ occurrence, start }) => (
                                <button
                                    key={occurrence.key}
                                    type="button"
                                    draggable
                                    onDragStart={() => setDragging(occurrence)}
                                    onDragEnd={() => setDragging(null)}
                                    onClick={(event) => onOpen(occurrence, event.currentTarget.getBoundingClientRect())}
                                    className={cn(
                                        'mb-0.5 flex w-full items-center gap-1 truncate rounded px-1 text-left text-xs leading-5',
                                        occurrence.all_day ? 'font-medium text-white' : 'hover:bg-black/5',
                                    )}
                                    style={occurrence.all_day ? { background: occurrence.color } : undefined}
                                >
                                    {!occurrence.all_day && (
                                        <span className="size-2 shrink-0 rounded-full" style={{ background: occurrence.color }} />
                                    )}
                                    {!occurrence.all_day && <span className="text-muted-foreground shrink-0">{formatTime(start)}</span>}
                                    <span className="truncate">{occurrence.title || '(No title)'}</span>
                                </button>
                            ))}
                            {items.length > SHOWN && (
                                <button
                                    type="button"
                                    className="rounded px-1 text-left text-xs font-medium hover:bg-black/5"
                                    onClick={() => onDay(day)}
                                >
                                    {items.length - SHOWN} more
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
