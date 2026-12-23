<?php

namespace Tests\Feature\Calendar;

use App\Enums\OrganizationRole;
use App\Mail\CalendarReminderMail;
use App\Models\CalendarAttendee;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Reminders, working hours, and out of office. */
class RemindersTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $acme = Organization::factory()->create();
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@acme.example']);
        $this->grace = User::factory()->create(['name' => 'Grace', 'email' => 'grace@acme.example']);
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
    }

    private function event(User $as, array $data): string
    {
        return $this->actingAs($as->fresh())->postJson('/calendar/events', ['calendar_id' => Calendars::primary($as->fresh())->id, 'timezone' => 'UTC', ...$data])->assertCreated()->json('id');
    }

    public function test_invitations_while_out_of_office_are_declined(): void
    {
        $this->event($this->grace, ['title' => 'Holiday', 'kind' => 'out_of_office', 'auto_decline' => true, 'decline_message' => 'Back on the 13th',
            'all_day' => true, 'start' => '2026-11-10', 'end' => '2026-11-13', 'busy' => true]);

        $during = $this->event($this->ada, ['title' => 'Review', 'start' => '2026-11-11T10:00:00Z', 'end' => '2026-11-11T11:00:00Z', 'guests' => [['email' => 'grace@acme.example']]]);
        $after = $this->event($this->ada, ['title' => 'Retro', 'start' => '2026-11-13T10:00:00Z', 'end' => '2026-11-13T11:00:00Z', 'guests' => [['email' => 'grace@acme.example']]]);

        $this->assertSame('declined', CalendarAttendee::where('event_id', $during)->where('email', 'grace@acme.example')->value('response'));
        $this->assertSame('needs_action', CalendarAttendee::where('event_id', $after)->where('email', 'grace@acme.example')->value('response'));
        $this->actingAs($this->grace->fresh())->getJson('/calendar/events?start=2026-11-09T00:00:00Z&end=2026-11-16T00:00:00Z')
            ->assertJsonPath('events.0.kind', 'out_of_office')->assertJsonCount(2, 'events');
    }

    public function test_settings_keep_working_hours_and_default_reminders(): void
    {
        $this->actingAs($this->ada->fresh())->putJson('/calendar/settings', [
            'working_hours' => ['days' => [1, 2, 3, 4], 'start' => '08:30', 'end' => '16:00'],
            'default_reminders' => [['minutes' => 30, 'method' => 'email']],
        ])->assertOk()->assertJsonPath('working_hours.end', '16:00');
        $this->putJson('/calendar/settings', ['working_hours' => ['days' => [1], 'start' => '17:00', 'end' => '09:00'], 'default_reminders' => []])->assertJsonValidationErrors('working_hours.end');

        $this->get('/calendar')->assertInertia(fn (Assert $page) => $page->where('settings.working_hours.days', [1, 2, 3, 4])->where('settings.default_reminders.0.minutes', 30));
    }

    /** The browser asks for the next 24 hours' reminders and shows each when it's due. */
    public function test_pop_up_reminders_are_listed_when_due(): void
    {
        $this->travelTo('2026-11-10T08:00:00Z');
        $this->event($this->ada, ['title' => 'Standup', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T09:15:00Z', 'rrule' => 'FREQ=DAILY', 'reminders' => [['minutes' => 10, 'method' => 'popup']]]);
        $this->event($this->ada, ['title' => 'Quiet', 'start' => '2026-11-10T12:00:00Z', 'end' => '2026-11-10T13:00:00Z', 'reminders' => [['minutes' => 10, 'method' => 'email']]]);

        $this->getJson('/calendar/reminders')->assertJsonPath('reminders', [
            ['key' => collect($this->getJson('/calendar/events?start=2026-11-10T00:00:00Z&end=2026-11-11T00:00:00Z')->json('events'))->firstWhere('title', 'Standup')['key'].':10',
                'title' => 'Standup', 'start' => '2026-11-10T09:00:00Z', 'at' => '2026-11-10T08:50:00Z', 'location' => null, 'meeting_code' => null],
        ]);
    }

    public function test_email_reminders_go_once_when_due(): void
    {
        $this->travelTo('2026-11-10T08:00:00Z');
        $this->event($this->ada, ['title' => 'Dentist', 'start' => '2026-11-10T10:00:00Z', 'end' => '2026-11-10T11:00:00Z', 'reminders' => [['minutes' => 60, 'method' => 'email']]]);

        $this->artisan('calendar:remind');
        Mail::assertNothingSent();

        $this->travelTo('2026-11-10T09:00:30Z');
        $this->artisan('calendar:remind');
        $this->artisan('calendar:remind');
        Mail::assertSent(CalendarReminderMail::class, 1);
        Mail::assertSent(CalendarReminderMail::class, fn ($mail) => $mail->hasTo('ada@acme.example') && $mail->event->title === 'Dentist');
    }

    public function test_working_location_per_weekday_and_per_day(): void
    {
        $this->actingAs($this->ada->fresh())->putJson('/calendar/settings', [
            'working_hours' => null, 'default_reminders' => [],
            'working_locations' => ['1' => ['type' => 'office'], '2' => ['type' => 'home'], '5' => ['type' => 'other', 'label' => 'Rotterdam']],
        ])->assertOk();
        // Settings saved without them keep them.
        $this->putJson('/calendar/settings', ['working_hours' => null, 'default_reminders' => []])->assertOk()->assertJsonPath('working_locations.1.type', 'office');

        // 9 November 2026 is a Monday; Tuesday works from home, but this Tuesday from the office, and Friday off.
        $this->putJson('/calendar/working-locations/2026-11-10', ['type' => 'office'])->assertOk();
        $this->putJson('/calendar/working-locations/2026-11-13', ['type' => 'none'])->assertOk();
        $days = collect($this->getJson('/calendar/working-locations?start=2026-11-09&end=2026-11-15')->json('locations'))->keyBy('date');

        $this->assertSame(['office', 'office', 'none'], [$days['2026-11-09']['type'], $days['2026-11-10']['type'], $days['2026-11-13']['type']]);
        $this->assertTrue($days['2026-11-10']['changed']);
        $this->assertFalse($days->has('2026-11-11'));

        // Back to the usual place; the next Friday is in Rotterdam.
        $this->putJson('/calendar/working-locations/2026-11-10', ['type' => 'usual'])->assertJsonPath('locations.0.type', 'home');
        $this->getJson('/calendar/working-locations?start=2026-11-20&end=2026-11-20')->assertJsonPath('locations.0.label', 'Rotterdam');
        $this->putJson('/calendar/working-locations/2026-02-30', ['type' => 'home'])->assertNotFound();
    }
}
