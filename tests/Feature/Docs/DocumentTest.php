<?php

namespace Tests\Feature\Docs;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Models\User;
use App\Support\Docs\HtmlExport;
use App\Support\Search\PlainText;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class DocumentTest extends TestCase
{
    use RefreshDatabase;

    private const CONTENT = ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Hello']]]]];

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(config('drive.disk'));
        $this->user = User::factory()->create();
        $this->actingAs($this->user);
    }

    private function newDocument(array $attributes = []): DriveItem
    {
        $this->post('/docs', $attributes);

        return DriveItem::where('type', DriveItemType::Document)->latest('id')->firstOrFail();
    }

    public function test_a_new_document_appears_in_drive_and_opens_in_the_editor(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->user, 'owner')->create();

        $this->post('/docs', ['parent_id' => $folder->id])->assertRedirect();
        $document = DriveItem::firstWhere('type', DriveItemType::Document);

        $this->assertSame('Untitled document', $document->name);
        $this->get("/drive/folders/{$folder->id}")->assertInertia(fn (Assert $page) => $page->where('items.0.type', 'document'));
        $this->get("/docs/{$document->id}")->assertInertia(fn (Assert $page) => $page
            ->component('docs/show')
            ->where('document.version', 0)
            ->where('document.content', null));
    }

    public function test_templates_start_with_their_content(): void
    {
        $document = $this->newDocument(['template' => 'meeting-notes']);

        $this->assertSame('Meeting notes', $document->name);
        $this->assertSame('heading', $document->document->content['content'][0]['type']);
        $this->post('/docs', ['template' => '../../.env'])->assertSessionHasErrors('template');
    }

    public function test_saving_bumps_the_version_and_stale_saves_are_refused(): void
    {
        $document = $this->newDocument();

        $this->putJson("/docs/{$document->id}/content", ['content' => self::CONTENT, 'version' => 0])
            ->assertOk()
            ->assertJsonPath('version', 1);

        $this->putJson("/docs/{$document->id}/content", ['content' => self::CONTENT, 'version' => 0])
            ->assertConflict()
            ->assertJsonPath('version', 1);

        $this->assertSame(self::CONTENT, $document->document->fresh()->content);
    }

    public function test_page_setup_and_page_breaks_are_kept_and_exported(): void
    {
        $document = $this->newDocument();
        $page = ['size' => 'letter', 'orientation' => 'landscape', 'margins' => ['top' => 1, 'bottom' => 1, 'left' => 2, 'right' => 2], 'color' => '#fff8e1'];
        $content = ['type' => 'doc', 'page' => $page, 'content' => [...self::CONTENT['content'], ['type' => 'pageBreak'], ...self::CONTENT['content']]];

        $this->putJson("/docs/{$document->id}/content", ['content' => $content, 'version' => 0])->assertOk();

        $this->assertSame($page, $document->document->fresh()->content['page']);
        $this->assertStringContainsString('<div style="break-after: page"></div>', HtmlExport::page('Doc', $content));
    }

    public function test_links_to_headings_and_bookmarks_work_in_exported_pages(): void
    {
        $html = HtmlExport::page('Doc', ['type' => 'doc', 'content' => [
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Go', 'marks' => [['type' => 'link', 'attrs' => ['href' => '#h_end']]]], ['type' => 'bookmark', 'attrs' => ['id' => 'b_1']]]],
            ['type' => 'heading', 'attrs' => ['level' => 2, 'id' => 'h_end'], 'content' => [['type' => 'text', 'text' => 'End']]],
            ['type' => 'heading', 'attrs' => ['level' => 2, 'id' => '"><script>'], 'content' => [['type' => 'text', 'text' => 'Bad']]],
        ]]);

        $this->assertStringContainsString('<a href="#h_end">Go</a><span id="b_1"></span>', $html);
        $this->assertStringContainsString('<h2 id="h_end">End</h2>', $html);
        $this->assertStringContainsString('<h2>Bad</h2>', $html);
    }

    public function test_exported_images_keep_alt_text_size_and_border(): void
    {
        $html = HtmlExport::page('Doc', ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [
            ['type' => 'image', 'attrs' => ['src' => 'https://example.com/a.png', 'alt' => 'A <chart>', 'width' => 320, 'borderWidth' => 2, 'borderColor' => '#ff0000']],
            ['type' => 'image', 'attrs' => ['src' => 'https://example.com/b.png', 'borderWidth' => 2, 'borderColor' => 'red;background:url(x)']],
        ]]]]);

        $this->assertStringContainsString('<img src="https://example.com/a.png" alt="A &lt;chart&gt;" style="width:320px;border:2px solid #ff0000">', $html);
        $this->assertStringContainsString('<img src="https://example.com/b.png" alt="" style="border:2px solid #000">', $html);
    }

    public function test_footnotes_are_numbered_in_exports_and_found_by_search(): void
    {
        $doc = ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [
            ['type' => 'text', 'text' => 'Claim'], ['type' => 'footnote', 'attrs' => ['id' => 'fn_1', 'text' => 'Source: <annual report>']],
        ]]]];

        $html = HtmlExport::page('Doc', $doc);
        $this->assertStringContainsString('Claim<sup>1</sup>', $html);
        $this->assertStringContainsString('<li>Source: &lt;annual report&gt;</li>', $html);
        $this->assertStringContainsString('annual report', PlainText::of($doc));
    }

    public function test_content_must_be_a_document(): void
    {
        $document = $this->newDocument();

        $this->putJson("/docs/{$document->id}/content", ['content' => ['type' => 'paragraph'], 'version' => 0])
            ->assertJsonValidationErrors('content.type');
    }

    public function test_other_users_cannot_open_or_save_a_document(): void
    {
        $document = $this->newDocument();
        $this->actingAs(User::factory()->create());

        $this->get("/docs/{$document->id}")->assertForbidden();
        $this->putJson("/docs/{$document->id}/content", ['content' => self::CONTENT, 'version' => 0])->assertForbidden();
        $this->post("/docs/{$document->id}/copy")->assertForbidden();
        $this->postJson("/docs/{$document->id}/images", ['name' => 'a.png', 'size' => 10, 'mime_type' => 'image/png'])->assertForbidden();
    }

    public function test_files_are_not_opened_as_documents(): void
    {
        $file = DriveItem::factory()->for($this->user, 'owner')->create();

        $this->get("/docs/{$file->id}")->assertNotFound();
    }

    public function test_making_a_copy_duplicates_the_content(): void
    {
        $document = $this->newDocument(['name' => 'Plan']);
        $this->putJson("/docs/{$document->id}/content", ['content' => self::CONTENT, 'version' => 0]);

        $this->post("/docs/{$document->id}/copy");

        $copy = DriveItem::firstWhere('name', 'Copy of Plan');
        $this->assertSame(self::CONTENT, $copy->document->content);
    }

    public function test_images_are_attachments_hidden_from_drive_and_removed_with_the_document(): void
    {
        $document = $this->newDocument();

        $response = $this->postJson("/docs/{$document->id}/images", ['name' => 'chart.png', 'size' => 5, 'mime_type' => 'image/png'])->assertOk();
        $image = DriveItem::findOrFail($response->json('id'));
        $this->call('PUT', $response->json('upload_url'), content: 'image');
        $this->postJson("/drive/uploads/{$image->id}/complete")->assertOk();

        $this->get('/drive/recent')->assertInertia(fn (Assert $page) => $page->has('items', 1)->where('items.0.id', $document->id));
        $this->get($response->json('src'))->assertOk();

        $this->delete("/drive/items/{$document->id}");
        $this->delete("/drive/items/{$document->id}/force");

        $this->assertModelMissing($image);
        Storage::disk($image->disk)->assertMissing($image->path);
    }

    public function test_only_images_can_be_placed_in_a_document(): void
    {
        $document = $this->newDocument();

        $this->postJson("/docs/{$document->id}/images", ['name' => 'x.html', 'size' => 5, 'mime_type' => 'text/html'])
            ->assertJsonValidationErrors('mime_type');
    }

    public function test_the_docs_home_lists_and_searches_documents(): void
    {
        $this->newDocument(['name' => 'Budget 2027']);
        $this->newDocument(['name' => 'Team offsite']);
        DriveItem::factory()->for($this->user, 'owner')->create(['name' => 'Budget.xlsx']);

        $this->get('/docs?q=budget')->assertInertia(fn (Assert $page) => $page
            ->component('docs/index')
            ->has('documents', 1)
            ->where('documents.0.name', 'Budget 2027'));
    }
}
