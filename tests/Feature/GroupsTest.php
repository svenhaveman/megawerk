<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\DriveItem;
use App\Models\Group;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** Groups: an address that reaches everyone in it, and sharing with all its members as they come and go. */
class GroupsTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private User $alan;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        config(['megawerk.mail.domain' => 'megawerk.test']);
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $this->alan = User::factory()->create(['name' => 'Alan']);
        $this->acme = Organization::factory()->create(['name' => 'Acme']);
        foreach ([[$this->ada, OrganizationRole::Owner], [$this->grace, OrganizationRole::Member], [$this->alan, OrganizationRole::Member]] as [$user, $role]) {
            $this->acme->addMember($user, $role);
        }
    }

    private function group(array $members): Group
    {
        $this->actingAs($this->ada->fresh())->post('/admin/groups', ['name' => 'Sales', 'address' => 'sales'])->assertRedirect();
        $group = Group::sole();
        $this->put("/admin/groups/{$group->id}/members", ['members' => array_map(fn (User $user) => $user->id, $members)])->assertRedirect();

        return $group->fresh();
    }

    public function test_mail_to_a_group_reaches_each_member(): void
    {
        $group = $this->group([$this->grace, $this->alan]);
        $this->assertStringStartsWith('sales@', $group->address);

        $this->actingAs($this->ada->fresh())->postJson('/mail/send', ['to' => [['email' => $group->address]], 'subject' => 'Targets', 'html' => '<p>Hi team</p>'])->assertCreated();

        foreach ([$this->grace, $this->alan] as $member) {
            $this->assertSame(1, Mailboxes::for($member->fresh())->messages()->where('subject', 'Targets')->count());
        }
        // The address is taken now.
        $this->post('/admin/groups', ['name' => 'Other', 'address' => 'sales'])->assertSessionHasErrors('address');
    }

    public function test_sharing_with_a_group_follows_who_is_in_it(): void
    {
        $group = $this->group([$this->grace]);
        $file = DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'plan.txt']);

        $this->actingAs($this->ada->fresh())->postJson("/drive/items/{$file->id}/sharing/people", ['email' => 'Sales', 'role' => 'editor'])
            ->assertOk()->assertJsonPath('groups.0.name', 'Sales')->assertJsonCount(0, 'people');
        $this->assertTrue($this->grace->can('update', $file));
        $this->assertFalse($this->alan->can('view', $file));

        // Joining gives access; leaving takes it, unless it was shared with them themselves.
        $this->put("/admin/groups/{$group->id}/members", ['members' => [$this->alan->id]]);
        $this->assertTrue($this->alan->fresh()->can('view', $file));
        $this->assertFalse($this->grace->fresh()->can('view', $file));

        $this->postJson("/drive/items/{$file->id}/sharing/people", ['email' => $this->alan->email, 'role' => 'viewer']);
        $this->delete("/admin/groups/{$group->id}");
        $this->assertTrue($this->alan->fresh()->can('view', $file));

        $this->actingAs($this->grace->fresh())->get('/admin/groups')->assertForbidden();
    }
}
