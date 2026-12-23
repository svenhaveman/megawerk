import { requestJson } from '@/lib/drive';
import { type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { Bell, X } from 'lucide-react';
import { useEffect, useState } from 'react';

interface Reminder {
    key: string;
    title: string;
    start: string;
    at: string;
    location: string | null;
    meeting_code?: string | null;
}

const SHOWN = 'calendar.reminders.shown';
const shownKeys = (): string[] => {
    try {
        return JSON.parse(sessionStorage.getItem(SHOWN) ?? '[]');
    } catch {
        return [];
    }
};

/** Pop-up reminders of calendar events, on whatever page you're on: a toast, and a browser notification if allowed. */
export function ReminderToasts() {
    const { auth } = usePage<SharedData>().props;
    const [showing, setShowing] = useState<Reminder[]>([]);

    useEffect(() => {
        if (!auth.organization) return;
        const timers: number[] = [];
        const show = (reminder: Reminder) => {
            const shown = shownKeys();
            if (shown.includes(reminder.key)) return;
            try {
                sessionStorage.setItem(SHOWN, JSON.stringify([...shown, reminder.key].slice(-200)));
            } catch {
                // Without storage a reminder may show again after a reload; that's all.
            }
            setShowing((current) => [...current, reminder]);
            if ('Notification' in window && Notification.permission === 'granted') {
                const time = new Date(reminder.start).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
                new Notification(reminder.title || '(No title)', {
                    body: `${time}${reminder.location ? ` · ${reminder.location}` : ''}`,
                    tag: reminder.key,
                });
            }
        };
        const load = () =>
            requestJson<{ reminders: Reminder[] }>('GET', route('calendar.reminders')).then(
                ({ reminders }) => {
                    timers.splice(0).forEach((timer) => window.clearTimeout(timer));
                    for (const reminder of reminders) {
                        const wait = new Date(reminder.at).getTime() - Date.now();
                        if (wait <= 0) {
                            // Due in the last minute (the page just opened): show it now.
                            if (wait > -60_000) show(reminder);
                        } else if (wait < 2_147_000_000) {
                            timers.push(window.setTimeout(() => show(reminder), wait));
                        }
                    }
                },
                () => undefined,
            );
        void load();
        const refresh = window.setInterval(load, 10 * 60_000);
        return () => {
            window.clearInterval(refresh);
            timers.forEach((timer) => window.clearTimeout(timer));
        };
    }, [auth.organization]);

    if (!showing.length) return null;

    return (
        <div className="fixed right-6 bottom-6 z-50 flex w-80 flex-col gap-2" role="status" aria-live="polite">
            {showing.map((reminder) => (
                <div key={reminder.key} className="bg-background flex gap-3 rounded-xl border p-3 shadow-lg">
                    <Bell className="text-primary mt-0.5 size-5 shrink-0" />
                    <div className="min-w-0 flex-1 text-sm">
                        <p className="truncate font-medium">{reminder.title || '(No title)'}</p>
                        <p className="text-muted-foreground">
                            {new Date(reminder.start).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                            {reminder.location ? ` · ${reminder.location}` : ''}
                        </p>
                        <span className="flex gap-3">
                            {reminder.meeting_code && (
                                <a
                                    href={route('meet.show', reminder.meeting_code)}
                                    target="_blank"
                                    rel="noopener"
                                    className="text-primary text-xs font-medium"
                                >
                                    Join with MegaWerk Meet
                                </a>
                            )}
                            <Link href={route('calendar.index')} className="text-primary text-xs">
                                Open Calendar
                            </Link>
                        </span>
                    </div>
                    <button
                        type="button"
                        aria-label="Dismiss"
                        className="h-fit rounded p-1 hover:bg-black/5"
                        onClick={() => setShowing((current) => current.filter((each) => each.key !== reminder.key))}
                    >
                        <X className="size-4" />
                    </button>
                </div>
            ))}
        </div>
    );
}
