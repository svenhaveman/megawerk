<?php

namespace Tests\Feature\Drive;

use App\Enums\DriveRole;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

/** Working with many things at once: selecting, folder uploads, zip downloads, file versions and details. */
class DriveToolsTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake(config('drive.disk'));
        $this->owner = User::factory()->create();
        $this->actingAs($this->owner);
    }

    private function file(string $name, string $content, array $attributes = []): DriveItem
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create(['name' => $name, 'size' => strlen($content), ...$attributes]);
        Storage::disk($file->disk)->put($file->path, $content);

        return $file;
    }

    private function folder(string $name, ?string $parent = null): DriveItem
    {
        return DriveItem::factory()->folder()->for($this->owner, 'owner')->create(['name' => $name, 'parent_id' => $parent]);
    }

    public function test_actions_on_several_items_at_once(): void
    {
        $a = $this->file('a.txt', 'a');
        $b = $this->file('b.txt', 'b');
        $folder = $this->folder('Archive');

        $this->post('/drive/items/batch', ['action' => 'star', 'ids' => [$a->id, $b->id]]);
        $this->assertTrue($a->isStarredBy($this->owner) && $b->isStarredBy($this->owner));
        $this->post('/drive/items/batch', ['action' => 'move', 'ids' => [$a->id, $b->id], 'parent_id' => $folder->id]);
        $this->assertSame([$folder->id, $folder->id], [$a->fresh()->parent_id, $b->fresh()->parent_id]);
        $this->post('/drive/items/batch', ['action' => 'move', 'ids' => [$folder->id], 'parent_id' => $folder->id])->assertSessionHasErrors('parent_id');

        $this->post('/drive/items/batch', ['action' => 'purge', 'ids' => [$a->id]]);
        $this->assertModelExists($a);
        $this->post('/drive/items/batch', ['action' => 'trash', 'ids' => [$a->id, $folder->id]]);
        $this->assertTrue($a->fresh()->isTrashed() && $b->fresh()->isTrashed(), 'what’s inside a trashed folder goes too');
        $this->post('/drive/items/batch', ['action' => 'restore', 'ids' => [$folder->id]]);
        $this->assertFalse($b->fresh()->isTrashed());
        $this->post('/drive/items/batch', ['action' => 'purge', 'ids' => [$a->id]]);
        $this->assertModelMissing($a);
        Storage::disk($a->disk)->assertMissing($a->path);

        // One item that isn't yours stops the lot.
        $theirs = DriveItem::factory()->create();
        $theirs->shares()->create(['user_id' => $this->owner->id, 'role' => DriveRole::Editor]);
        $this->post('/drive/items/batch', ['action' => 'trash', 'ids' => [$b->id, $theirs->id]])->assertForbidden();
        $this->assertFalse($b->fresh()->isTrashed());
    }

    public function test_a_folder_upload_makes_its_folders_parents_first(): void
    {
        $root = $this->folder('Projects');

        $folders = $this->postJson('/drive/folders/tree', ['parent_id' => $root->id, 'paths' => ['Site/assets/img', 'Site', 'Site/assets', 'Site/docs']])
            ->assertCreated()->json('folders');

        $this->assertSame(['Site', 'Site/assets', 'Site/docs', 'Site/assets/img'], array_keys($folders));
        $this->assertSame($root->id, DriveItem::find($folders['Site'])->parent_id);
        $this->assertSame($folders['Site/assets'], DriveItem::find($folders['Site/assets/img'])->parent_id);
        $this->postJson('/drive/folders/tree', ['paths' => ['x/y']])->assertJsonValidationErrors('paths');
        $this->postJson('/drive/folders/tree', ['parent_id' => DriveItem::factory()->folder()->create()->id, 'paths' => ['x']])->assertJsonValidationErrors('parent_id');
    }

    public function test_a_folder_downloads_as_a_zip_with_documents_and_spreadsheets_converted(): void
    {
        $folder = $this->folder('Report');
        $inner = $this->folder('Data', $folder->id);
        $this->file('notes.txt', 'hello', ['parent_id' => $folder->id]);
        $this->file('numbers.csv', '1,2', ['parent_id' => $inner->id]);
        $this->file('notes.txt', 'again', ['parent_id' => $inner->id]);
        $this->post('/docs', ['name' => 'Summary', 'parent_id' => $folder->id]);
        $this->post('/sheets', ['name' => 'Budget', 'parent_id' => $folder->id]);
        $this->post('/slides', ['name' => 'Pitch', 'parent_id' => $folder->id]);
        $this->file('trashed.txt', 'x', ['parent_id' => $folder->id, 'trashed_at' => now()]);

        $response = $this->get('/drive/download?ids[]='.$folder->id)->assertOk()->assertDownload('Report.zip');
        $zip = new ZipArchive;
        $zip->open($response->baseResponse->getFile()->getPathname());
        $names = collect(range(0, $zip->numFiles - 1))->map(fn ($index) => $zip->getNameIndex($index))->sort()->values()->all();

        $this->assertSame(['Not included.txt', 'Report/', 'Report/Budget.xlsx', 'Report/Data/', 'Report/Data/notes.txt', 'Report/Data/numbers.csv', 'Report/Summary.html', 'Report/notes.txt'], $names);
        $this->assertSame('again', $zip->getFromName('Report/Data/notes.txt'));
        $this->assertStringContainsString('Report/Pitch', $zip->getFromName('Not included.txt'));
        $this->assertStringContainsString('<title>Summary</title>', $zip->getFromName('Report/Summary.html'));

        $this->actingAs(User::factory()->create())->get('/drive/download?ids[]='.$folder->id)->assertForbidden();
    }

    public function test_uploading_a_new_version_keeps_the_old_one_to_download_restore_or_delete(): void
    {
        $file = $this->file('plan.txt', 'first draft', ['mime_type' => 'text/plain']);
        $file->shares()->create(['user_id' => ($editor = User::factory()->create())->id, 'role' => DriveRole::Editor]);

        $this->actingAs($editor);
        $reserved = $this->postJson("/drive/items/{$file->id}/file-versions", ['name' => 'plan v2.txt', 'size' => 12, 'mime_type' => 'text/plain'])->assertOk();
        $this->call('PUT', $reserved->json('upload_url'), content: 'second draft');
        $this->postJson("/drive/items/{$file->id}/file-versions/{$reserved->json('id')}/complete")->assertOk();

        $file->refresh();
        $this->assertSame(['plan.txt', 'second draft', $editor->id], [$file->name, Storage::disk($file->disk)->get($file->path), $file->uploaded_by], 'the name, place and links stay');
        $versions = $this->getJson("/drive/items/{$file->id}/file-versions")->assertJsonPath('current.uploader', $editor->name)->json('versions');
        $this->assertCount(1, $versions);
        $this->assertSame(11, $versions[0]['size']);
        $this->assertSame(12 + 11, $this->owner->fresh()->storageUsed(), 'earlier versions count towards the owner’s storage');
        $this->assertSame('first draft', $this->get("/drive/items/{$file->id}/file-versions/{$versions[0]['id']}/download")->streamedContent());
        $this->assertSame(0, DriveItem::where('parent_id', $file->id)->count(), 'the upload carrier is gone');

        $this->postJson("/drive/items/{$file->id}/file-versions/{$versions[0]['id']}/restore")->assertOk();
        $this->assertSame('first draft', Storage::disk($file->disk)->get($file->fresh()->path));
        $this->assertSame('second draft', $this->get("/drive/items/{$file->id}/file-versions/{$versions[0]['id']}/download")->streamedContent());

        $viewer = User::factory()->create();
        $file->shares()->create(['user_id' => $viewer->id, 'role' => DriveRole::Viewer]);
        $this->actingAs($viewer)->getJson("/drive/items/{$file->id}/file-versions")->assertOk()->assertJsonPath('can_edit', false);
        $this->postJson("/drive/items/{$file->id}/file-versions", ['name' => 'x.txt', 'size' => 1])->assertForbidden();
        $this->deleteJson("/drive/items/{$file->id}/file-versions/{$versions[0]['id']}")->assertForbidden();

        $path = $file->fileVersions()->first()->path;
        $this->actingAs($this->owner)->deleteJson("/drive/items/{$file->id}/file-versions/{$versions[0]['id']}")->assertOk();
        Storage::disk($file->disk)->assertMissing($path);

        // Deleting the file for good takes its versions with it.
        $this->postJson("/drive/items/{$file->id}/file-versions", ['name' => 'v3.txt', 'size' => 2])->assertOk();
        $last = $this->postJson("/drive/items/{$file->id}/file-versions", ['name' => 'v3.txt', 'size' => 2])->json();
        $this->call('PUT', $last['upload_url'], content: 'v3');
        $this->postJson("/drive/items/{$file->id}/file-versions/{$last['id']}/complete")->assertOk();
        $old = $file->fileVersions()->first()->path;
        $file->fresh()->purge();
        Storage::disk($file->disk)->assertMissing($old);
    }

    public function test_details_say_where_an_item_is_and_what_a_folder_holds(): void
    {
        $folder = $this->folder('Clients');
        $inner = $this->folder('Acme', $folder->id);
        $file = $this->file('contract.pdf', str_repeat('x', 100), ['parent_id' => $inner->id]);

        $this->getJson("/drive/items/{$file->id}/details")->assertJsonPath('location', 'Clients / Acme')->assertJsonPath('owner.name', $this->owner->name)->assertJsonPath('versions', 0);
        $this->getJson("/drive/items/{$folder->id}/details")->assertJsonPath('location', 'My Drive')->assertJsonPath('contents', ['items' => 2, 'size' => 100]);
        $this->actingAs(User::factory()->create())->getJson("/drive/items/{$file->id}/details")->assertForbidden();
    }
}
