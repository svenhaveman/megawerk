<?php

namespace Tests\Feature\Calendar;

use App\Enums\OrganizationRole;
use App\Models\CalendarEvent;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class CalendarTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    protected function setUp(): void
    {
        parent::setUp();
        $this->ada = User::factory()->create(['name' => 'Ada']);
        Organization::factory()->create()->addMember($this->ada, OrganizationRole::Owner);
        $this->actingAs($this->ada->fresh());
    }

    private function create(array $data): string
    {
        return $this->postJson('/calendar/events', ['calendar_id' => Calendars::primary($this->ada->fresh())->id, 'timezone' => 'Europe/Amsterdam', ...$data])
            ->assertCreated()->json('id');
    }

    /** @return array<int, string> "title start" for each occurrence in the range */
    private function between(string $start, string $end): array
    {
        return collect($this->getJson('/calendar/events?'.http_build_query(['start' => $start, 'end' => $end]))->assertOk()->json('events'))
            ->map(fn ($event) => $event['title'].' '.$event['start'])->all();
    }

    public function test_everyone_gets_a_primary_calendar(): void
    {
        $this->get('/calendar')->assertInertia(fn (Assert $page) => $page->component('calendar/index')
            ->has('calendars', 1)->where('calendars.0.name', 'Ada')->where('calendars.0.is_primary', true)->where('calendars.0.role', 'owner'));
    }

    public function test_events_show_in_the_ranges_they_overlap(): void
    {
        $this->create(['title' => 'Lunch', 'start' => '2026-11-10T12:00:00+01:00', 'end' => '2026-11-10T13:00:00+01:00']);
        $this->create(['title' => 'Trip', 'all_day' => true, 'start' => '2026-11-12', 'end' => '2026-11-15']);

        $this->assertSame(['Lunch 2026-11-10T11:00:00Z', 'Trip 2026-11-12T00:00:00Z'], $this->between('2026-11-09T00:00:00Z', '2026-11-16T00:00:00Z'));
        $this->assertSame(['Trip 2026-11-12T00:00:00Z'], $this->between('2026-11-14T00:00:00Z', '2026-11-15T00:00:00Z'), 'the last day of a three-day trip');
        $this->assertSame([], $this->between('2026-11-15T00:00:00Z', '2026-11-16T00:00:00Z'), 'all-day ends are exclusive');
    }

    public function test_a_weekly_meeting_keeps_its_local_time_across_daylight_saving(): void
    {
        $this->create(['title' => 'Standup', 'start' => '2026-03-23T09:00:00+01:00', 'end' => '2026-03-23T09:15:00+01:00', 'rrule' => 'FREQ=WEEKLY;BYDAY=MO']);

        $this->assertSame(['Standup 2026-03-23T08:00:00Z', 'Standup 2026-03-30T07:00:00Z', 'Standup 2026-04-06T07:00:00Z'], $this->between('2026-03-20T00:00:00Z', '2026-04-10T00:00:00Z'));
        $this->assertCount(4, $this->between('2026-06-01T00:00:00Z', '2026-06-29T00:00:00Z'), 'a series without an end goes on');
    }

    public function test_a_series_with_a_count_ends_and_is_found_by_its_end(): void
    {
        $id = $this->create(['title' => 'Course', 'start' => '2026-11-02T18:00:00Z', 'end' => '2026-11-02T20:00:00Z', 'rrule' => 'FREQ=DAILY;COUNT=3']);
        $this->assertSame('2026-11-04T20:00:00Z', CalendarEvent::find($id)->until_at->toIso8601ZuluString());
        $this->assertCount(3, $this->between('2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z'));
        $this->assertSame([], $this->between('2026-11-05T00:00:00Z', '2026-11-30T00:00:00Z'));
        $this->postJson('/calendar/events', ['calendar_id' => CalendarEvent::find($id)->calendar_id, 'start' => '2026-11-02T18:00:00Z', 'end' => '2026-11-02T19:00:00Z', 'rrule' => 'FREQ=SOMETIMES'])->assertJsonValidationErrors('rrule');
    }

    public function test_one_occurrence_can_be_changed_or_cancelled_on_its_own(): void
    {
        $id = $this->create(['title' => 'Standup', 'start' => '2026-11-02T09:00:00Z', 'end' => '2026-11-02T09:15:00Z', 'rrule' => 'FREQ=DAILY;COUNT=4']);

        $this->patchJson("/calendar/events/{$id}", ['scope' => 'this', 'occurrence' => '2026-11-03T09:00:00Z', 'title' => 'Standup (late)', 'start' => '2026-11-03T11:00:00Z', 'end' => '2026-11-03T11:15:00Z'])->assertOk();
        $this->deleteJson("/calendar/events/{$id}", ['scope' => 'this', 'occurrence' => '2026-11-04T09:00:00Z'])->assertOk();

        $this->assertSame(['Standup 2026-11-02T09:00:00Z', 'Standup (late) 2026-11-03T11:00:00Z', 'Standup 2026-11-05T09:00:00Z'], $this->between('2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'));

        // Changing the changed occurrence again edits it, not the series.
        $override = CalendarEvent::whereNotNull('series_id')->sole();
        $this->patchJson("/calendar/events/{$override->id}", ['scope' => 'this', 'title' => 'Standup (moved)'])->assertOk();
        $this->assertContains('Standup (moved) 2026-11-03T11:00:00Z', $this->between('2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'));
        // Cancelling it leaves a gap where it was.
        $this->deleteJson("/calendar/events/{$override->id}", ['scope' => 'this'])->assertOk();
        $this->assertSame(['Standup 2026-11-02T09:00:00Z', 'Standup 2026-11-05T09:00:00Z'], $this->between('2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'));
    }

    public function test_this_and_following_splits_the_series_and_all_events_moves_it(): void
    {
        $id = $this->create(['title' => 'Gym', 'start' => '2026-11-02T07:00:00Z', 'end' => '2026-11-02T08:00:00Z', 'rrule' => 'FREQ=DAILY;COUNT=5']);

        $this->patchJson("/calendar/events/{$id}", ['scope' => 'following', 'occurrence' => '2026-11-04T07:00:00Z', 'title' => 'Swim'])->assertOk();
        $this->assertSame(['Gym 2026-11-02T07:00:00Z', 'Gym 2026-11-03T07:00:00Z', 'Swim 2026-11-04T07:00:00Z', 'Swim 2026-11-05T07:00:00Z', 'Swim 2026-11-06T07:00:00Z'],
            $this->between('2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'));

        // All events: dragging one occurrence an hour later moves every one of them.
        $this->patchJson("/calendar/events/{$id}", ['scope' => 'all', 'occurrence' => '2026-11-03T07:00:00Z', 'start' => '2026-11-03T08:00:00Z', 'end' => '2026-11-03T09:00:00Z'])->assertOk();
        $this->assertSame(['Gym 2026-11-02T08:00:00Z', 'Gym 2026-11-03T08:00:00Z'], array_slice($this->between('2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'), 0, 2));

        $this->deleteJson("/calendar/events/{$id}", ['scope' => 'following', 'occurrence' => '2026-11-03T08:00:00Z'])->assertOk();
        $this->assertSame(['Gym 2026-11-02T08:00:00Z', 'Swim 2026-11-04T07:00:00Z'], array_slice($this->between('2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'), 0, 2));
        $this->deleteJson("/calendar/events/{$id}", ['scope' => 'all'])->assertOk();
        $this->assertCount(3, $this->between('2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'));
    }

    public function test_birthdays_repeat_every_year_on_their_date(): void
    {
        $this->create(['title' => 'Ada’s birthday', 'all_day' => true, 'start' => '2026-12-10', 'end' => '2026-12-11', 'rrule' => 'FREQ=YEARLY']);
        $this->assertSame(['Ada’s birthday 2030-12-10T00:00:00Z'], $this->between('2030-12-01T00:00:00Z', '2030-12-31T00:00:00Z'));
    }

    public function test_calendars_are_yours_unless_shared(): void
    {
        $id = $this->create(['title' => 'Private', 'start' => '2026-11-10T12:00:00Z', 'end' => '2026-11-10T13:00:00Z']);
        $other = $this->postJson('/calendar/calendars', ['name' => 'Running', 'color' => '#33b679'])->assertCreated()->json('id');
        $this->patchJson("/calendar/calendars/{$other}", ['name' => 'Running club'])->assertJsonPath('name', 'Running club');
        $this->deleteJson('/calendar/calendars/'.Calendars::primary($this->ada)->id)->assertUnprocessable();

        $bob = User::factory()->create();
        Organization::factory()->create()->addMember($bob, OrganizationRole::Owner);
        $this->actingAs($bob->fresh());
        $this->getJson("/calendar/events/{$id}")->assertNotFound();
        $this->patchJson("/calendar/events/{$id}", ['title' => 'Mine now'])->assertForbidden();
        $this->deleteJson("/calendar/calendars/{$other}")->assertNotFound();
        $this->assertSame([], $this->between('2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z'));
        $this->postJson('/calendar/events', ['calendar_id' => $other, 'start' => '2026-11-10T12:00:00Z', 'end' => '2026-11-10T13:00:00Z'])->assertForbidden();
    }
}
