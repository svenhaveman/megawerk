<?php

namespace Tests\Feature\Organization;

use App\Enums\OrganizationRole;
use App\Mail\InvitationMail;
use App\Models\Invitation;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class InvitationTest extends TestCase
{
    use RefreshDatabase;

    private Organization $organization;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create();
        $this->organization = Organization::factory()->create();
        $this->organization->addMember($this->owner, OrganizationRole::Owner);
    }

    public function test_admins_invite_by_email_and_see_the_link_once(): void
    {
        Mail::fake();

        $this->actingAs($this->owner)
            ->post('/admin/organization/invitations', ['email' => 'new@example.com', 'role' => 'member'])
            ->assertSessionHas('invitationUrl');

        Mail::assertSent(InvitationMail::class, fn (InvitationMail $mail) => $mail->hasTo('new@example.com'));
        $this->assertDatabaseHas('invitations', ['email' => 'new@example.com', 'organization_id' => $this->organization->id]);
    }

    public function test_members_cannot_invite_or_remove_people(): void
    {
        $member = User::factory()->create();
        $this->organization->addMember($member, OrganizationRole::Member);

        $this->actingAs($member)->post('/admin/organization/invitations', ['email' => 'x@example.com', 'role' => 'member'])->assertForbidden();
        $this->delete("/admin/organization/members/{$this->owner->id}")->assertForbidden();
    }

    public function test_nobody_can_be_invited_as_owner(): void
    {
        $this->actingAs($this->owner)
            ->post('/admin/organization/invitations', ['email' => 'x@example.com', 'role' => 'owner'])
            ->assertSessionHasErrors('role');
    }

    public function test_a_new_person_accepts_by_creating_an_account(): void
    {
        [, $token] = Invitation::issue($this->organization, $this->owner, 'New@Example.com', OrganizationRole::Admin);

        $this->get("/invitations/{$token}")->assertInertia(fn (Assert $page) => $page
            ->component('auth/accept-invitation')
            ->where('email', 'new@example.com')
            ->where('hasAccount', false));

        $this->post("/invitations/{$token}", ['name' => 'New', 'password' => 'password', 'password_confirmation' => 'password'])
            ->assertRedirect('/drive');

        $user = User::firstWhere('email', 'new@example.com');
        $this->assertAuthenticatedAs($user);
        // Whoever sent the invitation saw the link too, so it proves nothing about the address.
        $this->assertNull($user->email_verified_at);
        $this->assertSame(OrganizationRole::Admin, $this->organization->roleOf($user));
        $this->assertDatabaseCount('invitations', 0);
    }

    public function test_an_existing_user_joins_with_a_click_not_by_opening_the_link(): void
    {
        $user = User::factory()->create(['email' => 'pat@example.com']);
        [, $token] = Invitation::issue($this->organization, $this->owner, 'pat@example.com', OrganizationRole::Member);

        $this->actingAs($user)->get("/invitations/{$token}")->assertInertia(fn (Assert $page) => $page->where('canJoin', true));
        $this->assertNull($this->organization->roleOf($user));

        $this->post("/invitations/{$token}/join")->assertRedirect('/drive');
        $this->assertSame(OrganizationRole::Member, $this->organization->roleOf($user));
        $this->assertSame($this->organization->id, $user->fresh()->current_organization_id);
    }

    public function test_an_invitation_never_changes_a_members_role(): void
    {
        $admin = User::factory()->create();
        $this->organization->addMember($admin, OrganizationRole::Admin);

        // Inviting the owner again, spelled differently, is refused…
        $this->actingAs($admin)->post('/admin/organization/invitations', ['email' => strtoupper($this->owner->email), 'role' => 'member'])
            ->assertSessionHasErrors('email');

        // …and an invitation they'd accept anyway leaves them the owner.
        [, $token] = Invitation::issue($this->organization, $admin, $this->owner->email, OrganizationRole::Member);
        $this->actingAs($this->owner)->post("/invitations/{$token}/join")->assertRedirect('/drive');
        $this->assertSame(OrganizationRole::Owner, $this->organization->roleOf($this->owner));
    }

    public function test_someone_else_signed_in_cannot_take_the_invitation(): void
    {
        [, $token] = Invitation::issue($this->organization, $this->owner, 'pat@example.com', OrganizationRole::Member);

        $this->actingAs(User::factory()->create())->get("/invitations/{$token}")->assertOk()->assertInertia(fn (Assert $page) => $page->where('canJoin', false));
        $this->post("/invitations/{$token}/join")->assertForbidden();

        $this->assertDatabaseCount('invitations', 1);
    }

    public function test_expired_or_unknown_tokens_are_refused(): void
    {
        [$invitation, $token] = Invitation::issue($this->organization, $this->owner, 'pat@example.com', OrganizationRole::Member);
        $invitation->update(['expires_at' => now()->subMinute()]);

        $this->get("/invitations/{$token}")->assertRedirect('/login');
        $this->post('/invitations/nope', ['name' => 'X', 'password' => 'password', 'password_confirmation' => 'password'])->assertNotFound();
    }

    public function test_the_owner_cannot_be_removed(): void
    {
        $admin = User::factory()->create();
        $this->organization->addMember($admin, OrganizationRole::Admin);

        $this->actingAs($admin)->delete("/admin/organization/members/{$this->owner->id}")->assertForbidden();
    }
}
