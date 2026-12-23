<?php

namespace Tests\Feature\Drive;

use App\Enums\OrganizationRole;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Anyone with the link: shared items open read-only without an account, and nothing else does. */
class PublicLinksTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake(config('drive.disk'));
        $this->owner = User::factory()->create(['name' => 'Ada']);
        $this->acme = Organization::factory()->create();
        $this->acme->addMember($this->owner, OrganizationRole::Owner);
        $this->actingAs($this->owner->fresh());
    }

    private function publish(DriveItem $item): string
    {
        $url = $this->patchJson("/drive/items/{$item->id}/sharing/link", ['public' => true, 'link_role' => 'viewer'])->assertOk()->json('publicUrl');
        $this->assertNotNull($url);

        return parse_url($url, PHP_URL_PATH);
    }

    private function file(string $name, string $content, array $extra = []): DriveItem
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create(['name' => $name, 'size' => strlen($content), ...$extra]);
        Storage::disk($file->disk)->put($file->path, $content);

        return $file;
    }

    public function test_a_shared_folder_shows_what_is_inside_and_nothing_else(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->owner, 'owner')->create(['name' => 'Press kit']);
        $inner = DriveItem::factory()->folder()->for($this->owner, 'owner')->create(['name' => 'Logos', 'parent_id' => $folder->id]);
        $logo = $this->file('logo.png', 'png-bytes', ['parent_id' => $inner->id, 'mime_type' => 'image/png']);
        $this->file('old.txt', 'x', ['parent_id' => $folder->id, 'trashed_at' => now()]);
        $private = $this->file('salaries.txt', 'secret');
        $path = $this->publish($folder);
        $token = basename($path);

        auth()->logout();
        $this->get($path)->assertOk()->assertHeader('X-Robots-Tag', 'noindex, nofollow')
            ->assertInertia(fn (Assert $page) => $page->component('public/show')->where('item.name', 'Press kit')->where('item.owner', 'Ada')->where('children.0.name', 'Logos')->has('children', 1));
        $this->get("/s/{$token}/items/{$inner->id}")->assertInertia(fn (Assert $page) => $page->where('children.0.name', 'logo.png'));
        $this->get("/s/{$token}/items/{$logo->id}")->assertInertia(fn (Assert $page) => $page->where('item.type', 'file')->where('path.0.name', 'Logos'));
        $this->assertSame('png-bytes', $this->get("/s/{$token}/raw/{$logo->id}?inline=1")->assertHeader('Content-Type', 'image/png')->streamedContent());

        $this->get("/s/{$token}/items/{$private->id}")->assertNotFound();
        $this->get("/s/{$token}/raw/{$private->id}")->assertNotFound();
        $this->get('/s/'.str_repeat('x', 32))->assertNotFound();

        // Turned off, or the folder trashed: the link stops working.
        $this->actingAs($this->owner->fresh())->patchJson("/drive/items/{$folder->id}/sharing/link", ['public' => false, 'link_role' => null])->assertJsonPath('publicUrl', null);
        auth()->logout();
        $this->get($path)->assertNotFound();
    }

    public function test_documents_spreadsheets_and_presentations_show_read_only_with_their_images(): void
    {
        $this->post('/docs', ['name' => 'Announcement']);
        $doc = DriveItem::where('name', 'Announcement')->sole();
        $image = $this->file('photo.png', 'img', ['parent_id' => $doc->id, 'attachment' => true, 'mime_type' => 'image/png']);
        $doc->document->update(['content' => ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Hello <script>alert(1)</script>']]],
            ['type' => 'image', 'attrs' => ['src' => "/drive/items/{$image->id}/download?inline=1"]],
        ]]]);
        $docPath = $this->publish($doc);

        $this->post('/sheets', ['name' => 'Numbers']);
        $sheet = DriveItem::where('name', 'Numbers')->sole();
        $sheet->document->update(['content' => ['type' => 'spreadsheet', 'sheets' => [['id' => 's1', 'name' => 'Sheet1', 'cells' => ['0:0' => ['v' => '2'], '0:1' => ['v' => '=A1*21']], 'cols' => []]]]]);
        $sheetPath = $this->publish($sheet);

        $this->post('/slides', ['name' => 'Pitch']);
        $deck = DriveItem::where('name', 'Pitch')->sole();
        $deckPath = $this->publish($deck);

        auth()->logout();
        $html = $this->get($docPath)->assertOk()->viewData('page')['props']['html'];
        $this->assertStringContainsString('Hello &lt;script&gt;', $html);
        $token = basename($docPath);
        $this->assertStringContainsString("/s/{$token}/raw/{$image->id}?inline=1", $html, 'images point at the public link');
        $this->assertSame('img', $this->get("/s/{$token}/raw/{$image->id}?inline=1")->streamedContent());
        $this->get("/s/{$token}/export")->assertOk()->assertHeader('Content-Type', 'text/html; charset=utf-8');

        $this->assertStringContainsString('>42<', $this->get($sheetPath)->viewData('page')['props']['html'], 'formulas are worked out');
        $this->get('/s/'.basename($sheetPath).'/export')->assertOk()->assertDownload('Numbers.xlsx');
        $this->get($deckPath)->assertInertia(fn (Assert $page) => $page->where('presentation.slides.0.layout', 'title'));
    }
}
