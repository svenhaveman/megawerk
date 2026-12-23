<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use App\Support\Storage\Quotas;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Storage: a person's allowance, the organization's pool, and limits admins set. */
class StorageTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $this->acme = Organization::factory()->create();
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->grace, OrganizationRole::Member);
        DriveItem::factory()->for($this->grace, 'owner')->create(['size' => 600]);
    }

    private function upload(User $as, int $size)
    {
        return $this->actingAs($as->fresh())->postJson('/drive/uploads', ['name' => 'big.bin', 'size' => $size, 'mime_type' => 'application/octet-stream']);
    }

    public function test_an_admin_can_give_one_person_less(): void
    {
        $this->actingAs($this->ada->fresh())->put("/admin/storage/people/{$this->grace->id}", ['limit' => 1000])->assertRedirect();

        $this->upload($this->grace, 300)->assertOk();
        $this->upload($this->grace, 500)->assertJsonValidationErrors(['size' => 'not enough storage']);
        $this->assertSame(1000, $this->grace->fresh()->storageQuota());
        // Members can't set limits.
        $this->actingAs($this->grace->fresh())->put("/admin/storage/people/{$this->grace->id}", ['limit' => null])->assertForbidden();
    }

    public function test_the_organizations_pool_is_shared(): void
    {
        $this->actingAs($this->ada->fresh())->put('/admin/storage/organization', ['limit' => 1000])->assertRedirect();

        $this->upload($this->ada, 300)->assertOk();
        // Grace's 600 bytes and Ada's 300 leave 100.
        DriveItem::factory()->for($this->ada, 'owner')->create(['size' => 300]);
        $this->upload($this->ada, 200)->assertJsonValidationErrors(['size' => 'organization’s storage is full']);
        $this->assertSame(900, Quotas::used($this->acme));
    }

    public function test_the_storage_page_is_for_admins(): void
    {
        $this->actingAs($this->grace->fresh())->get('/admin/storage')->assertForbidden();
        $this->actingAs($this->ada->fresh())->get('/admin/storage')
            ->assertInertia(fn (Assert $page) => $page->component('settings/storage')->where('used', 600)->where('people.1.name', 'Grace')->where('people.1.used', 600));
    }
}
