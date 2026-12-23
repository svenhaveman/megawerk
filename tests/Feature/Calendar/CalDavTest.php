<?php

namespace Tests\Feature\Calendar;

use App\Enums\OrganizationRole;
use App\Models\CalendarEvent;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\OutboundMail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** CalDAV for calendar apps: what an iPhone, macOS Calendar, Thunderbird or DAVx⁵ does. */
class CalDavTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private string $address;

    private string $password;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.mail.domain' => 'acme.test']);
        Mail::fake();
        Storage::fake(config('drive.disk'));
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@gmail.example']);
        Organization::factory()->create()->addMember($this->ada, OrganizationRole::Owner);
        $this->address = Mailboxes::for($this->ada->fresh())->address;
        [, $this->password] = AppPasswords::issue($this->ada, 'iPhone');
    }

    private function dav(string $method, string $path, string $body = '', array $headers = [], ?string $password = null): TestResponse
    {
        $server = ['HTTP_AUTHORIZATION' => 'Basic '.base64_encode($this->address.':'.($password ?? $this->password)), 'CONTENT_TYPE' => 'application/xml; charset=utf-8'];
        foreach ($headers as $name => $value) {
            $server['HTTP_'.strtoupper(str_replace('-', '_', $name))] = $value;
        }

        return $this->call($method, $path, [], [], [], $server, $body);
    }

    private function ics(string $uid, string $summary, string $extra = ''): string
    {
        return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Apple Inc.//iOS 18//EN\r\nBEGIN:VEVENT\r\nUID:{$uid}\r\nDTSTAMP:20261101T100000Z\r\n"
            ."DTSTART;TZID=Europe/Amsterdam:20261110T090000\r\nDTEND;TZID=Europe/Amsterdam:20261110T100000\r\nSUMMARY:{$summary}\r\n{$extra}END:VEVENT\r\nEND:VCALENDAR\r\n";
    }

    public function test_apps_find_the_calendars_and_sign_in_with_an_app_password(): void
    {
        $this->get('/.well-known/caldav')->assertRedirect('/dav/');
        $this->dav('PROPFIND', '/dav/', '', ['Depth' => '0'], 'wrong password')->assertStatus(401)->assertHeader('WWW-Authenticate');

        $principal = $this->dav('PROPFIND', '/dav/', '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>', ['Depth' => '0']);
        $principal->assertStatus(207);
        $this->assertStringContainsString("/dav/principals/{$this->address}/", $principal->getContent());

        $home = $this->dav('PROPFIND', "/dav/calendars/{$this->address}/", '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/"><d:prop><d:displayname/><cs:getctag/></d:prop></d:propfind>', ['Depth' => '1']);
        $home->assertStatus(207);
        $this->assertStringContainsString('<d:displayname>Ada</d:displayname>', $home->getContent());
    }

    public function test_events_made_in_an_app_are_saved_and_read_back(): void
    {
        $calendar = Calendars::primary($this->ada->fresh())->id;
        $path = "/dav/calendars/{$this->address}/{$calendar}/ABC-123.ics";
        $this->dav('PUT', $path, $this->ics('ABC-123', 'Standup', "RRULE:FREQ=DAILY;COUNT=3\r\n"), ['Content-Type' => 'text/calendar'])->assertStatus(201)->assertHeader('ETag');

        $event = CalendarEvent::where('uid', 'ABC-123')->sole();
        $this->assertSame(['Standup', 'FREQ=DAILY;COUNT=3', '2026-11-10T08:00:00Z', 'Europe/Amsterdam', 'ABC-123.ics'], [$event->title, $event->rrule, $event->starts_at->toIso8601ZuluString(), $event->timezone, $event->dav_uri]);

        $read = $this->dav('GET', $path);
        $read->assertOk();
        $this->assertStringContainsString('SUMMARY:Standup', $read->getContent());
        $this->assertStringContainsString('RRULE:FREQ=DAILY;COUNT=3', $read->getContent());

        // Changing one occurrence in the app: the file now holds the series and that occurrence.
        $changed = str_replace("END:VCALENDAR\r\n", '', $this->ics('ABC-123', 'Standup', "RRULE:FREQ=DAILY;COUNT=3\r\n"))
            ."BEGIN:VEVENT\r\nUID:ABC-123\r\nRECURRENCE-ID;TZID=Europe/Amsterdam:20261111T090000\r\nDTSTAMP:20261101T100000Z\r\nDTSTART;TZID=Europe/Amsterdam:20261111T140000\r\nDTEND;TZID=Europe/Amsterdam:20261111T150000\r\nSUMMARY:Standup (afternoon)\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        $this->dav('PUT', $path, $changed, ['Content-Type' => 'text/calendar'])->assertStatus(204);
        $titles = collect($this->actingAs($this->ada->fresh())->getJson('/calendar/events?start=2026-11-09T00:00:00Z&end=2026-11-14T00:00:00Z')->json('events'))->pluck('title')->all();
        $this->assertSame(['Standup', 'Standup (afternoon)', 'Standup'], $titles);

        $listing = $this->dav('REPORT', "/dav/calendars/{$this->address}/{$calendar}/", '<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter></c:calendar-query>', ['Depth' => '1']);
        $listing->assertStatus(207);
        $this->assertStringContainsString('ABC-123.ics', $listing->getContent());

        $this->dav('DELETE', $path)->assertStatus(204);
        $this->assertSame(0, CalendarEvent::count());
    }

    public function test_guests_added_in_an_app_are_invited_by_megawerk(): void
    {
        $calendar = Calendars::primary($this->ada->fresh())->id;
        $guests = "ORGANIZER;CN=Ada:mailto:{$this->address}\r\nATTENDEE;CN=Alan;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:alan@partner.example\r\n";
        $this->dav('PUT', "/dav/calendars/{$this->address}/{$calendar}/meet.ics", $this->ics('meet-1', 'Meeting', $guests), ['Content-Type' => 'text/calendar'])->assertStatus(201);

        $this->assertSame($this->ada->id, CalendarEvent::where('uid', 'meet-1')->value('organizer_id'));
        Mail::assertSent(OutboundMail::class, fn (OutboundMail $mail) => $mail->hasTo('alan@partner.example') && str_starts_with($mail->message->subject, 'Invitation: Meeting'));
    }

    public function test_other_peoples_calendars_are_out_of_reach(): void
    {
        $grace = User::factory()->create();
        $this->ada->currentOrganization->addMember($grace, OrganizationRole::Member);
        $theirs = Calendars::primary($grace->fresh())->id;

        $this->dav('PUT', "/dav/calendars/{$this->address}/{$theirs}/x.ics", $this->ics('x', 'Sneaky'), ['Content-Type' => 'text/calendar'])->assertStatus(404);
        $this->dav('PROPFIND', '/dav/calendars/someone@acme.test/', '', ['Depth' => '1'])->assertNotFound();
        $this->assertSame(0, CalendarEvent::count());
    }
}
