<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\TaskList;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** One search for everything: files and what's in documents, mail, events, contacts and tasks; only your own. */
class SearchTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $acme = Organization::factory()->create();
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
    }

    private function search(User $as, string $query): array
    {
        $results = [];
        $this->actingAs($as->fresh())->get('/search?q='.urlencode($query))->assertOk()
            ->assertInertia(function (Assert $page) use (&$results) {
                $results = $page->toArray()['props']['results'];
            });

        return collect($results)->map(fn ($found) => array_column($found, 'title'))->all();
    }

    private function mail(User $to, string $subject, string $text): void
    {
        Mailboxes::for($to->fresh())->messages()->create([
            'thread_id' => (string) Str::ulid(), 'message_id' => Str::uuid().'@example.test', 'from_name' => 'Bank', 'from_email' => 'bank@example.test',
            'to' => [], 'cc' => [], 'bcc' => [], 'subject' => $subject, 'snippet' => $text, 'text' => $text, 'labels' => ['INBOX'], 'sent_at' => now(),
        ]);
    }

    public function test_it_finds_things_in_every_app(): void
    {
        $this->actingAs($this->ada->fresh());
        $this->post('/docs');
        $doc = DriveItem::where('type', 'document')->firstOrFail();
        $this->putJson("/docs/{$doc->id}/content", ['version' => 0, 'content' => ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'The '], ['type' => 'text', 'text' => 'Zephyr', 'marks' => [['type' => 'bold']]], ['type' => 'text', 'text' => ' launch is in May.']]],
        ]]])->assertSuccessful();
        DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'zephyr-logo.png']);
        $this->mail($this->ada, 'Your Zephyr account', 'Welcome aboard.');
        $this->postJson('/calendar/events', ['calendar_id' => Calendars::primary($this->ada->fresh())->id, 'timezone' => 'UTC', 'title' => 'Zephyr kick-off', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z'])->assertCreated();
        $this->postJson('/contacts', ['given_name' => 'Zoe', 'company' => 'Zephyr Ltd'])->assertCreated();
        $this->postJson('/tasks', ['task_list_id' => TaskList::defaultFor($this->ada->fresh())->id, 'title' => 'Book Zephyr venue'])->assertCreated();

        $results = $this->search($this->ada, 'zephyr');

        $this->assertEqualsCanonicalizing(['zephyr-logo.png', 'Untitled document'], $results['drive']);
        $this->assertSame(['Your Zephyr account'], $results['mail']);
        $this->assertSame(['Zephyr kick-off'], $results['calendar']);
        $this->assertSame(['Zoe'], $results['contacts']);
        $this->assertSame(['Book Zephyr venue'], $results['tasks']);
        // Words across runs of differently formatted text are found as typed.
        $this->assertNotEmpty($this->search($this->ada, 'the zephyr launch')['drive']);
    }

    public function test_it_finds_only_your_own_things(): void
    {
        $this->actingAs($this->ada->fresh());
        DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'secret plans.pdf']);
        $this->mail($this->ada, 'secret offer', 'For Ada only.');
        $this->postJson('/tasks', ['task_list_id' => TaskList::defaultFor($this->ada->fresh())->id, 'title' => 'secret task'])->assertCreated();
        $this->postJson('/contacts', ['given_name' => 'Secret Sam'])->assertCreated();
        // Ada's calendar shows free/busy to the organization, and her private event stays hidden from those who can see details.
        $this->postJson('/calendar/events', ['calendar_id' => Calendars::primary($this->ada->fresh())->id, 'timezone' => 'UTC', 'title' => 'secret meeting', 'visibility' => 'private', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z'])->assertCreated();

        $this->assertSame([[], [], [], [], []], array_values($this->search($this->grace, 'secret')));
        $this->assertCount(1, $this->search($this->ada, 'secret')['calendar']);

        // With all details shared, Grace finds Ada's events, but a private one stays private.
        $calendar = Calendars::primary($this->ada->fresh());
        $this->actingAs($this->ada->fresh())->putJson("/calendar/calendars/{$calendar->id}/sharing", ['org_access' => null, 'people' => [['id' => $this->grace->id, 'role' => 'reader']]])->assertOk();
        $this->postJson('/calendar/events', ['calendar_id' => $calendar->id, 'timezone' => 'UTC', 'title' => 'secret party', 'start' => '2026-11-11T09:00:00Z', 'end' => '2026-11-11T10:00:00Z'])->assertCreated();
        $this->assertSame(['secret party'], $this->search($this->grace, 'secret')['calendar']);
    }
}
