<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\AuditEvent;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** The audit log: what happened in an organization, for its owner and admins only. */
class AuditLogTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@acme.test']);
        $this->grace = User::factory()->create(['name' => 'Grace', 'email' => 'grace@acme.test']);
        $this->acme = Organization::factory()->create(['name' => 'Acme']);
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->grace, OrganizationRole::Member);
    }

    public function test_sign_ins_and_admin_actions_are_noted(): void
    {
        $this->post('/login', ['email' => 'grace@acme.test', 'password' => 'wrong']);
        $this->post('/login', ['email' => 'ada@acme.test', 'password' => 'password'])->assertRedirect();
        $this->patch('/admin/organization', ['name' => 'Acme Ltd']);
        $this->post('/admin/organization/invitations', ['email' => 'alan@example.com', 'role' => 'member']);
        $this->delete("/admin/organization/members/{$this->grace->id}");

        $this->assertSame(
            ['auth.login_failed', 'auth.login', 'organization.renamed', 'member.invited', 'member.removed'],
            AuditEvent::orderBy('id')->pluck('action')->all(),
        );
        $this->assertSame(['from' => 'Acme', 'to' => 'Acme Ltd'], AuditEvent::where('action', 'organization.renamed')->value('details'));
        $this->assertNotNull(AuditEvent::where('action', 'auth.login')->value('ip'));
    }

    public function test_only_owners_and_admins_see_it_and_only_their_own(): void
    {
        $other = Organization::factory()->create();
        AuditEvent::create(['organization_id' => $other->id, 'action' => 'auth.login']);
        AuditEvent::create(['organization_id' => $this->acme->id, 'user_id' => $this->grace->id, 'action' => 'auth.login']);
        AuditEvent::create(['organization_id' => $this->acme->id, 'user_id' => $this->ada->id, 'action' => 'member.invited', 'details' => ['email' => '=cmd|calc', 'role' => 'member']]);

        $this->actingAs($this->grace->fresh())->get('/admin/audit-log')->assertForbidden();
        $this->actingAs($this->ada->fresh())->get('/admin/audit-log')
            ->assertInertia(fn (Assert $page) => $page->component('settings/audit-log')->has('events', 2));
        $this->get('/admin/audit-log?kind=auth')->assertInertia(fn (Assert $page) => $page->has('events', 1)->where('events.0.actor.name', 'Grace'));
        $this->get("/admin/audit-log?person={$this->ada->id}")->assertInertia(fn (Assert $page) => $page->has('events', 1));

        $csv = $this->get('/admin/audit-log/export')->assertOk()->streamedContent();
        $this->assertStringContainsString('member.invited', $csv);
        $this->assertStringNotContainsString("\n=", $csv);
    }
}
