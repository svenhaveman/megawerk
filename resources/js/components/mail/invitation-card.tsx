import { requestJson } from '@/lib/drive';
import { type Invitation } from '@/lib/mail';
import { cn } from '@/lib/utils';
import { Link } from '@inertiajs/react';
import { CalendarDays, Video } from 'lucide-react';
import { useState } from 'react';

const ANSWERS = [
    ['accepted', 'Yes'],
    ['declined', 'No'],
    ['tentative', 'Maybe'],
] as const;

/** An invitation in a message: when and where, and Yes / No / Maybe. */
export function InvitationCard({ invitation }: { invitation: Invitation }) {
    const [response, setResponse] = useState(invitation.response);
    const start = new Date(invitation.start);
    const end = new Date(invitation.end);
    const when = invitation.all_day
        ? start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        : `${start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · ${start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} – ${end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;

    return (
        <section className="mb-3 flex gap-3 rounded-lg border p-3" aria-label="Invitation">
            <CalendarDays className="text-primary mt-0.5 size-5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className={cn('font-medium', invitation.cancelled && 'line-through')}>{invitation.title || '(No title)'}</p>
                <p className="text-muted-foreground">
                    {when}
                    {invitation.location ? ` · ${invitation.location}` : ''}
                </p>
                {invitation.meeting_code && !invitation.cancelled && (
                    <a
                        href={route('meet.show', invitation.meeting_code)}
                        target="_blank"
                        rel="noopener"
                        className="bg-primary text-primary-foreground inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium hover:opacity-90"
                    >
                        <Video className="size-4" /> Join with MegaWerk Meet
                    </a>
                )}
                {invitation.cancelled ? (
                    <p className="text-red-700 dark:text-red-400">This event has been cancelled.</p>
                ) : invitation.event_id && response !== null ? (
                    <div className="flex items-center gap-2 pt-1" role="group" aria-label="Going?">
                        <span>Going?</span>
                        {ANSWERS.map(([value, label]) => (
                            <button
                                key={value}
                                type="button"
                                aria-pressed={response === value}
                                className={cn(
                                    'rounded-full border px-3 py-0.5',
                                    response === value && 'border-primary bg-primary/10 text-primary font-medium',
                                )}
                                onClick={() =>
                                    requestJson('POST', route('calendar.events.respond', invitation.event_id!), { response: value }).then(() =>
                                        setResponse(value),
                                    )
                                }
                            >
                                {label}
                            </button>
                        ))}
                        <Link href={route('calendar.index')} className="text-primary ml-auto text-xs underline-offset-4 hover:underline">
                            View in Calendar
                        </Link>
                    </div>
                ) : null}
            </div>
        </section>
    );
}
