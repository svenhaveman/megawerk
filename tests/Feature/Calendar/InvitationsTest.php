<?php

namespace Tests\Feature\Calendar;

use App\Enums\OrganizationRole;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Calendar\ICalendar;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\OutboundMail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Tests\TestCase;

/** Invitations by email: .ics files going out and coming in, and answers both ways. */
class InvitationsTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.mail.domain' => 'acme.test', 'megawerk.mail.inbound_secret' => 'inbound-test-secret']);
        Mail::fake();
        Storage::fake(config('drive.disk'));
        $acme = Organization::factory()->create();
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@gmail.example']);
        $this->grace = User::factory()->create(['name' => 'Grace', 'email' => 'grace@gmail.example']);
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
        Mailboxes::for($this->ada->fresh());
        Mailboxes::for($this->grace->fresh());
    }

    private function invite(array $guests, array $extra = []): CalendarEvent
    {
        $id = $this->actingAs($this->ada->fresh())->postJson('/calendar/events', [
            'calendar_id' => Calendars::primary($this->ada->fresh())->id, 'timezone' => 'Europe/Amsterdam', 'title' => 'Kick-off',
            'start' => '2026-11-10T10:00:00+01:00', 'end' => '2026-11-10T11:00:00+01:00', 'location' => 'Room 1', 'guests' => $guests, ...$extra,
        ])->assertCreated()->json('id');

        return CalendarEvent::find($id);
    }

    private function inbound(string $to, string $ics, string $from = 'Alan <alan@partner.example>', string $subject = 'Invitation'): void
    {
        $raw = "From: {$from}\r\nTo: {$to}\r\nSubject: {$subject}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=b\r\n\r\n"
            ."--b\r\nContent-Type: text/plain\r\n\r\nYou're invited\r\n--b\r\nContent-Type: text/calendar; method=REQUEST; charset=UTF-8\r\n\r\n{$ics}\r\n--b--\r\n";
        $this->call('POST', '/internal/mail/inbound?to[]='.$to, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $raw)->assertOk();
    }

    public function test_a_series_travels_as_icalendar_with_its_changed_and_cancelled_occurrences(): void
    {
        $event = $this->invite([['email' => 'alan@partner.example', 'name' => 'Alan', 'optional' => true]], ['rrule' => 'FREQ=WEEKLY;COUNT=4']);
        $this->patchJson("/calendar/events/{$event->id}", ['scope' => 'this', 'occurrence' => '2026-11-17T09:00:00Z', 'start' => '2026-11-18T09:00:00Z', 'end' => '2026-11-18T10:00:00Z']);
        $this->deleteJson("/calendar/events/{$event->id}", ['scope' => 'this', 'occurrence' => '2026-11-24T09:00:00Z']);

        $parsed = ICalendar::parse(ICalendar::build($event->fresh(), 'REQUEST', 'ada@acme.test', 'Ada'));
        $this->assertSame('REQUEST', $parsed['method']);
        [$series, $moved] = $parsed['events'];
        $this->assertSame(['Kick-off', 'Room 1', 'FREQ=WEEKLY;COUNT=4', 'Europe/Amsterdam', '2026-11-10T09:00:00Z'], [$series['title'], $series['location'], $series['rrule'], $series['timezone'], $series['start']->toIso8601ZuluString()]);
        $this->assertSame(['2026-11-24T09:00:00Z'], $series['exdates']);
        $this->assertSame(['ada@acme.test', 'Ada'], [$series['organizer']['email'], $series['organizer']['name']]);
        $this->assertSame(['email' => 'alan@partner.example', 'name' => 'Alan', 'response' => 'needs_action', 'optional' => true], collect($series['attendees'])->firstWhere('email', 'alan@partner.example'));
        $this->assertSame(['2026-11-17T09:00:00Z', '2026-11-18T09:00:00Z'], [$moved['recurrence_id']->toIso8601ZuluString(), $moved['start']->toIso8601ZuluString()]);
    }

    public function test_guests_are_invited_by_email_and_colleagues_get_a_card_in_mail(): void
    {
        $event = $this->invite([['email' => 'alan@partner.example'], ['email' => Mailboxes::for($this->grace->fresh())->address]]);

        Mail::assertSent(OutboundMail::class, fn (OutboundMail $mail) => $mail->hasTo('alan@partner.example')
            && str_starts_with($mail->message->subject, 'Invitation: Kick-off @ Tue 10 Nov 2026 10:00 – 11:00')
            && $mail->message->attachments->contains(fn ($file) => $file->name === 'invite.ics' && $file->mime_type === 'text/calendar'));
        $this->assertSame(0, Mailboxes::for($this->ada->fresh())->messages()->count(), 'invitations don’t fill the organizer’s Sent');

        // Grace's copy arrived in MegaWerk Mail, and points at the same event (no duplicate in her calendar).
        $mail = Mailboxes::for($this->grace->fresh())->messages()->sole();
        $card = $this->actingAs($this->grace->fresh())->getJson("/mail/threads/{$mail->thread_id}")->json('messages.0.invitation');
        $this->assertSame(['Kick-off', $event->id, 'needs_action'], [$card['title'], $card['event_id'], $card['response']]);
        $this->assertSame(1, CalendarEvent::count());

        // Changing the time tells every guest; cancelling too.
        $this->actingAs($this->ada->fresh())->patchJson("/calendar/events/{$event->id}", ['start' => '2026-11-10T14:00:00+01:00', 'end' => '2026-11-10T15:00:00+01:00']);
        Mail::assertSent(OutboundMail::class, fn (OutboundMail $mail) => $mail->hasTo('alan@partner.example') && str_starts_with($mail->message->subject, 'Updated invitation: Kick-off'));
        $this->deleteJson("/calendar/events/{$event->id}");
        Mail::assertSent(OutboundMail::class, fn (OutboundMail $mail) => $mail->hasTo('alan@partner.example') && str_starts_with($mail->message->subject, 'Cancelled event: Kick-off'));
    }

    public function test_guests_without_an_account_answer_from_the_email(): void
    {
        $event = $this->invite([['email' => 'alan@partner.example']]);
        $attendee = CalendarAttendee::where('email', 'alan@partner.example')->sole();
        $link = URL::signedRoute('calendar.invitations.show', ['attendee' => $attendee->id, 'response' => 'accepted']);

        $this->get($link)->assertOk()->assertSee('Kick-off')->assertSee('Going, alan@partner.example?');
        $this->assertSame('needs_action', $attendee->fresh()->response, 'opening the link answers nothing');
        $this->post(URL::signedRoute('calendar.invitations.answer', ['attendee' => $attendee->id]), ['response' => 'accepted'])->assertOk()->assertSee('You’re going.');
        $this->assertSame('accepted', $attendee->fresh()->response);
        $this->get(str_replace('accepted', 'declined', $link))->assertForbidden();
        $this->post(route('calendar.invitations.answer', ['attendee' => $attendee->id]), ['response' => 'declined'])->assertForbidden();
        $this->actingAs($this->ada->fresh())->getJson("/calendar/events/{$event->id}")->assertJsonPath('attendees.1.response', 'accepted');
    }

    public function test_invitations_from_elsewhere_land_in_the_calendar_and_answers_go_back(): void
    {
        $address = Mailboxes::for($this->grace->fresh())->address;
        $ics = fn (int $sequence, string $start, string $method = 'REQUEST') => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Partner//EN\r\nMETHOD:{$method}\r\nBEGIN:VEVENT\r\nUID:launch-42@partner.example\r\nSEQUENCE:{$sequence}\r\nDTSTAMP:20261101T120000Z\r\n"
            ."DTSTART:{$start}\r\nDTEND:20261112T170000Z\r\nSUMMARY:Product launch\r\nLOCATION:Berlin\r\nORGANIZER;CN=Alan:mailto:alan@partner.example\r\n"
            ."ATTENDEE;CN=Grace;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:{$address}\r\nEND:VEVENT\r\nEND:VCALENDAR";

        $this->inbound($address, $ics(0, '20261112T150000Z'));
        $event = CalendarEvent::where('uid', 'launch-42@partner.example')->sole();
        $this->assertSame(['Product launch', 'Berlin', '2026-11-12T15:00:00Z', Calendars::primary($this->grace->fresh())->id], [$event->title, $event->location, $event->starts_at->toIso8601ZuluString(), $event->calendar_id]);

        $this->actingAs($this->grace->fresh())->postJson("/calendar/events/{$event->id}/respond", ['response' => 'accepted'])->assertOk();
        Mail::assertSent(OutboundMail::class, fn (OutboundMail $mail) => $mail->hasTo('alan@partner.example') && str_starts_with($mail->message->subject, 'Accepted: Product launch')
            && $mail->message->attachments->contains('name', 'reply.ics'));

        // A later version moves it; Grace's answer stays. A cancellation takes it away.
        $this->inbound($address, $ics(1, '20261112T160000Z'));
        $this->assertSame(['2026-11-12T16:00:00Z', 'accepted'], [$event->fresh()->starts_at->toIso8601ZuluString(), $event->attendees()->where('user_id', $this->grace->id)->value('response')]);
        $this->inbound($address, $ics(0, '20261112T090000Z'));
        $this->assertSame('2026-11-12T16:00:00Z', $event->fresh()->starts_at->toIso8601ZuluString(), 'an older version changes nothing');
        $this->inbound($address, $ics(2, '20261112T160000Z', 'CANCEL'));
        $this->assertNull($event->fresh());
    }

    public function test_answers_from_other_calendar_apps_update_the_guest_list(): void
    {
        $event = $this->invite([['email' => 'alan@partner.example']]);
        $reply = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Outlook//EN\r\nMETHOD:REPLY\r\nBEGIN:VEVENT\r\nUID:{$event->uid}\r\nDTSTAMP:20261101T120000Z\r\nDTSTART:20261110T090000Z\r\n"
            .'ORGANIZER:mailto:'.Mailboxes::for($this->ada->fresh())->address."\r\nATTENDEE;PARTSTAT=DECLINED:mailto:alan@partner.example\r\nEND:VEVENT\r\nEND:VCALENDAR";
        $this->inbound(Mailboxes::for($this->ada->fresh())->address, $reply, 'alan@partner.example', 'Declined: Kick-off');

        $this->assertSame('declined', CalendarAttendee::where('email', 'alan@partner.example')->value('response'));
    }
}
