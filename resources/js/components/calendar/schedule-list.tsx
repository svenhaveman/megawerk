import { addDays, formatTime, type Occurrence, occurrenceRange, sameDay, startOfDay } from '@/lib/calendar';
import { cn } from '@/lib/utils';

/** The schedule view: what's coming, day by day. */
export function ScheduleList({
    from,
    days,
    occurrences,
    onOpen,
}: {
    from: Date;
    days: number;
    occurrences: Occurrence[];
    onOpen: (occurrence: Occurrence, anchor: DOMRect) => void;
}) {
    const today = new Date();
    const ranged = occurrences.map((occurrence) => ({ occurrence, ...occurrenceRange(occurrence) }));
    const list = Array.from({ length: days }, (_, index) => addDays(startOfDay(from), index))
        .map((day) => ({ day, items: ranged.filter((each) => each.start < addDays(day, 1) && each.end > day) }))
        .filter((entry) => entry.items.length);

    return (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
            {list.length === 0 && <p className="text-muted-foreground py-16 text-center text-sm">Nothing planned in the next {days} days.</p>}
            {list.map(({ day, items }) => (
                <section key={day.toISOString()} className="flex gap-4 border-b py-3">
                    <div className="flex w-28 shrink-0 items-start gap-2">
                        <span
                            className={cn(
                                'flex size-8 items-center justify-center rounded-full text-lg',
                                sameDay(day, today) && 'bg-primary text-primary-foreground',
                            )}
                        >
                            {day.getDate()}
                        </span>
                        <span className="text-muted-foreground pt-1.5 text-xs uppercase">
                            {day.toLocaleDateString(undefined, { month: 'short', weekday: 'short' })}
                        </span>
                    </div>
                    <ul className="min-w-0 flex-1 space-y-1">
                        {items.map(({ occurrence, start, end }) => (
                            <li key={occurrence.key}>
                                <button
                                    type="button"
                                    className="flex w-full items-center gap-3 rounded px-2 py-1 text-left text-sm hover:bg-black/5"
                                    onClick={(event) => onOpen(occurrence, event.currentTarget.getBoundingClientRect())}
                                >
                                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: occurrence.color }} />
                                    <span className="text-muted-foreground w-32 shrink-0">
                                        {occurrence.all_day ? 'All day' : `${formatTime(start)} – ${formatTime(end)}`}
                                    </span>
                                    <span className="truncate">{occurrence.title || '(No title)'}</span>
                                    {occurrence.location && <span className="text-muted-foreground truncate text-xs">{occurrence.location}</span>}
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}
