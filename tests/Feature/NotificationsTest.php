<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** The bell: shared with you, mentions and comments, invitations from colleagues; read and unread. */
class NotificationsTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $acme = Organization::factory()->create();
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
    }

    private function titles(User $user): array
    {
        return collect($this->actingAs($user->fresh())->getJson('/notifications')->assertOk()->json('notifications'))->pluck('title')->all();
    }

    public function test_sharing_commenting_and_inviting_notify_colleagues(): void
    {
        $this->actingAs($this->ada->fresh())->post('/docs', ['name' => 'Plan']);
        $doc = DriveItem::where('type', 'document')->sole();
        $doc->update(['name' => 'Plan']);
        $this->postJson("/drive/items/{$doc->id}/sharing/people", ['email' => $this->grace->email, 'role' => 'commenter'])->assertOk();

        // Grace comments: Ada, the owner, hears about it; mentioning Ada says so.
        $this->actingAs($this->grace->fresh())->postJson("/docs/{$doc->id}/comments", [
            'body' => 'Looks good', 'anchor' => ['exact' => 'the plan', 'prefix' => '', 'suffix' => ''], 'mentions' => [$this->ada->id],
        ])->assertCreated();

        $this->travel(1)->minute();
        $this->actingAs($this->ada->fresh())->postJson('/calendar/events', [
            'calendar_id' => Calendars::primary($this->ada->fresh())->id, 'timezone' => 'UTC', 'title' => 'Review',
            'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z', 'guests' => [['email' => $this->grace->email]],
        ])->assertCreated();

        $this->assertSame(['Ada invited you to “Review”', 'Ada shared “Plan” with you'], $this->titles($this->grace));
        $this->assertSame(['Grace mentioned you in “Plan”'], $this->titles($this->ada));
        $this->assertSame(2, $this->actingAs($this->grace->fresh())->getJson('/notifications')->json('unread'));
    }

    public function test_notifications_are_marked_read(): void
    {
        $file = DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'a.txt']);
        $other = DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'b.txt']);
        $this->actingAs($this->ada->fresh());
        $this->postJson("/drive/items/{$file->id}/sharing/people", ['email' => $this->grace->email, 'role' => 'viewer']);
        $this->postJson("/drive/items/{$other->id}/sharing/people", ['email' => $this->grace->email, 'role' => 'viewer']);

        $this->actingAs($this->grace->fresh());
        $first = $this->getJson('/notifications')->json('notifications.0.id');
        $this->postJson('/notifications/read', ['ids' => [$first]])->assertJson(['unread' => 1]);
        $this->postJson('/notifications/read')->assertJson(['unread' => 0]);
        // Nobody else's notifications are touched, or seen.
        $this->assertSame([], $this->titles($this->ada));
    }
}
