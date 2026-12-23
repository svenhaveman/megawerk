import { Button } from '@/components/ui/button';
import { Head, Link, router } from '@inertiajs/react';
import { CalendarCheck, CalendarX, MapPin } from 'lucide-react';
import { useState } from 'react';

interface Props {
    page: { slug: string; title: string; timezone: string; location: string | null; owner: string };
    booking: { start: string; end: string; email: string; cancelled: boolean };
    manageUrl: string;
    cancelUrl: string | null;
}

const when = (start: string, end: string) =>
    `${new Date(start).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${new Date(start).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}–${new Date(end).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;

/** After booking (or opening the link to it later): the time, and a way to cancel. */
export default function BookingConfirmed({ page, booking, manageUrl, cancelUrl }: Props) {
    const [busy, setBusy] = useState(false);
    return (
        <div className="bg-muted/40 min-h-svh px-4 py-10">
            <Head title={booking.cancelled ? 'Booking cancelled' : 'Booked'} />
            <div className="bg-background mx-auto max-w-lg space-y-4 rounded-2xl border p-8 text-center shadow-sm">
                {booking.cancelled ? (
                    <CalendarX className="text-muted-foreground mx-auto size-10" />
                ) : (
                    <CalendarCheck className="text-primary mx-auto size-10" />
                )}
                <h1 className="text-2xl font-semibold">{booking.cancelled ? 'Your booking is cancelled' : 'You’re booked'}</h1>
                <p>
                    {page.title} with {page.owner}
                </p>
                <p className="font-medium">{when(booking.start, booking.end)}</p>
                {page.location && (
                    <p className="text-muted-foreground flex items-center justify-center gap-2 text-sm">
                        <MapPin className="size-4" /> {page.location}
                    </p>
                )}
                {!booking.cancelled && (
                    <p className="text-muted-foreground text-sm">
                        An invitation is on its way to {booking.email}. Keep{' '}
                        <a className="text-primary underline" href={manageUrl}>
                            this page’s link
                        </a>{' '}
                        to cancel later.
                    </p>
                )}
                <div className="flex justify-center gap-2 pt-2">
                    {cancelUrl && (
                        <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                                if (!confirm('Cancel this booking?')) return;
                                setBusy(true);
                                router.post(cancelUrl, {}, { onFinish: () => setBusy(false) });
                            }}
                        >
                            Cancel booking
                        </Button>
                    )}
                    <Button asChild variant={booking.cancelled ? 'default' : 'ghost'}>
                        <Link href={route('booking.show', page.slug)}>Book {booking.cancelled ? 'a new time' : 'another time'}</Link>
                    </Button>
                </div>
            </div>
        </div>
    );
}
