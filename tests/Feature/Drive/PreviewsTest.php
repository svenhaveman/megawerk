<?php

namespace Tests\Feature\Drive;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Enums\OrganizationRole;
use App\Models\Document;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Process\ExecutableFinder;
use Tests\TestCase;

class PreviewsTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private User $colleague;

    private Organization $organization;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(config('drive.disk'));
        config(['collab.secret' => 'shared-secret']);

        $this->organization = Organization::factory()->create();
        $this->owner = User::factory()->create();
        $this->colleague = User::factory()->create();
        $this->organization->addMember($this->owner, OrganizationRole::Owner);
        $this->organization->addMember($this->colleague, OrganizationRole::Member);
    }

    private function document(array $blocks): DriveItem
    {
        $this->actingAs($this->owner)->post('/docs');
        $item = DriveItem::where('type', DriveItemType::Document)->latest('id')->first();
        $this->putJson("/docs/{$item->id}/content", ['content' => ['type' => 'doc', 'content' => $blocks], 'version' => 0])->assertOk();

        return $item;
    }

    private static function paragraph(string $text): array
    {
        return ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $text]]];
    }

    private function image(string $mime = 'image/png', int $width = 1200, int $height = 800): DriveItem
    {
        $file = DriveItem::factory()->for($this->owner, 'owner')->create(['name' => 'photo.png', 'mime_type' => $mime]);
        $image = imagecreatetruecolor($width, $height);
        imagefill($image, 0, 0, imagecolorallocate($image, 200, 40, 40));
        ob_start();
        imagepng($image);
        Storage::disk($file->disk)->put($file->path, ob_get_clean());

        return $file;
    }

    public function test_only_people_who_may_open_an_item_see_its_preview(): void
    {
        $document = $this->document([self::paragraph('Salaries 2027')]);
        $image = $this->image();
        $outsider = User::factory()->create();
        Organization::factory()->create()->addMember($outsider, OrganizationRole::Owner);
        // A share from before they left counts no more than none.
        $document->shares()->create(['user_id' => $outsider->id, 'role' => DriveRole::Viewer]);

        foreach (["/drive/items/{$document->id}/preview", "/drive/items/{$image->id}/thumbnail"] as $url) {
            $this->actingAs($this->owner)->get($url)->assertOk();
            $this->actingAs($this->colleague)->get($url)->assertForbidden();
            $this->actingAs($outsider)->get($url)->assertForbidden();
            auth()->logout();
            $this->get($url)->assertRedirect('/login');
        }

        // Shared with them, or with everyone in the organization by link: the same as opening it.
        $document->shares()->create(['user_id' => $this->colleague->id, 'role' => DriveRole::Viewer]);
        $image->update(['link_role' => 'viewer']);
        $this->actingAs($this->colleague)->get("/drive/items/{$document->id}/preview")->assertOk()->assertJsonPath('content.0.content.0.text', 'Salaries 2027');
        $this->actingAs($this->colleague)->get("/drive/items/{$image->id}/thumbnail")->assertOk();
    }

    public function test_previews_are_kept_by_the_browser_only(): void
    {
        $document = $this->document([self::paragraph('Hello')]);

        $cache = $this->get("/drive/items/{$document->id}/preview?v=1")->headers->get('Cache-Control');

        $this->assertStringContainsString('private', $cache);
        $this->assertStringNotContainsString('public', $cache);
    }

    public function test_a_document_shows_the_top_of_its_first_page_and_follows_each_edit(): void
    {
        $document = $this->document([
            ['type' => 'heading', 'attrs' => ['level' => 1], 'content' => [['type' => 'text', 'text' => 'Plan']]],
            self::paragraph('First page'),
            ['type' => 'pageBreak'],
            self::paragraph('Second page'),
        ]);

        $preview = $this->get("/drive/items/{$document->id}/preview")->assertOk()->json();
        $this->assertSame(['heading', 'paragraph'], array_column($preview['content'], 'type'));

        $before = $document->fresh()->updated_at;
        $this->travel(1)->minute();
        $this->putJson("/docs/{$document->id}/content", ['content' => ['type' => 'doc', 'content' => [self::paragraph('Rewritten')]], 'version' => 1])->assertOk();

        $this->get("/drive/items/{$document->id}/preview")->assertJsonPath('content.0.content.0.text', 'Rewritten');
        // The cards ask for the preview by the item's last change, so the change shows at once.
        $this->assertTrue($document->fresh()->updated_at->isAfter($before));
    }

    public function test_long_documents_are_cut_to_what_a_thumbnail_shows(): void
    {
        $document = $this->document(array_fill(0, 500, self::paragraph(str_repeat('word ', 40))));

        $preview = $this->get("/drive/items/{$document->id}/preview")->json();

        $this->assertLessThan(30, count($preview['content']));
    }

    public function test_items_made_before_previews_get_one_on_first_view(): void
    {
        $document = $this->document([self::paragraph('Old document')]);
        Document::whereKey($document->id)->toBase()->update(['preview' => null]);

        $this->get("/drive/items/{$document->id}/preview")->assertOk()->assertJsonPath('content.0.content.0.text', 'Old document');

        $this->assertNotNull(Document::whereKey($document->id)->toBase()->value('preview'));
    }

    public function test_a_presentation_shows_its_first_slide_that_is_not_skipped(): void
    {
        $this->actingAs($this->owner)->post('/slides');
        $item = DriveItem::firstWhere('type', DriveItemType::Presentation);
        $slide = fn (string $id, bool $hidden) => ['id' => $id, 'layout' => 'blank', 'background' => null, 'hidden' => $hidden, 'transition' => 'none', 'notes' => null, 'elements' => []];
        $this->putJson("/slides/{$item->id}/content", ['content' => ['type' => 'presentation', 'theme' => 'paper', 'slides' => [$slide('a', true), $slide('b', false)]], 'version' => 0])->assertOk();

        $this->get("/drive/items/{$item->id}/preview")->assertJsonPath('slide.id', 'b')->assertJsonPath('theme', 'paper');
    }

    public function test_a_spreadsheet_shows_the_formulas_the_editor_worked_out(): void
    {
        $this->actingAs($this->owner)->post('/sheets');
        $item = DriveItem::firstWhere('type', DriveItemType::Spreadsheet);
        $content = ['type' => 'spreadsheet', 'sheets' => [['id' => 's1', 'name' => 'Sheet1', 'cols' => [], 'cells' => ['0:0' => ['v' => '2'], '0:1' => ['v' => '=A1*2']]]]];

        // Saved without the editor's preview: what was typed shows, formulas stay empty.
        $this->putJson("/sheets/{$item->id}/content", ['content' => $content, 'version' => 0])->assertOk();
        $this->get("/drive/items/{$item->id}/preview")->assertJsonPath('cells.0:0.t', '2')->assertJsonPath('cells.0:1', null)->assertJsonPath('computed', false);

        $preview = ['type' => 'spreadsheet', 'cols' => [100, 100], 'rows' => [21], 'cells' => ['0:0' => ['t' => '2', 'a' => 'right'], '0:1' => ['t' => '4', 'a' => 'right', 'onclick' => 'x'], '9:9' => ['t' => 'outside']], 'merges' => [], 'computed' => true];
        $this->putJson("/sheets/{$item->id}/content", ['content' => $content, 'preview' => $preview, 'version' => 1])->assertOk();

        $stored = $this->get("/drive/items/{$item->id}/preview")->assertJsonPath('cells.0:1', ['t' => '4', 'a' => 'right'])->json();
        $this->assertArrayNotHasKey('9:9', $stored['cells']);
    }

    public function test_the_collaboration_server_sends_spreadsheet_previews_with_the_shared_secret_only(): void
    {
        $this->actingAs($this->owner)->post('/sheets');
        $item = DriveItem::firstWhere('type', DriveItemType::Spreadsheet);
        $url = "/internal/collab/documents/{$item->id}";
        $preview = ['type' => 'spreadsheet', 'cols' => [100], 'rows' => [21], 'cells' => ['0:0' => ['t' => '42']], 'merges' => []];

        // Loaded with a preview whose formulas weren't worked out: the server is asked for one.
        $this->withToken('shared-secret')->getJson($url)->assertJsonPath('preview_stale', true);
        $this->withToken('wrong')->putJson("{$url}/preview", ['preview' => $preview])->assertForbidden();
        $this->withToken('shared-secret')->putJson("{$url}/preview", ['preview' => $preview])->assertNoContent();

        $this->withToken('shared-secret')->getJson($url)->assertJsonPath('preview_stale', false);
        $this->actingAs($this->owner)->get("/drive/items/{$item->id}/preview")->assertJsonPath('cells.0:0.t', '42');
    }

    public function test_an_image_thumbnail_is_made_once_and_again_after_a_new_version(): void
    {
        $file = $this->image();
        $disk = Storage::disk($file->disk);

        $response = $this->actingAs($this->owner)->get("/drive/items/{$file->id}/thumbnail")->assertOk()->assertHeader('Content-Type', 'image/webp');
        $thumbnail = $file->fresh()->thumbnail;
        $this->assertSame([640, 427], array_slice(getimagesizefromstring($response->streamedContent()), 0, 2));
        $this->get("/drive/items/{$file->id}/thumbnail")->assertOk();
        $this->assertSame($thumbnail, $file->fresh()->thumbnail);

        // New bytes: the old thumbnail goes, and a new one is made on the next view.
        $disk->put('users/new-version', $disk->get($file->path));
        $file->fresh()->update(['path' => 'users/new-version']);
        $disk->assertMissing($thumbnail);
        $this->assertNull($file->fresh()->thumbnail);
        $this->get("/drive/items/{$file->id}/thumbnail")->assertOk();

        $file->fresh()->purge();
        $this->assertSame([], $disk->allFiles('thumbnails'));
    }

    public function test_files_without_a_picture_keep_their_icon(): void
    {
        $text = DriveItem::factory()->for($this->owner, 'owner')->create();
        $broken = DriveItem::factory()->for($this->owner, 'owner')->create(['mime_type' => 'image/png']);
        Storage::disk($broken->disk)->put($broken->path, 'not an image');

        $this->actingAs($this->owner)->get("/drive/items/{$text->id}/thumbnail")->assertNotFound();
        $this->get("/drive/items/{$broken->id}/thumbnail")->assertNotFound();
        // Not tried again on every view.
        $this->assertSame('', $broken->fresh()->thumbnail);
    }

    public function test_a_pdf_thumbnail_is_its_first_page(): void
    {
        if ((new ExecutableFinder)->find('pdftoppm') === null) {
            $this->markTestSkipped('Poppler (pdftoppm) is not installed.');
        }
        $file = DriveItem::factory()->for($this->owner, 'owner')->create(['name' => 'a.pdf', 'mime_type' => 'application/pdf']);
        Storage::disk($file->disk)->put($file->path, self::pdf());

        $response = $this->actingAs($this->owner)->get("/drive/items/{$file->id}/thumbnail")->assertOk();

        // A US Letter page, portrait, at thumbnail size.
        [$width, $height] = getimagesizefromstring($response->streamedContent());
        $this->assertSame(640, $height);
        $this->assertEqualsWithDelta(494, $width, 2);
    }

    /** A one-page PDF with a line of text. */
    private static function pdf(): string
    {
        $text = 'BT /F1 24 Tf 72 720 Td (Invoice) Tj ET';
        $objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
            '<< /Length '.strlen($text)." >>\nstream\n{$text}\nendstream",
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        ];
        $pdf = "%PDF-1.4\n";
        $offsets = [];
        foreach ($objects as $index => $object) {
            $offsets[] = strlen($pdf);
            $pdf .= ($index + 1)." 0 obj\n{$object}\nendobj\n";
        }
        $xref = strlen($pdf);

        return $pdf.'xref'."\n0 ".(count($objects) + 1)."\n0000000000 65535 f \n"
            .implode('', array_map(fn (int $offset) => sprintf("%010d 00000 n \n", $offset), $offsets))
            .'trailer'."\n<< /Size ".(count($objects) + 1)." /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF";
    }
}
