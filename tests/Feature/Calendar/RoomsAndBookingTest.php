<?php

namespace Tests\Feature\Calendar;

use App\Enums\OrganizationRole;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Models\CalendarResource;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\OutboundMail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Rooms booked with events, and booking pages people outside use to pick a free time. */
class RoomsAndBookingTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.mail.domain' => 'acme.test']);
        Mail::fake();
        Storage::fake(config('drive.disk'));
        $this->acme = Organization::factory()->create();
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->grace, OrganizationRole::Member);
    }

    private function event(User $as, array $data): CalendarEvent
    {
        $id = $this->actingAs($as->fresh())->postJson('/calendar/events', ['calendar_id' => Calendars::primary($as->fresh())->id, 'timezone' => 'UTC', 'title' => 'Meeting', ...$data])->assertCreated()->json('id');

        return CalendarEvent::find($id);
    }

    public function test_admins_manage_rooms_and_members_only_see_them(): void
    {
        $this->actingAs($this->ada->fresh())->post('/admin/rooms', ['name' => 'Board room', 'kind' => 'room', 'capacity' => 12, 'building' => 'HQ', 'features' => ['Screen']])->assertRedirect();
        $room = CalendarResource::sole();
        $this->get('/admin/rooms')->assertInertia(fn (Assert $page) => $page->component('settings/rooms')->where('canManage', true)->where('rooms.0.capacity', 12));

        $this->actingAs($this->grace->fresh())->get('/admin/rooms')->assertInertia(fn (Assert $page) => $page->where('canManage', false)->has('rooms', 1));
        $this->post('/admin/rooms', ['name' => 'Mine', 'kind' => 'room'])->assertForbidden();
        $this->patch("/admin/rooms/{$room->id}", ['name' => 'X', 'kind' => 'room'])->assertForbidden();

        $other = Organization::factory()->create();
        $stranger = User::factory()->create();
        $other->addMember($stranger, OrganizationRole::Owner);
        $this->actingAs($stranger->fresh())->delete("/admin/rooms/{$room->id}")->assertNotFound();
    }

    public function test_a_room_accepts_when_free_and_declines_when_taken_also_for_repeating_events(): void
    {
        $room = CalendarResource::create(['organization_id' => $this->acme->id, 'name' => 'Board room', 'kind' => 'room']);
        $first = $this->event($this->ada, ['start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z', 'rooms' => [$room->id]]);
        $this->getJson("/calendar/events/{$first->id}")->assertJsonPath('rooms.0.response', 'accepted');

        // Grace wants it at an overlapping time: declined. Later the same day: accepted.
        $clash = $this->event($this->grace, ['start' => '2026-11-10T09:30:00Z', 'end' => '2026-11-10T10:30:00Z', 'rooms' => [$room->id]]);
        $this->assertSame('declined', $clash->resources()->first()->pivot->response);
        $this->getJson('/calendar/rooms?start=2026-11-10T09:15:00Z&end=2026-11-10T09:45:00Z')->assertJsonPath('rooms.0.free', false);
        $this->getJson("/calendar/rooms?start=2026-11-10T09:15:00Z&end=2026-11-10T09:45:00Z&event={$first->id}")->assertJsonPath('rooms.0.free', true);

        // A weekly series whose third week hits a booking is declined; moving Ada's meeting away frees the room.
        $this->event($this->ada, ['start' => '2026-11-24T14:00:00Z', 'end' => '2026-11-24T15:00:00Z', 'rooms' => [$room->id], 'title' => 'One-off']);
        $weekly = $this->event($this->grace, ['start' => '2026-11-10T14:00:00Z', 'end' => '2026-11-10T15:00:00Z', 'rrule' => 'FREQ=WEEKLY;COUNT=5', 'rooms' => [$room->id]]);
        $this->assertSame('declined', $weekly->resources()->first()->pivot->response);

        $this->actingAs($this->ada->fresh())->patchJson("/calendar/events/{$first->id}", ['start' => '2026-11-10T12:00:00Z', 'end' => '2026-11-10T13:00:00Z'])->assertOk();
        $this->actingAs($this->grace->fresh())->patchJson("/calendar/events/{$clash->id}", ['rooms' => []]);
        $this->patchJson("/calendar/events/{$clash->id}", ['rooms' => [$room->id]]);
        $this->assertSame('accepted', $clash->resources()->first()->pivot->response, 'free again once the first meeting moved');

        $busy = $this->getJson("/calendar/rooms/{$room->id}?start=2026-11-01T00:00:00Z&end=2026-11-30T00:00:00Z")->json('busy');
        $this->assertSame(['2026-11-10T09:30:00Z', '2026-11-10T12:00:00Z', '2026-11-24T14:00:00Z'], array_column($busy, 'start'), 'declined bookings don’t hold the room');
    }

    public function test_room_calendars_show_bookings_with_titles_except_private_ones(): void
    {
        $board = CalendarResource::create(['organization_id' => $this->acme->id, 'name' => 'Board room', 'kind' => 'room']);
        $small = CalendarResource::create(['organization_id' => $this->acme->id, 'name' => 'Small room', 'kind' => 'room']);
        $elsewhere = CalendarResource::create(['organization_id' => Organization::factory()->create()->id, 'name' => 'Not ours', 'kind' => 'room']);
        $this->event($this->ada, ['title' => 'Strategy', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z', 'rooms' => [$board->id]]);
        $this->event($this->ada, ['title' => 'Salary talk', 'visibility' => 'private', 'start' => '2026-11-11T09:00:00Z', 'end' => '2026-11-11T10:00:00Z', 'rooms' => [$board->id]]);

        $rooms = $this->actingAs($this->grace->fresh())->getJson('/calendar/rooms/bookings?'.http_build_query(['rooms' => [$board->id, $small->id, $elsewhere->id], 'start' => '2026-11-09T00:00:00Z', 'end' => '2026-11-16T00:00:00Z']))
            ->assertOk()->json('rooms');
        $this->assertSame(['Board room', 'Small room'], array_column($rooms, 'name'), 'only rooms of your own organization');
        $this->assertSame(['Strategy', 'Booked'], array_column($rooms[0]['bookings'], 'title'));
        $this->assertSame([], $rooms[1]['bookings']);
        $this->assertSame('Booked', $this->getJson("/calendar/rooms/{$board->id}?start=2026-11-11T00:00:00Z&end=2026-11-12T00:00:00Z")->json('busy.0.title'));
    }

    private function bookingPage(array $extra = []): array
    {
        return $this->actingAs($this->ada->fresh())->postJson('/calendar/booking-pages', [
            'calendar_id' => Calendars::primary($this->ada->fresh())->id,
            'title' => 'Intro call',
            'duration' => 30,
            'availability' => ['1' => [['09:00', '11:00']], '2' => [['09:00', '10:00']]],
            'timezone' => 'Europe/Amsterdam',
            'min_notice' => 60,
            'max_days' => 30,
            ...$extra,
        ])->assertCreated()->json();
    }

    public function test_a_booking_page_offers_free_times_and_books_them_into_the_calendar(): void
    {
        $this->travelTo('2026-11-08T12:00:00Z'); // a Sunday
        Mailboxes::for($this->ada->fresh());
        $page = $this->bookingPage(['buffer_after' => 30]);
        $slug = basename($page['url']);
        // Ada is busy Monday 9:30–10:00 (Amsterdam = UTC+1).
        $this->event($this->ada, ['start' => '2026-11-09T08:30:00Z', 'end' => '2026-11-09T09:00:00Z', 'title' => 'Standup']);

        auth()->logout();
        $this->get("/book/{$slug}")->assertInertia(fn (Assert $view) => $view->component('booking/show')->where('page.title', 'Intro call')->where('page.owner', 'Ada'));
        $days = $this->getJson("/book/{$slug}/slots?from=2026-11-08T12:00:00Z")->json('days');
        // 9:00 is followed by a 30-minute buffer that runs into the standup; 9:30 is the standup.
        $this->assertSame(['2026-11-09T09:00:00Z', '2026-11-09T09:30:00Z'], $days[0]['slots']);
        $this->assertSame(['2026-11-10T08:00:00Z', '2026-11-10T08:30:00Z'], $days[1]['slots']);
        $this->assertSame('2026-11-16', $days[2]['date']);

        $this->post("/book/{$slug}", ['start' => '2026-11-09T09:00:00Z', 'name' => 'Alan', 'email' => 'alan@partner.example', 'notes' => 'About the pilot'])
            ->assertInertia(fn (Assert $view) => $view->component('booking/confirmed')->where('booking.cancelled', false)->has('cancelUrl'));
        $event = CalendarEvent::where('title', 'Intro call (Alan)')->sole();
        $this->assertSame(['2026-11-09T09:00:00Z', 'accepted'], [$event->starts_at->toIso8601ZuluString(), $event->attendees()->where('email', 'alan@partner.example')->value('response')]);
        $this->assertStringContainsString('About the pilot', $event->description);
        Mail::assertSent(OutboundMail::class, fn (OutboundMail $mail) => $mail->hasTo('alan@partner.example'));
        $this->assertSame('Alan booked “Intro call”', $this->ada->notifications()->sole()->data['title']);

        // That time is gone, a time outside the hours was never there, and a second person gets a fresh list.
        $this->post("/book/{$slug}", ['start' => '2026-11-09T09:00:00Z', 'name' => 'Bob', 'email' => 'bob@partner.example'])->assertSessionHasErrors('start');
        $this->post("/book/{$slug}", ['start' => '2026-11-09T15:00:00Z', 'name' => 'Bob', 'email' => 'bob@partner.example'])->assertSessionHasErrors('start');
        $this->assertNotContains('2026-11-09T09:00:00Z', $this->getJson("/book/{$slug}/slots?from=2026-11-08T12:00:00Z")->json('days.0.slots'));

        // The guest cancels from the signed link; the time is free again.
        $attendee = CalendarAttendee::where('email', 'alan@partner.example')->sole();
        $this->post(URL::signedRoute('booking.cancel', ['slug' => $slug, 'attendee' => $attendee->id]))->assertInertia(fn (Assert $view) => $view->where('booking.cancelled', true));
        $this->assertSame('cancelled', $event->fresh()->status);
        $this->post(route('booking.cancel', ['slug' => $slug, 'attendee' => $attendee->id]))->assertForbidden();
        $this->assertContains('2026-11-09T09:00:00Z', $this->getJson("/book/{$slug}/slots?from=2026-11-08T12:00:00Z")->json('days.0.slots'));
    }

    public function test_booking_pages_belong_to_their_owner_and_can_be_switched_off(): void
    {
        $this->travelTo('2026-11-08T12:00:00Z');
        $page = $this->bookingPage(['max_per_day' => 1]);
        $slug = basename($page['url']);
        $this->actingAs($this->grace->fresh())->patchJson("/calendar/booking-pages/{$page['id']}", ['title' => 'Mine'])->assertNotFound();
        $this->postJson('/calendar/booking-pages', ['calendar_id' => Calendars::primary($this->ada->fresh())->id, 'title' => 'X', 'duration' => 30, 'availability' => ['1' => [['09:00', '10:00']]], 'timezone' => 'UTC'])->assertForbidden();
        $this->actingAs($this->ada->fresh())->postJson('/calendar/booking-pages', [...$page, 'availability' => ['1' => [['11:00', '09:00']]]])->assertJsonValidationErrors('availability');

        auth()->logout();
        $this->post("/book/{$slug}", ['start' => '2026-11-09T08:00:00Z', 'name' => 'Alan', 'email' => 'alan@partner.example'])->assertOk();
        $this->assertSame('2026-11-10', $this->getJson("/book/{$slug}/slots?from=2026-11-08T12:00:00Z")->json('days.0.date'), 'one booking per day');

        $this->actingAs($this->ada->fresh())->patchJson("/calendar/booking-pages/{$page['id']}", [...$page, 'active' => false])->assertOk();
        auth()->logout();
        $this->get("/book/{$slug}")->assertNotFound();
    }
}
