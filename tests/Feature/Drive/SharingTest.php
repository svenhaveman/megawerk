<?php

namespace Tests\Feature\Drive;

use App\Enums\DriveRole;
use App\Enums\OrganizationRole;
use App\Mail\ItemSharedMail;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class SharingTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private User $colleague;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(config('drive.disk'));
        Mail::fake();

        $organization = Organization::factory()->create();
        $this->owner = User::factory()->create();
        $this->colleague = User::factory()->create(['email' => 'colleague@example.com']);
        $organization->addMember($this->owner, OrganizationRole::Owner);
        $organization->addMember($this->colleague, OrganizationRole::Member);
    }

    private function share(DriveItem $item, DriveRole $role, ?User $with = null): void
    {
        $item->shares()->create(['user_id' => ($with ?? $this->colleague)->id, 'role' => $role]);
    }

    public function test_sharing_by_email_grants_access_and_notifies_once(): void
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create();

        $this->actingAs($this->owner)
            ->postJson("/drive/items/{$file->id}/sharing/people", ['email' => 'colleague@example.com', 'role' => 'viewer'])
            ->assertOk()
            ->assertJsonPath('people.0.email', 'colleague@example.com')
            ->assertJsonPath('people.0.role', 'viewer');
        $this->postJson("/drive/items/{$file->id}/sharing/people", ['email' => 'colleague@example.com', 'role' => 'editor']);

        Mail::assertSentCount(1);
        Mail::assertSent(ItemSharedMail::class, fn (ItemSharedMail $mail) => $mail->hasTo('colleague@example.com'));

        $this->actingAs($this->colleague)->get('/drive/shared')->assertInertia(fn (Assert $page) => $page
            ->where('items.0.id', $file->id)
            ->where('items.0.role', 'editor')
            ->where('items.0.owner_name', $this->owner->name));
    }

    public function test_people_outside_the_organization_cannot_be_added(): void
    {
        $outsider = User::factory()->create(['email' => 'outsider@example.com']);
        Organization::factory()->create()->addMember($outsider, OrganizationRole::Owner);
        $file = DriveItem::factory()->for($this->owner, 'owner')->create();

        $this->actingAs($this->owner)
            ->postJson("/drive/items/{$file->id}/sharing/people", ['email' => 'outsider@example.com', 'role' => 'viewer'])
            ->assertJsonValidationErrors('email');
        $this->postJson("/drive/items/{$file->id}/sharing/people", ['email' => 'nobody@example.com', 'role' => 'viewer'])
            ->assertJsonValidationErrors('email');
    }

    public function test_viewers_can_open_but_not_change_or_share(): void
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create();
        Storage::disk($file->disk)->put($file->path, 'data');
        $this->share($file, DriveRole::Viewer);

        $this->actingAs($this->colleague)->get("/drive/items/{$file->id}/download")->assertOk();
        $this->patch("/drive/items/{$file->id}", ['name' => 'mine.txt'])->assertForbidden();
        $this->postJson("/drive/items/{$file->id}/sharing/people", ['email' => $this->owner->email, 'role' => 'editor'])->assertForbidden();
        $this->getJson("/drive/items/{$file->id}/sharing")->assertOk()->assertJsonPath('canShare', false)->assertJsonPath('members', []);
    }

    public function test_editors_rename_but_only_the_owner_moves_or_trashes(): void
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create();
        $this->share($file, DriveRole::Editor);
        $this->actingAs($this->colleague);

        $this->patch("/drive/items/{$file->id}", ['name' => 'renamed.txt'])->assertRedirect();
        $this->patch("/drive/items/{$file->id}", ['parent_id' => null])->assertForbidden();
        $this->delete("/drive/items/{$file->id}")->assertForbidden();

        $this->assertSame('renamed.txt', $file->fresh()->name);
    }

    public function test_stars_are_each_persons_own(): void
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create();
        $this->share($file, DriveRole::Viewer);

        // A viewer may star it; the owner's Drive doesn't change.
        $this->actingAs($this->colleague)->patch("/drive/items/{$file->id}", ['starred' => true])->assertRedirect();
        $this->get('/drive/starred')->assertInertia(fn (Assert $page) => $page->where('items.0.id', $file->id)->where('items.0.starred', true));
        $this->actingAs($this->owner)->get('/drive/starred')->assertInertia(fn (Assert $page) => $page->has('items', 0));
        $this->assertFalse($file->isStarredBy($this->owner));

    }

    public function test_starred_leaves_out_what_you_can_no_longer_open(): void
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create();
        // Starred while it was shared; the share has gone since.
        $file->star($this->colleague);

        $this->actingAs($this->colleague)->get('/drive/starred')->assertInertia(fn (Assert $page) => $page->has('items', 0));
        $this->patch("/drive/items/{$file->id}", ['starred' => false])->assertForbidden();
    }

    public function test_sharing_a_folder_shares_what_is_inside_and_lets_editors_upload(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->owner, 'owner')->create(['name' => 'Team']);
        $inner = DriveItem::factory()->for($this->owner, 'owner')->create(['parent_id' => $folder->id]);
        $this->share($folder, DriveRole::Editor);

        $this->actingAs($this->colleague)->get("/drive/folders/{$folder->id}")->assertInertia(fn (Assert $page) => $page
            ->where('breadcrumbRoot', 'shared')
            ->where('items.0.id', $inner->id)
            ->where('items.0.role', 'editor'));

        $this->postJson('/drive/uploads', ['name' => 'notes.txt', 'size' => 3, 'parent_id' => $folder->id])->assertOk();
        $this->post('/drive/folders', ['name' => 'Sub', 'parent_id' => $folder->id])->assertSessionHasNoErrors();
    }

    public function test_breadcrumbs_hide_folders_above_what_was_shared(): void
    {
        $private = DriveItem::factory()->folder()->for($this->owner, 'owner')->create(['name' => 'Private']);
        $shared = DriveItem::factory()->folder()->for($this->owner, 'owner')->create(['name' => 'Shared', 'parent_id' => $private->id]);
        $this->share($shared, DriveRole::Viewer);

        $this->actingAs($this->colleague)->get("/drive/folders/{$shared->id}")->assertInertia(fn (Assert $page) => $page
            ->has('breadcrumbs', 1)
            ->where('breadcrumbs.0.name', 'Shared'));
        $this->get("/drive/folders/{$private->id}")->assertForbidden();
    }

    public function test_viewers_cannot_upload_into_a_shared_folder(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->owner, 'owner')->create();
        $this->share($folder, DriveRole::Viewer);

        $this->actingAs($this->colleague)->postJson('/drive/uploads', ['name' => 'x.txt', 'size' => 1, 'parent_id' => $folder->id])
            ->assertJsonValidationErrors('parent_id');
    }

    public function test_link_access_reaches_the_organization_and_no_one_else(): void
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create();
        Storage::disk($file->disk)->put($file->path, 'data');
        $outsider = User::factory()->create();
        Organization::factory()->create()->addMember($outsider, OrganizationRole::Owner);

        $this->actingAs($this->colleague)->get("/drive/items/{$file->id}/download")->assertForbidden();

        $this->actingAs($this->owner)->patchJson("/drive/items/{$file->id}/sharing/link", ['link_role' => 'viewer'])->assertOk();

        $this->actingAs($this->colleague)->get("/drive/items/{$file->id}/download")->assertOk();
        $this->actingAs($outsider)->get("/drive/items/{$file->id}/download")->assertForbidden();
    }

    public function test_people_can_remove_their_own_access_but_not_others(): void
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create();
        $third = User::factory()->create();
        $this->share($file, DriveRole::Viewer);
        $this->share($file, DriveRole::Viewer, $third);

        $this->actingAs($this->colleague)->deleteJson("/drive/items/{$file->id}/sharing/people/{$third->id}")->assertForbidden();
        $this->deleteJson("/drive/items/{$file->id}/sharing/people/{$this->colleague->id}")->assertOk();

        $this->get("/drive/items/{$file->id}/download")->assertForbidden();
    }
}
