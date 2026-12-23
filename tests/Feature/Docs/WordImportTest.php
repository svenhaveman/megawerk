<?php

namespace Tests\Feature\Docs;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Opening a Word file from Drive: a document is made next to it once, and the browser fills it. */
class WordImportTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_word_file_opens_as_a_document_next_to_it_once(): void
    {
        Storage::fake(config('drive.disk'));
        $user = User::factory()->create();
        $this->actingAs($user);
        $folder = DriveItem::factory()->folder()->for($user, 'owner')->create();
        $file = DriveItem::factory()->for($user, 'owner')->create(['name' => 'Contract.docx', 'parent_id' => $folder->id]);

        $created = $this->postJson("/docs/import/{$file->id}")->assertCreated()->assertJsonPath('existing', false);
        $document = DriveItem::where('type', DriveItemType::Document)->sole();
        $this->assertSame(['Contract', $folder->id, $file->id], [$document->name, $document->parent_id, $document->source_id]);
        $this->assertSame(route('drive.items.download', $file), $created->json('file'));

        // The browser saves what it converted; opening the file again goes to the same document.
        $this->putJson("/docs/{$document->id}/content", ['content' => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Signed']]]]], 'version' => $created->json('version')])->assertOk();
        $this->postJson("/docs/import/{$file->id}")->assertOk()->assertJsonPath('existing', true)->assertJsonPath('url', route('docs.show', $document));

        $this->postJson('/docs/import/'.DriveItem::factory()->for($user, 'owner')->create(['name' => 'notes.txt'])->id)->assertNotFound();
        $this->actingAs(User::factory()->create())->postJson("/docs/import/{$file->id}")->assertForbidden();
    }

    /** Spaces at the edges of a run ("has " before a bold word) are part of the text, over HTTP and from the collaboration server. */
    public function test_saved_content_keeps_its_spaces_and_empty_strings(): void
    {
        config(['collab.secret' => 'shared-secret']);
        $user = User::factory()->create();
        $this->actingAs($user);
        $this->post('/docs', ['name' => 'Spaces']);
        $document = DriveItem::where('type', DriveItemType::Document)->sole();
        $runs = [['type' => 'text', 'text' => 'This has '], ['type' => 'text', 'text' => 'bold', 'marks' => [['type' => 'bold']]], ['type' => 'text', 'text' => ' text.']];
        $content = ['type' => 'doc', 'content' => [['type' => 'paragraph', 'attrs' => ['textAlign' => ''], 'content' => $runs]]];

        $this->putJson("/docs/{$document->id}/content", ['content' => $content, 'version' => 0])->assertOk();
        $this->assertSame($content, $document->document->fresh()->content);

        $this->withToken('shared-secret')->putJson("/internal/collab/documents/{$document->id}", ['state' => 'AA', 'content' => $content])->assertNoContent();
        $this->assertSame(' text.', $document->document->fresh()->content['content'][0]['content'][2]['text']);
    }
}
