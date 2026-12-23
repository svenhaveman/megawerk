import { addDays, sameDay, startOfMonth, startOfWeek } from '@/lib/calendar';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';

/** The small month in the sidebar: pick a day to go to it. */
export function MiniMonth({ selected, onSelect }: { selected: Date; onSelect: (day: Date) => void }) {
    const [month, setMonth] = useState(() => startOfMonth(selected));
    useEffect(() => setMonth(startOfMonth(selected)), [selected]);
    const first = startOfWeek(month);
    const today = new Date();

    return (
        <div className="px-3 text-xs">
            <div className="mb-1 flex items-center justify-between pl-2">
                <span className="font-medium">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
                <span className="flex">
                    <button
                        type="button"
                        aria-label="Previous month"
                        className="rounded-full p-1 hover:bg-black/5"
                        onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                    >
                        <ChevronLeft className="size-4" />
                    </button>
                    <button
                        type="button"
                        aria-label="Next month"
                        className="rounded-full p-1 hover:bg-black/5"
                        onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                    >
                        <ChevronRight className="size-4" />
                    </button>
                </span>
            </div>
            <div className="grid grid-cols-7 text-center">
                {Array.from({ length: 7 }, (_, index) => (
                    <span key={index} className="text-muted-foreground py-1 text-[10px]">
                        {addDays(first, index).toLocaleDateString(undefined, { weekday: 'narrow' })}
                    </span>
                ))}
                {Array.from({ length: 42 }, (_, index) => {
                    const day = addDays(first, index);
                    return (
                        <button
                            key={index}
                            type="button"
                            onClick={() => onSelect(day)}
                            className={cn(
                                'mx-auto flex size-7 items-center justify-center rounded-full hover:bg-black/5',
                                day.getMonth() !== month.getMonth() && 'text-muted-foreground',
                                sameDay(day, selected) && 'bg-primary/15 text-primary font-semibold',
                                sameDay(day, today) && 'bg-primary text-primary-foreground hover:bg-primary',
                            )}
                        >
                            {day.getDate()}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
