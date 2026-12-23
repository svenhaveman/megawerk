<?php

namespace Tests\Feature\Calendar;

use App\Enums\OrganizationRole;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Mail\SafeFetch;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Calendars in and out: .ics export and import, the secret address, and subscribed feeds. */
class CalendarFeedsTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    protected function setUp(): void
    {
        parent::setUp();
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@acme.example']);
        Organization::factory()->create()->addMember($this->ada, OrganizationRole::Owner);
        $this->actingAs($this->ada->fresh());
        $this->app->instance(SafeFetch::class, new class extends SafeFetch
        {
            protected function resolve(string $host): array
            {
                return ['holidays.example' => ['93.184.216.34']][$host] ?? [];
            }
        });
    }

    private function ics(string ...$events): string
    {
        return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Test//EN\r\n".implode('', array_map(fn ($event) => "BEGIN:VEVENT\r\n{$event}END:VEVENT\r\n", $events))."END:VCALENDAR\r\n";
    }

    public function test_a_calendar_exports_and_imports_as_ics(): void
    {
        $calendar = Calendars::primary($this->ada->fresh());
        $this->postJson('/calendar/events', ['calendar_id' => $calendar->id, 'title' => 'Board meeting', 'timezone' => 'Europe/Amsterdam', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z', 'rrule' => 'FREQ=MONTHLY;COUNT=6']);

        $export = $this->get("/calendar/calendars/{$calendar->id}/export")->assertOk()->assertHeader('Content-Type', 'text/calendar; charset=utf-8');
        $this->assertStringContainsString('SUMMARY:Board meeting', $export->getContent());
        $this->assertStringContainsString('X-WR-CALNAME:Ada', $export->getContent());

        // Someone else is listed as a guest in the file: they're kept as a name, not put in their calendar.
        $grace = User::factory()->create(['email' => 'grace@acme.example']);
        $file = $this->ics(
            "UID:trip-1\r\nDTSTART;VALUE=DATE:20261201\r\nDTEND;VALUE=DATE:20261204\r\nSUMMARY:Conference\r\nATTENDEE;CN=Grace:mailto:grace@acme.example\r\n",
            "UID:dinner-2\r\nDTSTART:20261202T180000Z\r\nDTEND:20261202T200000Z\r\nSUMMARY:Dinner\r\n",
        );
        $this->post("/calendar/calendars/{$calendar->id}/import", ['file' => UploadedFile::fake()->createWithContent('events.ics', $file)])->assertJsonPath('imported', 2);
        $this->assertSame(['Board meeting', 'Conference', 'Dinner'], CalendarEvent::orderBy('title')->pluck('title')->all());
        $this->assertNull(CalendarAttendee::where('email', 'grace@acme.example')->value('user_id'));
        $this->assertNull(CalendarAttendee::where('user_id', $grace->id)->first());
    }

    public function test_the_secret_address_shows_the_calendar_until_it_is_reset(): void
    {
        $calendar = Calendars::primary($this->ada->fresh());
        $this->postJson('/calendar/events', ['calendar_id' => $calendar->id, 'title' => 'Dentist', 'timezone' => 'UTC', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z']);
        $url = $this->getJson("/calendar/calendars/{$calendar->id}/feed")->json('url');

        auth()->logout();
        $this->get($url)->assertOk()->assertSee('SUMMARY:Dentist', false);

        $this->actingAs($this->ada->fresh());
        $reset = $this->postJson("/calendar/calendars/{$calendar->id}/feed")->json('url');
        $this->assertNotSame($url, $reset);
        $this->get($url)->assertNotFound();
        $this->deleteJson("/calendar/calendars/{$calendar->id}/feed");
        $this->get($reset)->assertNotFound();
    }

    public function test_subscribed_feeds_stay_in_step_and_are_read_only(): void
    {
        $holidays = fn (string ...$events) => Http::response($this->ics(...$events), 200, ['Content-Type' => 'text/calendar']);
        Http::fakeSequence('holidays.example/*')
            ->pushResponse($holidays("UID:xmas\r\nDTSTART;VALUE=DATE:20261225\r\nDTEND;VALUE=DATE:20261226\r\nSUMMARY:Christmas\r\n", "UID:ny\r\nDTSTART;VALUE=DATE:20270101\r\nDTEND;VALUE=DATE:20270102\r\nSUMMARY:New Year\r\n"))
            ->pushResponse($holidays("UID:xmas\r\nDTSTART;VALUE=DATE:20261225\r\nDTEND;VALUE=DATE:20261227\r\nSUMMARY:Christmas\r\n"));

        $id = $this->postJson('/calendar/subscriptions/url', ['url' => 'webcal://holidays.example/nl.ics', 'name' => 'Holidays'])->assertCreated()->assertJsonPath('events', 2)->json('id');
        $this->assertSame(['Christmas', 'New Year'], CalendarEvent::where('calendar_id', $id)->orderBy('starts_at')->pluck('title')->all());
        $this->postJson('/calendar/events', ['calendar_id' => $id, 'title' => 'Mine', 'start' => '2026-12-26T09:00:00Z', 'end' => '2026-12-26T10:00:00Z'])->assertForbidden();

        $this->travel(2)->hours();
        $this->artisan('calendar:sync-feeds');
        $this->assertSame(['Christmas'], CalendarEvent::where('calendar_id', $id)->pluck('title')->all());
        $this->assertSame('2026-12-27T00:00:00Z', CalendarEvent::where('calendar_id', $id)->value('ends_at')->toIso8601ZuluString());

        $this->postJson('/calendar/subscriptions/url', ['url' => 'https://192.168.1.10/internal.ics'])->assertJsonValidationErrors('url');
        $this->postJson('/calendar/subscriptions/url', ['url' => 'file:///etc/passwd'])->assertJsonValidationErrors('url');
    }
}
