import HeadingSmall from '@/components/heading-small';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { Head } from '@inertiajs/react';

interface Props {
    totals: { meetings: number; minutes: number; participants: number; guests: number };
    meetings: { code: string; title: string | null; started_at: string; participants: number; guests: number; minutes: number; recorded: boolean }[];
}

const hours = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`);

/** Admin console → Meet: meetings held, time spent in them and who took part, over the last 30 days. */
export default function MeetUsage({ totals, meetings }: Props) {
    const tiles: [string, string][] = [
        ['Meetings', String(totals.meetings)],
        ['Time in meetings', hours(totals.minutes)],
        ['People who joined', String(totals.participants)],
        ['Of them guests', String(totals.guests)],
    ];

    return (
        <AppLayout>
            <Head title="Meet usage" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Meet"
                        description="The last 30 days, counted from when people joined and left (time adds up across everyone in a meeting)."
                    />
                    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {tiles.map(([label, value]) => (
                            <div key={label} className="rounded-lg border p-3">
                                <dt className="text-muted-foreground text-xs">{label}</dt>
                                <dd className="text-2xl font-medium tabular-nums">{value}</dd>
                            </div>
                        ))}
                    </dl>
                    {meetings.length === 0 ? (
                        <p className="text-muted-foreground text-sm">No meetings in the last 30 days.</p>
                    ) : (
                        <div className="overflow-x-auto rounded-lg border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">Meeting</th>
                                        <th className="px-3 py-2 font-medium">Started</th>
                                        <th className="px-3 py-2 text-right font-medium">People</th>
                                        <th className="px-3 py-2 text-right font-medium">Guests</th>
                                        <th className="px-3 py-2 text-right font-medium">Time</th>
                                        <th className="px-3 py-2 font-medium">Recorded</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {meetings.map((meeting) => (
                                        <tr key={`${meeting.code}-${meeting.started_at}`}>
                                            <td className="px-3 py-2">{meeting.title || meeting.code}</td>
                                            <td className="px-3 py-2 whitespace-nowrap">
                                                {new Date(meeting.started_at).toLocaleString(undefined, {
                                                    day: 'numeric',
                                                    month: 'short',
                                                    hour: '2-digit',
                                                    minute: '2-digit',
                                                })}
                                            </td>
                                            <td className="px-3 py-2 text-right tabular-nums">{meeting.participants}</td>
                                            <td className="px-3 py-2 text-right tabular-nums">{meeting.guests}</td>
                                            <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{hours(meeting.minutes)}</td>
                                            <td className="px-3 py-2">{meeting.recorded ? 'Yes' : ''}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </AdminLayout>
        </AppLayout>
    );
}
