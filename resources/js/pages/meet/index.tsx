import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import { requestJson } from '@/lib/drive';
import { Head, Link, router, useForm } from '@inertiajs/react';
import { CalendarDays, Copy, Keyboard, Link2, Plus, Video } from 'lucide-react';
import { useState } from 'react';

interface Props {
    upcoming: { title: string; start: string; end: string; code: string }[];
    recent: { code: string; title: string | null; last_used_at: string }[];
    configured: boolean;
    /** The demo: how long a meeting may last, in minutes (null: no limit). */
    limitMinutes: number | null;
}

interface Attendance {
    name: string;
    identity: string;
    joined_at: string;
    left_at: string | null;
}

const minutes = (row: Attendance) =>
    Math.max(1, Math.round((new Date(row.left_at ?? Date.now()).getTime() - new Date(row.joined_at).getTime()) / 60_000));
const clock = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const when = (start: string, end: string) => {
    const from = new Date(start);
    const to = new Date(end);
    const day =
        from.toDateString() === new Date().toDateString()
            ? 'Today'
            : from.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
    const time = (date: Date) => date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return `${day}, ${time(from)} – ${time(to)}`;
};

/** Meet home: start a meeting, join one by its code, and meetings coming up in Calendar. */
export default function MeetIndex({ upcoming, recent, configured, limitMinutes }: Props) {
    const form = useForm({ code: '' });
    const [later, setLater] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [attendance, setAttendance] = useState<{ title: string; rows: Attendance[] } | null>(null);
    const showAttendance = (meeting: Props['recent'][number]) =>
        requestJson<{ attendance: Attendance[] }>('GET', route('meet.attendance', meeting.code)).then(
            (result) => setAttendance({ title: meeting.title || meeting.code, rows: result.attendance }),
            (failure) => setError((failure as Error).message),
        );
    const downloadAttendance = () => {
        if (!attendance) return;
        const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
        const lines = [
            'Name,Joined,Left,Minutes',
            ...attendance.rows.map((row) => [quote(row.name), row.joined_at, row.left_at ?? '', row.left_at ? minutes(row) : ''].join(',')),
        ];
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
        link.download = `attendance-${attendance.title}.csv`;
        link.click();
        URL.revokeObjectURL(link.href);
    };

    const createForLater = () =>
        requestJson<{ code: string; url: string }>('POST', route('meet.store'), { later: true }).then(
            (meeting) => (setCopied(false), setLater(meeting.url)),
            (failure) => setError((failure as Error).message),
        );

    return (
        <AppLayout app="meet">
            <Head title="Meet" />
            <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 overflow-y-auto px-6 py-12 lg:flex-row lg:items-start">
                <section className="flex-1 space-y-6">
                    <h1 className="text-3xl leading-tight font-normal sm:text-4xl">Video calls and meetings for everyone</h1>
                    <p className="text-muted-foreground max-w-md text-lg">Connect and work together from anywhere, right in your browser.</p>
                    {!configured && (
                        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                            Meetings need a LiveKit media server. Set MEGAWERK_MEET_URL, MEGAWERK_MEET_KEY and MEGAWERK_MEET_SECRET.
                        </p>
                    )}
                    <div className="flex flex-wrap items-start gap-3">
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button size="lg" className="gap-2">
                                    <Video /> New meeting
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                                <DropdownMenuItem onSelect={() => void createForLater()}>
                                    <Link2 /> Create a meeting for later
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => router.post(route('meet.store'))}>
                                    <Plus /> Start an instant meeting
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                                    <Link href={route('calendar.index')}>
                                        <CalendarDays /> Schedule in Calendar
                                    </Link>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <form
                            className="flex gap-2"
                            onSubmit={(event) => {
                                event.preventDefault();
                                form.post(route('meet.find'));
                            }}
                        >
                            <div className="relative">
                                <Keyboard className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                                <Input
                                    aria-label="Enter a code or link"
                                    placeholder="Enter a code or link"
                                    className="h-10 w-64 pl-9"
                                    value={form.data.code}
                                    onChange={(event) => form.setData('code', event.target.value)}
                                />
                            </div>
                            <Button variant="ghost" size="lg" disabled={!form.data.code.trim() || form.processing}>
                                Join
                            </Button>
                        </form>
                    </div>
                    <InputError message={form.errors.code ?? error ?? undefined} />
                    {limitMinutes !== null && (
                        <p className="text-muted-foreground max-w-md text-sm">
                            In the demo, meetings last up to {limitMinutes} minutes. Then you can start them again.
                        </p>
                    )}
                </section>

                <aside className="w-full space-y-6 lg:w-80">
                    <section>
                        <h2 className="mb-2 text-sm font-medium">Coming up</h2>
                        {upcoming.length === 0 ? (
                            <p className="text-muted-foreground text-sm">
                                No meetings in the next week. Add MegaWerk Meet to an event in{' '}
                                <Link href={route('calendar.index')} className="underline">
                                    Calendar
                                </Link>
                                .
                            </p>
                        ) : (
                            <ul className="divide-y rounded-lg border">
                                {upcoming.map((meeting) => (
                                    <li key={`${meeting.code}-${meeting.start}`} className="flex items-center gap-3 px-3 py-2">
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-medium">{meeting.title || '(No title)'}</span>
                                            <span className="text-muted-foreground block text-xs">{when(meeting.start, meeting.end)}</span>
                                        </span>
                                        <Button size="sm" variant="outline" asChild>
                                            <a href={route('meet.show', meeting.code)}>Join</a>
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                    {recent.length > 0 && (
                        <section>
                            <h2 className="mb-2 text-sm font-medium">Your recent meetings</h2>
                            <ul className="space-y-1">
                                {recent.map((meeting) => (
                                    <li key={meeting.code} className="hover:bg-muted flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
                                        <Video className="text-muted-foreground size-4 shrink-0" />
                                        <a href={route('meet.show', meeting.code)} className="min-w-0 flex-1 truncate hover:underline">
                                            {meeting.title || meeting.code}
                                        </a>
                                        <button
                                            type="button"
                                            className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline"
                                            onClick={() => void showAttendance(meeting)}
                                        >
                                            Attendance
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </aside>
            </main>

            <Dialog open={attendance !== null} onOpenChange={(open) => !open && setAttendance(null)}>
                <DialogContent className="max-w-lg">
                    <DialogTitle>Attendance: {attendance?.title}</DialogTitle>
                    <DialogDescription>Who joined, when, and for how long.</DialogDescription>
                    {attendance && attendance.rows.length === 0 ? (
                        <p className="text-muted-foreground text-sm">Nobody has joined this meeting yet.</p>
                    ) : (
                        <div className="max-h-80 overflow-y-auto rounded-md border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">Name</th>
                                        <th className="px-3 py-2 font-medium">Joined</th>
                                        <th className="px-3 py-2 font-medium">Left</th>
                                        <th className="px-3 py-2 text-right font-medium">Minutes</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {attendance?.rows.map((row, index) => (
                                        <tr key={index}>
                                            <td className="px-3 py-1.5">{row.name}</td>
                                            <td className="px-3 py-1.5">{clock(row.joined_at)}</td>
                                            <td className="px-3 py-1.5">{row.left_at ? clock(row.left_at) : 'Still in'}</td>
                                            <td className="px-3 py-1.5 text-right">{minutes(row)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {attendance && attendance.rows.length > 0 && (
                        <Button variant="outline" className="w-fit" onClick={downloadAttendance}>
                            Download as CSV
                        </Button>
                    )}
                </DialogContent>
            </Dialog>

            <Dialog open={later !== null} onOpenChange={(open) => !open && setLater(null)}>
                <DialogContent className="max-w-md">
                    <DialogTitle>Here’s your joining information</DialogTitle>
                    <DialogDescription>Send this link to the people you want to meet with. Save it so you can use it later too.</DialogDescription>
                    <div className="bg-muted flex items-center gap-2 rounded-md p-2 pl-3 text-sm">
                        <span className="min-w-0 flex-1 truncate">{later}</span>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Copy meeting link"
                            title={copied ? 'Copied' : 'Copy meeting link'}
                            onClick={() => later && void navigator.clipboard?.writeText(later).then(() => setCopied(true))}
                        >
                            <Copy />
                        </Button>
                    </div>
                    {copied && <p className="text-muted-foreground text-xs">Copied.</p>}
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
