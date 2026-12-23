<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\DriveItem;
use App\Models\MailMessage;
use App\Models\Meeting;
use App\Models\MeetingAttendance;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** The platform console of an install with several organizations: only its operators open it; they see every organization and pause sign-ups. */
class PlatformConsoleTest extends TestCase
{
    use RefreshDatabase;

    private User $operator;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.edition' => 'cloud', 'megawerk.mail.cloud_domain' => 'megawerk.eu', 'megawerk.platform_admins' => ['ops@megawerk.eu']]);
        $this->operator = User::factory()->create(['email' => 'ops@megawerk.eu']);
    }

    /** An organization with an owner and a team mail domain. */
    private function organization(string $name, string $team, string $owner): Organization
    {
        $organization = Organization::factory()->create(['name' => $name]);
        Mailboxes::defaultDomain($organization, $team);
        $organization->addMember(User::factory()->create(['name' => $owner]), OrganizationRole::Owner);

        return $organization;
    }

    public function test_only_listed_operators_with_a_confirmed_address_open_it_and_only_on_cloud(): void
    {
        $acme = $this->organization('Acme', 'acme', 'Ada');
        $admin = $acme->members()->sole();

        $this->get('/platform')->assertRedirect('/login');
        // An organization's own owner isn't a platform operator.
        $this->actingAs($admin)->get('/platform')->assertNotFound();
        $this->actingAs($admin)->put('/platform/sign-ups', ['open' => false])->assertNotFound();
        $this->actingAs($admin)->get("/platform/organizations/{$acme->id}")->assertNotFound();

        $this->actingAs($this->operator)->get('/platform')->assertOk();
        $this->actingAs($this->operator)->get('/settings/profile')->assertInertia(fn (Assert $page) => $page->where('auth.platform', true));
        $this->actingAs($admin)->get('/settings/profile')->assertInertia(fn (Assert $page) => $page->where('auth.platform', false));

        // Someone who signed up with an operator's address but never confirmed it is sent to confirm it first.
        $this->operator->forceFill(['email_verified_at' => null])->save();
        $this->actingAs($this->operator)->get('/platform')->assertRedirect(route('verification.notice'));
        $this->actingAs($this->operator)->put('/platform/sign-ups', ['open' => false])->assertRedirect(route('verification.notice'));
        $this->operator->forceFill(['email_verified_at' => now()])->save();

        config(['megawerk.edition' => 'self-hosted']);
        $this->actingAs($this->operator)->get('/platform')->assertNotFound();
    }

    public function test_pausing_sign_ups_shows_a_message_instead_of_the_form_and_refuses_new_ones(): void
    {
        $this->actingAs($this->operator)->put('/platform/sign-ups', ['open' => false])->assertSessionHas('notice', 'Sign-ups are paused.');
        $this->post('/logout');

        $this->get('/register')->assertOk()->assertInertia(fn (Assert $page) => $page->component('auth/sign-ups-paused'));
        $this->get('/')->assertInertia(fn (Assert $page) => $page->component('welcome')->where('registrationOpen', false));
        $this->getJson('/register/address?team=acme')->assertForbidden();
        $this->post('/register', [
            'organization' => 'zz Acme', 'name' => 'Ada', 'email' => 'ada@example.com', 'password' => 'a long enough password', 'password_confirmation' => 'a long enough password',
        ])->assertForbidden();
        $this->assertDatabaseMissing('users', ['email' => 'ada@example.com']);

        $this->actingAs($this->operator)->put('/platform/sign-ups', ['open' => true]);
        $this->post('/logout');
        $this->get('/register')->assertInertia(fn (Assert $page) => $page->component('auth/register'));
        $this->getJson('/register/address?team=acme')->assertOk()->assertJson(['available' => true]);
    }

    public function test_the_overview_counts_organizations_storage_mail_and_meetings(): void
    {
        $acme = $this->organization('Acme', 'acme', 'Ada');
        $this->organization('Globex', 'globex', 'Grace');
        $old = $this->organization('Initech', 'initech', 'Ida');
        $old->forceFill(['created_at' => now()->subMonths(2)])->save();

        $ada = $acme->members()->sole();
        DriveItem::factory()->create(['user_id' => $ada->id, 'size' => 1000]);
        $mailbox = Mailboxes::for($ada);
        foreach ([[MailMessage::SENT], [MailMessage::INBOX], [MailMessage::INBOX], [MailMessage::DRAFT]] as $labels) {
            $mailbox->messages()->create([
                'thread_id' => (string) Str::ulid(), 'message_id' => Str::random(), 'from_email' => 'x@example.com',
                'to' => [], 'cc' => [], 'bcc' => [], 'labels' => $labels,
            ]);
        }
        $meeting = Meeting::create(['organization_id' => $acme->id, 'code' => 'abc-defg-hij']);
        foreach (['user-1', 'user-2'] as $identity) {
            MeetingAttendance::create(['meeting_id' => $meeting->id, 'identity' => $identity, 'name' => 'Someone', 'joined_at' => now()->subHour()]);
        }

        $this->actingAs($this->operator)->get('/platform')->assertInertia(fn (Assert $page) => $page
            ->component('platform/overview')
            ->where('registrationOpen', true)
            ->where('totals.organizations', 3)
            ->where('totals.users', 4)
            ->where('totals.storage', 1000)
            ->where('totals.mail', ['sent' => 1, 'received' => 2])
            ->where('totals.meetings', 1)
            ->has('signUps.days', 30)
            ->where('signUps.days.29.count', 2)
            ->has('signUps.months', 12)
            ->where('signUps.months.9.count', 1)
            ->where('signUps.months.11.count', 2));
    }

    public function test_the_organizations_list_searches_and_sorts_and_each_has_a_detail_page(): void
    {
        $acme = $this->organization('Acme', 'acme', 'Ada');
        $globex = $this->organization('Globex', 'globex', 'Grace');
        $globex->addMember(User::factory()->create(), OrganizationRole::Member);
        DriveItem::factory()->create(['user_id' => $acme->members()->sole()->id, 'size' => 5000]);

        $this->actingAs($this->operator)->get('/platform/organizations?sort=name')->assertInertia(fn (Assert $page) => $page
            ->component('platform/organizations')
            ->where('total', 2)
            ->where('organizations.0.name', 'Acme')
            ->where('organizations.0.owner.name', 'Ada')
            ->where('organizations.0.mail_domain', 'acme.megawerk.eu')
            ->where('organizations.0.storage', 5000)
            ->where('organizations.0.members', 1)
            ->where('organizations.1.name', 'Globex'));
        $this->actingAs($this->operator)->get('/platform/organizations?sort=members&direction=desc')
            ->assertInertia(fn (Assert $page) => $page->where('organizations.0.name', 'Globex')->where('organizations.0.members', 2));
        // By owner, or by team address.
        $this->actingAs($this->operator)->get('/platform/organizations?q=grace')
            ->assertInertia(fn (Assert $page) => $page->where('total', 1)->where('organizations.0.name', 'Globex'));
        $this->actingAs($this->operator)->get('/platform/organizations?q=acme.megawerk')
            ->assertInertia(fn (Assert $page) => $page->where('total', 1)->where('organizations.0.name', 'Acme'));
        $this->actingAs($this->operator)->get('/platform/organizations?sort=password')->assertSessionHasErrors('sort');

        $this->actingAs($this->operator)->get("/platform/organizations/{$acme->id}")->assertInertia(fn (Assert $page) => $page
            ->component('platform/organization')
            ->where('organization.name', 'Acme')
            ->where('storage.used', 5000)
            ->where('members.0.name', 'Ada')
            ->where('members.0.role', 'owner')
            ->where('mailDomains.0.domain', 'acme.megawerk.eu'));
    }
}
