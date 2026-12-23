import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requestJson } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { Head, router, usePage } from '@inertiajs/react';
import { CalendarCheck, ChevronLeft, ChevronRight, Clock, Globe, MapPin } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

interface Props {
    page: {
        slug: string;
        title: string;
        description: string | null;
        duration: number;
        timezone: string;
        location: string | null;
        owner: string;
        max_days: number;
    };
}

interface Day {
    date: string;
    slots: string[];
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** A booking page: pick one of the free times, leave your name and email, and get an invitation. */
export default function BookingShow({ page }: Props) {
    const { errors } = usePage<{ errors: Record<string, string> }>().props;
    const [from, setFrom] = useState(() => new Date());
    const [days, setDays] = useState<Day[] | null>(null);
    const [day, setDay] = useState<string | null>(null);
    const [slot, setSlot] = useState<string | null>(null);
    const [form, setForm] = useState({ name: '', email: '', notes: '' });
    const [busy, setBusy] = useState(false);
    const horizon = new Date(Date.now() + page.max_days * 86_400_000);

    const load = useCallback(() => {
        setDays(null);
        requestJson<{ days: Day[] }>('GET', route('booking.slots', { slug: page.slug, from: from.toISOString() })).then(
            ({ days }) => {
                setDays(days);
                setDay((current) => (current && days.some((each) => each.date === current) ? current : (days[0]?.date ?? null)));
            },
            () => setDays([]),
        );
    }, [from, page.slug]);
    useEffect(load, [load]);
    // Someone took the time in the meantime: show what's free now.
    useEffect(() => {
        if (errors.start) {
            setSlot(null);
            load();
        }
    }, [errors.start, load]);

    const slots = days?.find((each) => each.date === day)?.slots ?? [];

    return (
        <div className="bg-muted/40 min-h-svh px-4 py-10">
            <Head title={page.title} />
            <div className="bg-background mx-auto grid max-w-4xl gap-8 rounded-2xl border p-6 shadow-sm md:grid-cols-[16rem_1fr] md:p-8">
                <aside className="space-y-3">
                    <p className="text-muted-foreground text-sm">{page.owner}</p>
                    <h1 className="text-2xl font-semibold">{page.title}</h1>
                    <p className="text-muted-foreground flex items-center gap-2 text-sm">
                        <Clock className="size-4" /> {page.duration} minutes
                    </p>
                    {page.location && (
                        <p className="text-muted-foreground flex items-center gap-2 text-sm">
                            <MapPin className="size-4" /> {page.location}
                        </p>
                    )}
                    <p className="text-muted-foreground flex items-center gap-2 text-sm">
                        <Globe className="size-4" /> Times in {zone}
                    </p>
                    {page.description && <p className="text-sm whitespace-pre-line">{page.description}</p>}
                </aside>

                {!slot ? (
                    <section aria-label="Choose a time">
                        <div className="mb-4 flex items-center gap-2">
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Earlier"
                                disabled={from.getTime() <= Date.now() + 60_000}
                                onClick={() => setFrom(new Date(Math.max(Date.now(), from.getTime() - 14 * 86_400_000)))}
                            >
                                <ChevronLeft />
                            </Button>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Later"
                                disabled={from.getTime() + 14 * 86_400_000 >= horizon.getTime()}
                                onClick={() => setFrom(new Date(from.getTime() + 14 * 86_400_000))}
                            >
                                <ChevronRight />
                            </Button>
                            <span className="text-muted-foreground text-sm">Choose a day and time</span>
                        </div>
                        {errors.start && <p className="mb-3 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">{errors.start}</p>}
                        {days === null && <p className="text-muted-foreground text-sm">Finding free times…</p>}
                        {days?.length === 0 && <p className="text-muted-foreground text-sm">No free times in these two weeks.</p>}
                        {days && days.length > 0 && (
                            <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
                                <ul className="space-y-1" aria-label="Days">
                                    {days.map((each) => (
                                        <li key={each.date}>
                                            <button
                                                type="button"
                                                onClick={() => setDay(each.date)}
                                                aria-pressed={day === each.date}
                                                className={cn(
                                                    'w-full rounded-lg px-3 py-2 text-left text-sm',
                                                    day === each.date ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                                                )}
                                            >
                                                {dayLabel(each.slots[0])} <span className="opacity-70">· {each.slots.length} times</span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                                <ul className="max-h-[28rem] space-y-1 overflow-y-auto" aria-label="Times">
                                    {slots.map((start) => (
                                        <li key={start}>
                                            <Button variant="outline" className="w-full" onClick={() => setSlot(start)}>
                                                {timeLabel(start)}
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </section>
                ) : (
                    <form
                        className="space-y-4"
                        onSubmit={(event) => {
                            event.preventDefault();
                            setBusy(true);
                            router.post(route('booking.book', page.slug), { start: slot, ...form }, { onFinish: () => setBusy(false) });
                        }}
                    >
                        <p className="flex items-center gap-2 font-medium">
                            <CalendarCheck className="text-primary size-5" />
                            {dayLabel(slot)}, {timeLabel(slot)}–{timeLabel(new Date(new Date(slot).getTime() + page.duration * 60_000).toISOString())}
                        </p>
                        <label className="block space-y-1 text-sm">
                            <span>Your name</span>
                            <Input
                                required
                                value={form.name}
                                onChange={(event) => setForm({ ...form, name: event.target.value })}
                                autoComplete="name"
                            />
                            {errors.name && <span className="text-xs text-red-600">{errors.name}</span>}
                        </label>
                        <label className="block space-y-1 text-sm">
                            <span>Email</span>
                            <Input
                                required
                                type="email"
                                value={form.email}
                                onChange={(event) => setForm({ ...form, email: event.target.value })}
                                autoComplete="email"
                            />
                            {errors.email && <span className="text-xs text-red-600">{errors.email}</span>}
                        </label>
                        <label className="block space-y-1 text-sm">
                            <span>Anything to share before the meeting? (optional)</span>
                            <textarea
                                value={form.notes}
                                onChange={(event) => setForm({ ...form, notes: event.target.value })}
                                rows={3}
                                className="border-input bg-background w-full rounded-md border px-3 py-2"
                            />
                        </label>
                        <div className="flex gap-2">
                            <Button type="button" variant="ghost" onClick={() => setSlot(null)}>
                                Back
                            </Button>
                            <Button disabled={busy}>{busy ? 'Booking…' : 'Book'}</Button>
                        </div>
                    </form>
                )}
            </div>
            <p className="text-muted-foreground mt-6 text-center text-xs">Booking through MegaWerk Calendar</p>
        </div>
    );
}
