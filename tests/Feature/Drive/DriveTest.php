<?php

namespace Tests\Feature\Drive;

use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class DriveTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(config('drive.disk'));
    }

    public function test_guests_are_redirected_to_login(): void
    {
        $this->get('/drive')->assertRedirect('/login');
    }

    public function test_my_drive_lists_only_the_users_root_items(): void
    {
        $user = User::factory()->create();
        $folder = DriveItem::factory()->folder()->for($user, 'owner')->create(['name' => 'Projects']);
        DriveItem::factory()->for($user, 'owner')->create(['parent_id' => $folder->id]);
        DriveItem::factory()->for($user, 'owner')->trashed()->create();
        DriveItem::factory()->for($user, 'owner')->pending()->create();
        DriveItem::factory()->create();

        $this->actingAs($user)->get('/drive')->assertInertia(fn (Assert $page) => $page
            ->component('drive/index')
            ->has('items', 1)
            ->where('items.0.name', 'Projects'));
    }

    public function test_upload_flow_reserves_receives_and_completes_a_file(): void
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->postJson('/drive/uploads', [
            'name' => 'report.pdf', 'size' => 11, 'mime_type' => 'application/pdf',
        ])->assertOk();

        $item = DriveItem::findOrFail($response->json('id'));
        $this->assertTrue($item->pending);

        $this->call('PUT', $response->json('upload_url'), content: 'hello world')->assertNoContent();
        Storage::disk(config('drive.disk'))->assertExists($item->path);

        $this->postJson("/drive/uploads/{$item->id}/complete")->assertOk();
        $this->assertFalse($item->fresh()->pending);
        $this->assertSame(11, $user->storageUsed());
    }

    public function test_upload_content_url_requires_a_valid_signature(): void
    {
        $item = DriveItem::factory()->pending()->create();

        $this->put("/drive/uploads/{$item->id}/content", ['x' => 'y'])->assertForbidden();
    }

    // Tests skip CSRF checks, so assert the exclusion itself: the browser PUTs here without a token.
    public function test_upload_content_url_skips_request_forgery_protection(): void
    {
        app(Kernel::class); // registers the middleware groups with the router
        $router = app('router');
        $route = $router->getRoutes()->getByName('drive.uploads.content');

        $this->assertNotContains(PreventRequestForgery::class, $router->gatherRouteMiddleware($route));
    }

    public function test_uploads_beyond_the_quota_are_refused(): void
    {
        $user = User::factory()->create(['storage_quota' => 100]);
        DriveItem::factory()->for($user, 'owner')->create(['size' => 90]);

        $this->actingAs($user)->postJson('/drive/uploads', ['name' => 'big.bin', 'size' => 20])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('size');
    }

    public function test_completing_with_more_bytes_than_the_quota_allows_discards_the_upload(): void
    {
        $user = User::factory()->create(['storage_quota' => 10]);
        $item = DriveItem::factory()->for($user, 'owner')->pending()->create(['size' => 1]);
        Storage::disk($item->disk)->put($item->path, str_repeat('x', 50));

        $this->actingAs($user)->postJson("/drive/uploads/{$item->id}/complete")->assertUnprocessable();

        $this->assertModelMissing($item);
        Storage::disk($item->disk)->assertMissing($item->path);
    }

    public function test_users_cannot_touch_other_users_items(): void
    {
        $item = DriveItem::factory()->create();
        $this->actingAs(User::factory()->create());

        $this->get("/drive/items/{$item->id}/download")->assertForbidden();
        $this->patch("/drive/items/{$item->id}", ['name' => 'mine'])->assertForbidden();
        $this->delete("/drive/items/{$item->id}")->assertForbidden();
        $this->postJson("/drive/uploads/{$item->id}/complete")->assertForbidden();
    }

    public function test_items_cannot_be_moved_into_another_users_folder(): void
    {
        $user = User::factory()->create();
        $item = DriveItem::factory()->for($user, 'owner')->create();
        $foreign = DriveItem::factory()->folder()->create();

        $this->actingAs($user)->patch("/drive/items/{$item->id}", ['parent_id' => $foreign->id])
            ->assertSessionHasErrors('parent_id');
    }

    public function test_a_folder_cannot_be_moved_into_its_own_subfolder(): void
    {
        $user = User::factory()->create();
        $parent = DriveItem::factory()->folder()->for($user, 'owner')->create();
        $child = DriveItem::factory()->folder()->for($user, 'owner')->create(['parent_id' => $parent->id]);

        $this->actingAs($user)->patch("/drive/items/{$parent->id}", ['parent_id' => $child->id])
            ->assertSessionHasErrors('parent_id');
        $this->assertNull($parent->fresh()->parent_id);
    }

    public function test_trashing_a_folder_hides_its_contents_and_restoring_brings_them_back(): void
    {
        $user = User::factory()->create();
        $folder = DriveItem::factory()->folder()->for($user, 'owner')->create();
        $file = DriveItem::factory()->for($user, 'owner')->create(['parent_id' => $folder->id]);
        $file->star($user);

        $this->actingAs($user)->delete("/drive/items/{$folder->id}");

        $this->get('/drive/starred')->assertInertia(fn (Assert $page) => $page->has('items', 0));
        $this->get('/drive/trash')->assertInertia(fn (Assert $page) => $page->has('items', 1)->where('items.0.id', $folder->id));

        $this->post("/drive/items/{$folder->id}/restore");

        $this->get('/drive/starred')->assertInertia(fn (Assert $page) => $page->where('items.0.id', $file->id));
    }

    public function test_items_in_the_trash_cannot_be_edited(): void
    {
        $user = User::factory()->create();
        $folder = DriveItem::factory()->folder()->for($user, 'owner')->create();
        $file = DriveItem::factory()->for($user, 'owner')->create(['parent_id' => $folder->id]);
        $folder->trash();

        $this->actingAs($user)->patch("/drive/items/{$file->id}", ['parent_id' => null])->assertConflict();
        $this->patch("/drive/items/{$folder->id}", ['name' => 'x'])->assertConflict();
    }

    public function test_emptying_the_trash_deletes_nested_files_from_storage(): void
    {
        $user = User::factory()->create();
        $folder = DriveItem::factory()->folder()->for($user, 'owner')->create();
        $file = DriveItem::factory()->for($user, 'owner')->create(['parent_id' => $folder->id]);
        Storage::disk($file->disk)->put($file->path, 'data');

        $this->actingAs($user)->delete("/drive/items/{$folder->id}");
        $this->delete('/drive/trash');

        $this->assertModelMissing($file);
        Storage::disk($file->disk)->assertMissing($file->path);
    }

    public function test_html_is_never_served_inline(): void
    {
        $user = User::factory()->create();
        $file = DriveItem::factory()->for($user, 'owner')->create(['name' => 'x.html', 'mime_type' => 'text/html']);
        Storage::disk($file->disk)->put($file->path, '<script>alert(1)</script>');

        $this->actingAs($user)->get("/drive/items/{$file->id}/download?inline=1")
            ->assertHeader('Content-Type', 'application/octet-stream')
            ->assertDownload('x.html');
    }

    public function test_search_matches_names_literally(): void
    {
        $user = User::factory()->create();
        DriveItem::factory()->for($user, 'owner')->create(['name' => '100% done.txt']);
        DriveItem::factory()->for($user, 'owner')->create(['name' => '100 items.txt']);

        $this->actingAs($user)->get('/drive/search?q=100%25')
            ->assertInertia(fn (Assert $page) => $page->has('items', 1)->where('items.0.name', '100% done.txt'));
    }
}
