<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\AppPassword;
use App\Models\Contact;
use App\Models\DriveItem;
use App\Models\Group;
use App\Models\Organization;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;
use ZipArchive;

/** Admins managing people: roles, suspending, deleting with a handover, and downloading data. */
class AdminUsersTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private User $alan;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake(config('drive.disk'));
        config(['megawerk.mail.domain' => 'acme.test']);
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $this->alan = User::factory()->create(['name' => 'Alan']);
        $this->acme = Organization::factory()->create();
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->grace, OrganizationRole::Admin);
        $this->acme->addMember($this->alan, OrganizationRole::Member);
    }

    public function test_admins_change_roles_but_not_the_owners_or_their_own(): void
    {
        $this->actingAs($this->alan->fresh())->get('/admin/users')->assertForbidden();
        $this->actingAs($this->grace->fresh())->get('/admin/users')->assertInertia(fn (Assert $page) => $page->component('settings/users')->has('people', 3));

        $this->put("/admin/users/{$this->alan->id}/role", ['role' => 'admin'])->assertRedirect();
        $this->assertSame(OrganizationRole::Admin, $this->acme->roleOf($this->alan));
        $this->put("/admin/users/{$this->ada->id}/role", ['role' => 'member'])->assertForbidden();
        $this->put("/admin/users/{$this->grace->id}/role", ['role' => 'member'])->assertForbidden();
        $this->put("/admin/users/{$this->alan->id}/role", ['role' => 'owner'])->assertSessionHasErrors('role');
    }

    public function test_a_suspended_person_is_signed_out_and_mail_apps_refused(): void
    {
        [, $password] = AppPasswords::issue($this->alan, 'Phone');
        $address = Mailboxes::for($this->alan->fresh())->address;
        $this->assertNotNull(AppPasswords::authenticate($address, $password, 'test'));

        $this->actingAs($this->grace->fresh())->put("/admin/users/{$this->alan->id}/suspension", ['suspended' => true])->assertRedirect();

        $this->actingAs($this->alan->fresh())->get('/drive')->assertRedirect('/login');
        $this->assertGuest();
        $this->assertNull(AppPasswords::authenticate($address, $password, 'test'));

        $this->actingAs($this->grace->fresh())->put("/admin/users/{$this->alan->id}/suspension", ['suspended' => false]);
        $this->actingAs($this->alan->fresh())->get('/drive')->assertOk();
        $this->assertSame(1, AppPassword::count());
    }

    public function test_deleting_someone_hands_their_files_over(): void
    {
        $file = DriveItem::factory()->for($this->alan, 'owner')->create(['name' => 'plan.txt']);
        $file->shares()->create(['user_id' => $this->grace->id, 'role' => 'viewer']);

        $this->actingAs($this->grace->fresh())->delete("/admin/users/{$this->alan->id}", ['transfer_to' => $this->alan->id])->assertSessionHasErrors('transfer_to');
        $this->delete("/admin/users/{$this->alan->id}", ['transfer_to' => $this->grace->id])->assertRedirect();

        $this->assertSame($this->grace->id, $file->fresh()->user_id);
        $this->assertSame(0, $file->shares()->count());
        $this->assertModelMissing($this->alan);
        $this->delete("/admin/users/{$this->ada->id}", ['transfer_to' => $this->grace->id])->assertForbidden();
    }

    public function test_an_admin_hands_over_and_downloads_only_this_organizations_files(): void
    {
        $bigcorp = Organization::factory()->create();
        $bigcorp->addMember($this->alan, OrganizationRole::Member);
        $here = DriveItem::factory()->for($this->alan, 'owner')->create(['name' => 'acme.txt', 'organization_id' => $this->acme->id]);
        $elsewhere = DriveItem::factory()->for($this->alan, 'owner')->create(['name' => 'bigcorp.txt', 'organization_id' => $bigcorp->id]);
        foreach ([$here, $elsewhere] as $file) {
            Storage::disk($file->disk)->put($file->path, 'x');
        }

        $response = $this->actingAs($this->grace->fresh())->get("/admin/users/{$this->alan->id}/export")->assertOk();
        $zip = new ZipArchive;
        $zip->open($response->getFile()->getPathname());
        $this->assertNotFalse($zip->locateName('Drive/acme.txt'));
        $this->assertFalse($zip->locateName('Drive/bigcorp.txt'));
        // Nor the owner's, whose account isn't an admin's to take.
        $this->get("/admin/users/{$this->ada->id}/export")->assertForbidden();

        $this->delete("/admin/users/{$this->alan->id}", ['transfer_to' => $this->grace->id])->assertRedirect();
        $this->assertSame($this->grace->id, $here->fresh()->user_id);
        $this->assertSame($this->alan->id, $elsewhere->fresh()->user_id);
        $this->assertModelExists($this->alan);
    }

    public function test_someone_removed_or_suspended_loses_what_they_were_given_here(): void
    {
        Organization::factory()->create()->addMember($this->alan, OrganizationRole::Owner);
        [, $password] = AppPasswords::issue($this->alan, 'Phone');
        $address = Mailboxes::for($this->alan->fresh())->address;
        $plan = DriveItem::factory()->for($this->ada, 'owner')->create(['organization_id' => $this->acme->id]);
        $plan->shares()->create(['user_id' => $this->alan->id, 'role' => 'editor']);
        $memo = DriveItem::factory()->for($this->ada, 'owner')->create(['organization_id' => $this->acme->id, 'link_role' => 'viewer']);
        $group = Group::create(['organization_id' => $this->acme->id, 'name' => 'Sales']);
        $group->members()->attach($this->alan->id);
        $calendar = Calendars::primary($this->ada->fresh());
        $calendar->members()->attach($this->alan->id, ['role' => 'reader']);

        // Suspended: shares, links and the shared calendar stop working (and mail apps, as before).
        $this->actingAs($this->grace->fresh())->put("/admin/users/{$this->alan->id}/suspension", ['suspended' => true]);
        $this->assertFalse(Gate::forUser($this->alan->fresh())->allows('view', $plan));
        $this->assertFalse(Gate::forUser($this->alan->fresh())->allows('view', $memo));
        $this->assertNull(Calendars::role($this->alan->fresh(), $calendar));

        // Removed: none of it comes back, and mail apps can't sign in to the mailbox they had here.
        $this->put("/admin/users/{$this->alan->id}/suspension", ['suspended' => false]);
        $this->assertTrue(Gate::forUser($this->alan->fresh())->allows('update', $plan));
        $this->actingAs($this->ada->fresh())->delete("/admin/organization/members/{$this->alan->id}")->assertRedirect();
        $alan = $this->alan->fresh();
        $this->assertNull(AppPasswords::authenticate($address, $password, 'test'));
        $this->assertFalse(Gate::forUser($alan)->allows('view', $plan));
        $this->assertFalse(Gate::forUser($alan)->allows('view', $memo));
        $this->assertNull(Calendars::role($alan, $calendar));
        $this->assertSame(0, $group->members()->count());
        $this->assertSame(0, $plan->shares()->count());
    }

    public function test_data_comes_out_as_a_zip_of_open_formats(): void
    {
        $file = DriveItem::factory()->for($this->alan, 'owner')->create(['name' => 'notes.txt']);
        Storage::disk($file->disk)->put($file->path, 'hello');
        $this->actingAs($this->alan->fresh())->post('/docs', ['name' => 'Plan']);
        Contact::create(['organization_id' => $this->acme->id, 'user_id' => $this->alan->id, 'given_name' => 'Zoe']);

        $response = $this->get('/settings/export')->assertOk();
        $zip = new ZipArchive;
        $zip->open($response->getFile()->getPathname());
        $names = array_map(fn ($i) => $zip->getNameIndex($i), range(0, $zip->numFiles - 1));

        $this->assertContains('Drive/notes.txt', $names);
        $this->assertContains('Contacts/contacts.vcf', $names);
        $this->assertContains('Mail/mail.mbox', $names);
        $this->assertContains('README.txt', $names);
        $this->assertSame('hello', $zip->getFromName('Drive/notes.txt'));
        $this->assertNotEmpty(preg_grep('#^Drive/.*\.html$#', $names));

        // An admin can download someone's data; a member can't download another's.
        $this->actingAs($this->grace->fresh())->get("/admin/users/{$this->alan->id}/export")->assertOk();
        $this->actingAs($this->alan->fresh())->get("/admin/users/{$this->grace->id}/export")->assertForbidden();
    }
}
