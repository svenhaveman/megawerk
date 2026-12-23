<?php

namespace Tests\Feature\Calendar;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Calendars together: what colleagues may see, guests and their answers, and finding a time. */
class CalendarSharingTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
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

    /** @return array<int, string> */
    private function seen(User $as, string $start = '2026-11-01T00:00:00Z', string $end = '2026-11-30T00:00:00Z'): array
    {
        return collect($this->actingAs($as->fresh())->getJson('/calendar/events?'.http_build_query(['start' => $start, 'end' => $end]))->json('events'))
            ->map(fn ($event) => $event['title'].' ('.$event['role'].($event['response'] ? ', '.$event['response'] : '').')')->all();
    }

    public function test_colleagues_see_only_when_you_are_busy_unless_you_share_more(): void
    {
        $this->event($this->ada, ['title' => 'Dentist', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z']);
        $this->event($this->ada, ['title' => 'Therapy', 'visibility' => 'private', 'start' => '2026-11-11T09:00:00Z', 'end' => '2026-11-11T10:00:00Z']);
        $this->event($this->ada, ['title' => 'Lunch break', 'busy' => false, 'start' => '2026-11-12T12:00:00Z', 'end' => '2026-11-12T13:00:00Z']);

        $this->actingAs($this->grace->fresh())->postJson('/calendar/subscriptions', ['user_id' => $this->ada->id])->assertCreated();
        $this->assertSame(['Busy (free_busy)', 'Busy (free_busy)'], $this->seen($this->grace), 'free time and every title stay hidden');
        $dentist = collect($this->getJson('/calendar/events?start=2026-11-10T00:00:00Z&end=2026-11-11T00:00:00Z')->json('events'))->sole();
        $this->getJson("/calendar/events/{$dentist['id']}")->assertJsonPath('title', 'Busy')->assertJsonPath('can_edit', false);

        // Ada shares all details with the organization: titles show, a private event still doesn't.
        $calendar = Calendars::primary($this->ada->fresh());
        $this->actingAs($this->ada->fresh())->putJson("/calendar/calendars/{$calendar->id}/sharing", ['org_access' => 'reader', 'people' => []])->assertOk();
        $this->assertSame(['Dentist (reader)', 'Busy (reader)', 'Lunch break (reader)'], $this->seen($this->grace));

        // And lets Grace make changes.
        $this->actingAs($this->ada->fresh())->putJson("/calendar/calendars/{$calendar->id}/sharing", ['org_access' => 'free_busy', 'people' => [['id' => $this->grace->id, 'role' => 'writer']]])
            ->assertJsonPath('people.0.role', 'writer');
        $this->assertSame(['Dentist (writer)', 'Therapy (writer)', 'Lunch break (writer)'], $this->seen($this->grace));
        $this->actingAs($this->grace->fresh())->patchJson("/calendar/events/{$dentist['id']}", ['title' => 'Dentist (moved)'])->assertOk();

        // Hidden from the organization altogether: nobody new can add it.
        $this->actingAs($this->ada->fresh())->putJson("/calendar/calendars/{$calendar->id}/sharing", ['org_access' => null, 'people' => []]);
        $this->assertSame([], $this->seen($this->grace));
        $bob = User::factory()->create();
        $this->ada->currentOrganization->addMember($bob, OrganizationRole::Member);
        $this->actingAs($bob->fresh())->postJson('/calendar/subscriptions', ['user_id' => $this->ada->id])->assertForbidden();
    }

    public function test_a_guest_address_someone_merely_claims_does_not_put_the_event_in_their_calendar(): void
    {
        // Mallory signed up with the address, but never proved it's hers.
        $mallory = User::factory()->unverified()->create(['email' => 'cfo@partner.example']);
        Organization::factory()->create()->addMember($mallory, OrganizationRole::Owner);

        $id = $this->event($this->ada, ['title' => 'Acquisition talks', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z', 'guests' => [['email' => 'cfo@partner.example']]]);

        $this->assertSame([], $this->seen($mallory));
        $this->actingAs($mallory->fresh())->getJson("/calendar/events/{$id}")->assertNotFound();
        $this->assertDatabaseHas('calendar_attendees', ['email' => 'cfo@partner.example', 'user_id' => null]);
    }

    public function test_guests_see_the_event_in_their_calendar_and_answer(): void
    {
        $id = $this->event($this->ada, [
            'title' => 'Planning', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z', 'rrule' => 'FREQ=WEEKLY;COUNT=3',
            'guests' => [['email' => 'grace@acme.example'], ['email' => 'alan@elsewhere.example', 'name' => 'Alan']],
        ]);
        $this->assertSame(['Planning (guest, needs_action)', 'Planning (guest, needs_action)', 'Planning (guest, needs_action)'], $this->seen($this->grace));
        $this->actingAs($this->grace->fresh())->getJson("/calendar/events/{$id}")->assertJsonPath('can_edit', false)->assertJsonPath('my_response', 'needs_action')
            ->assertJsonPath('organizer.name', 'Ada');
        $this->patchJson("/calendar/events/{$id}", ['title' => 'Mine'])->assertForbidden();

        // Ada moves one meeting; its guests come with it.
        $this->actingAs($this->ada->fresh())->patchJson("/calendar/events/{$id}", ['scope' => 'this', 'occurrence' => '2026-11-17T09:00:00Z', 'start' => '2026-11-18T09:00:00Z', 'end' => '2026-11-18T10:00:00Z'])->assertOk();

        $this->actingAs($this->grace->fresh())->postJson("/calendar/events/{$id}/respond", ['response' => 'accepted'])->assertOk();
        $this->assertSame(['Planning (guest, accepted)', 'Planning (guest, accepted)', 'Planning (guest, accepted)'], $this->seen($this->grace), 'the answer covers the moved one too');
        $this->actingAs($this->ada->fresh())->getJson("/calendar/events/{$id}")->assertJsonPath('attendees', [
            ['email' => 'ada@acme.example', 'name' => 'Ada', 'response' => 'accepted', 'optional' => false, 'organizer' => true],
            ['email' => 'alan@elsewhere.example', 'name' => 'Alan', 'response' => 'needs_action', 'optional' => false, 'organizer' => false],
            ['email' => 'grace@acme.example', 'name' => 'Grace', 'response' => 'accepted', 'optional' => false, 'organizer' => false],
        ]);

        $this->actingAs($this->grace->fresh())->postJson("/calendar/events/{$id}/respond", ['response' => 'declined']);
        $this->assertSame([], $this->seen($this->grace), 'declined events leave your calendar');

        // Taken off the guest list: gone.
        $this->actingAs($this->ada->fresh())->patchJson("/calendar/events/{$id}", ['guests' => [['email' => 'alan@elsewhere.example']]])->assertOk();
        $this->actingAs($this->grace->fresh())->postJson("/calendar/events/{$id}/respond", ['response' => 'accepted'])->assertNotFound();
    }

    public function test_find_a_time_shows_when_colleagues_are_busy(): void
    {
        $this->event($this->ada, ['title' => 'Standup', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T09:15:00Z', 'rrule' => 'FREQ=DAILY;COUNT=5']);
        $this->event($this->ada, ['title' => 'Away', 'busy' => false, 'start' => '2026-11-10T12:00:00Z', 'end' => '2026-11-10T13:00:00Z']);

        $this->actingAs($this->grace->fresh())->getJson('/calendar/free-busy?'.http_build_query(['emails' => ['ada@acme.example'], 'start' => '2026-11-10T00:00:00Z', 'end' => '2026-11-12T00:00:00Z']))
            ->assertJsonPath('busy', ['ada@acme.example' => [
                ['start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T09:15:00Z'],
                ['start' => '2026-11-11T09:00:00Z', 'end' => '2026-11-11T09:15:00Z'],
            ]]);
        $this->getJson('/calendar/people?q=ad')->assertJsonPath('people.0.email', 'ada@acme.example');
    }

    public function test_find_a_time_shows_where_colleagues_work_that_day_only_if_they_share_their_calendar(): void
    {
        $this->actingAs($this->ada->fresh())->putJson('/calendar/settings', ['working_hours' => null, 'default_reminders' => [], 'working_locations' => ['2' => ['type' => 'home']]])->assertOk();
        $this->putJson('/calendar/working-locations/2026-11-11', ['type' => 'other', 'label' => 'Rotterdam'])->assertOk();
        $ask = fn (string $day) => $this->actingAs($this->grace->fresh())->getJson('/calendar/free-busy?'.http_build_query(['emails' => ['ada@acme.example', 'grace@acme.example'], 'start' => "{$day}T00:00:00Z", 'end' => "{$day}T23:59:00Z", 'day' => $day]));

        $ask('2026-11-10')->assertJsonPath('locations', ['ada@acme.example' => ['type' => 'home', 'label' => null], 'grace@acme.example' => null]);
        $this->assertSame(['type' => 'other', 'label' => 'Rotterdam'], $ask('2026-11-11')->json('locations')['ada@acme.example']);

        $calendar = Calendars::primary($this->ada->fresh());
        $this->actingAs($this->ada->fresh())->putJson("/calendar/calendars/{$calendar->id}/sharing", ['org_access' => null, 'people' => []])->assertOk();
        $hidden = $ask('2026-11-10');
        $this->assertNull($hidden->json('busy')['ada@acme.example']);
        $this->assertArrayNotHasKey('ada@acme.example', $hidden->json('locations'));
    }

    public function test_the_page_lists_colleagues_calendars_you_added(): void
    {
        $this->actingAs($this->grace->fresh())->postJson('/calendar/subscriptions', ['user_id' => $this->ada->id]);
        $this->get('/calendar')->assertInertia(fn (Assert $page) => $page->has('calendars', 2)->where('calendars.1.name', 'Ada')->where('calendars.1.role', 'free_busy'));
        $this->deleteJson('/calendar/subscriptions/'.Calendars::primary($this->ada->fresh())->id)->assertOk();
        $this->get('/calendar')->assertInertia(fn (Assert $page) => $page->has('calendars', 1));
    }
}
