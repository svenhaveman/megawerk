<?php

namespace App\Http\Controllers\Calendar;

use App\Http\Controllers\Controller;
use App\Models\BookingPage;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Notifications\Notice;
use App\Support\Calendar\BookingSlots;
use App\Support\Calendar\EventWriter;
use App\Support\Calendar\Invitations;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\URL;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * A booking page as people outside see it: free times, a short form, and a confirmation with the
 * invitation by email. No account needed; a signed link in the confirmation cancels.
 */
class PublicBookingController extends Controller
{
    public function show(string $slug): Response
    {
        $page = $this->page($slug);

        return Inertia::render('booking/show', [
            'page' => [
                ...$page->only('title', 'description', 'duration', 'timezone', 'location', 'max_days'),
                'slug' => $page->slug,
                'owner' => $page->owner->name,
            ],
        ]);
    }

    public function slots(Request $request, string $slug): JsonResponse
    {
        $page = $this->page($slug);
        $from = CarbonImmutable::parse((string) $request->query('from', now()->toIso8601String()))->utc();

        return response()->json(['days' => BookingSlots::between($page, $from, $from->addDays(14))]);
    }

    public function book(Request $request, string $slug, EventWriter $writer, Invitations $invitations): Response
    {
        $page = $this->page($slug);
        $data = $request->validate([
            'start' => ['required', 'date'],
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email:rfc', 'max:255'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);
        $start = CarbonImmutable::parse($data['start'])->utc();

        // One booking at a time per page, so two people can't take the same time.
        $event = Cache::lock("booking-page:{$page->id}", 10)->block(5, function () use ($page, $start, $data, $writer) {
            if (! BookingSlots::isAvailable($page, $start)) {
                throw ValidationException::withMessages(['start' => 'That time was just taken. Please choose another.']);
            }
            $owner = $page->owner->setRelation('currentOrganization', $page->organization)->forceFill(['current_organization_id' => $page->organization_id]);
            $event = $writer->create($page->calendar, $owner, [
                'title' => "{$page->title} ({$data['name']})",
                'description' => trim(($data['notes'] ?? '')."\n\nBooked by {$data['name']} <{$data['email']}> through “{$page->title}”."),
                'location' => $page->location,
                'start' => $start->toIso8601ZuluString(),
                'end' => $start->addMinutes($page->duration)->toIso8601ZuluString(),
                'timezone' => $page->timezone,
                'busy' => true,
                'guests' => [['email' => $data['email'], 'name' => $data['name']]],
            ]);
            $event->update(['booking_page_id' => $page->id]);
            $event->attendees()->where('email', strtolower($data['email']))->update(['response' => 'accepted']);

            return $event;
        });
        $invitations->send($event);
        $page->owner->notify(new Notice('booked', "{$data['name']} booked “{$page->title}”", self::dayIn($event), 'calendar', $start->setTimezone($page->timezone)->isoFormat('dddd D MMMM, HH:mm'), $data['name']));

        return $this->confirmation($page, $event->attendees()->where('email', strtolower($data['email']))->firstOrFail());
    }

    private static function dayIn(CalendarEvent $event): string
    {
        return route('calendar.index', ['date' => $event->starts_at->setTimezone($event->timezone ?: 'UTC')->toDateString()]);
    }

    /** The cancellation page: a button, since link scanners open links. */
    public function cancelShow(string $slug, CalendarAttendee $attendee): Response
    {
        return $this->confirmation($this->booked($slug, $attendee), $attendee);
    }

    public function cancel(string $slug, CalendarAttendee $attendee, Invitations $invitations): Response
    {
        $page = $this->booked($slug, $attendee);
        $event = CalendarEvent::findOrFail($attendee->event_id);
        if ($event->status !== 'cancelled') {
            $invitations->send($event, 'CANCEL');
            $event->update(['status' => 'cancelled']);
            $page->owner->notify(new Notice('booking_cancelled', "{$attendee->name} cancelled “{$page->title}”", self::dayIn($event), 'calendar', $event->starts_at->setTimezone($page->timezone)->isoFormat('dddd D MMMM, HH:mm'), $attendee->name));
        }

        return $this->confirmation($page, $attendee);
    }

    private function booked(string $slug, CalendarAttendee $attendee): BookingPage
    {
        $page = $this->page($slug, active: false);
        abort_unless(CalendarEvent::whereKey($attendee->event_id)->where('booking_page_id', $page->id)->exists() && ! $attendee->organizer, 404);

        return $page;
    }

    private function confirmation(BookingPage $page, CalendarAttendee $attendee): Response
    {
        $event = CalendarEvent::findOrFail($attendee->event_id);
        $cancelled = $event->status === 'cancelled';

        return Inertia::render('booking/confirmed', [
            'page' => [...$page->only('title', 'timezone', 'location'), 'owner' => $page->owner->name, 'slug' => $page->slug],
            'booking' => ['start' => $event->starts_at->toIso8601ZuluString(), 'end' => $event->ends_at->toIso8601ZuluString(), 'email' => $attendee->email, 'cancelled' => $cancelled],
            // To come back to (this page) and to cancel from it, signed for this booking.
            'manageUrl' => URL::signedRoute('booking.cancel.show', ['slug' => $page->slug, 'attendee' => $attendee->id]),
            'cancelUrl' => $cancelled ? null : URL::signedRoute('booking.cancel', ['slug' => $page->slug, 'attendee' => $attendee->id]),
        ]);
    }

    private function page(string $slug, bool $active = true): BookingPage
    {
        $page = BookingPage::where('slug', $slug)->with('owner', 'calendar', 'organization')->firstOrFail();
        abort_if($active && ! $page->active, 404);

        return $page;
    }
}
