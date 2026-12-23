<?php

namespace Tests\Feature\Docs;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Models\DocumentVersion;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class VersionTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private DriveItem $document;

    protected function setUp(): void
    {
        parent::setUp();

        config(['collab.secret' => 'shared-secret']);
        $this->owner = User::factory()->create(['name' => 'Olivia']);
        $this->actingAs($this->owner)->post('/docs');
        $this->document = DriveItem::firstWhere('type', DriveItemType::Document);
    }

    private static function content(string $text): array
    {
        return ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $text]]]]];
    }

    private function save(string $text): void
    {
        $version = $this->document->document->fresh()->version;
        $this->putJson("/docs/{$this->document->id}/content", ['content' => self::content($text), 'version' => $version])->assertOk();
    }

    public function test_edits_in_one_session_extend_a_single_version(): void
    {
        $this->save('First');
        $this->travel(3)->minutes();
        $this->save('Second');

        $this->getJson("/docs/{$this->document->id}/versions")
            ->assertJsonCount(1, 'versions')
            ->assertJsonPath('versions.0.current', true)
            ->assertJsonPath('versions.0.editors.0.name', 'Olivia');
    }

    public function test_a_quiet_spell_or_a_long_session_starts_a_new_version(): void
    {
        $this->save('Morning');
        $this->travel(DocumentVersion::QUIET_MINUTES + 1)->minutes();
        $this->save('Afternoon');

        for ($minute = 0; $minute <= DocumentVersion::SESSION_MINUTES; $minute += 5) {
            $this->travel(5)->minutes();
            $this->save("Edit {$minute}");
        }

        $this->assertSame(3, $this->document->versions()->count());
    }

    public function test_a_version_shows_its_content_and_the_one_before(): void
    {
        $this->save('Draft');
        $this->travel(DocumentVersion::QUIET_MINUTES + 1)->minutes();
        $this->save('Final');

        $versions = $this->getJson("/docs/{$this->document->id}/versions")->json('versions');

        $this->getJson("/docs/{$this->document->id}/versions/{$versions[0]['id']}")
            ->assertJsonPath('content', self::content('Final'))
            ->assertJsonPath('previous', self::content('Draft'));
        $this->getJson("/docs/{$this->document->id}/versions/{$versions[1]['id']}")->assertJsonPath('previous', null);
    }

    public function test_named_and_checkpoint_versions_are_never_extended(): void
    {
        $this->save('Before');
        $this->postJson("/docs/{$this->document->id}/versions", ['content' => self::content('Before'), 'name' => 'Sent to client'])
            ->assertCreated()
            ->assertJsonPath('versions.0.name', 'Sent to client');

        $this->save('After');

        $this->getJson("/docs/{$this->document->id}/versions")
            ->assertJsonCount(2, 'versions')
            ->assertJsonPath('versions.1.name', 'Sent to client');
    }

    public function test_renaming_a_version_closes_it(): void
    {
        $this->save('One');
        $id = $this->getJson("/docs/{$this->document->id}/versions")->json('versions.0.id');

        $this->patchJson("/docs/{$this->document->id}/versions/{$id}", ['name' => 'Kick-off'])->assertJsonPath('versions.0.name', 'Kick-off');
        $this->save('Two');

        $this->assertSame(2, $this->document->versions()->count());
    }

    public function test_a_version_can_be_copied_into_a_new_document(): void
    {
        $this->save('Original wording');
        $id = $this->getJson("/docs/{$this->document->id}/versions")->json('versions.0.id');

        $url = $this->postJson("/docs/{$this->document->id}/versions/{$id}/copy")->assertCreated()->json('url');

        $copy = DriveItem::where('type', DriveItemType::Document)->where('id', '!=', $this->document->id)->first();
        $this->assertStringEndsWith("/docs/{$copy->id}", $url);
        $this->assertSame(self::content('Original wording'), $copy->document->content);
    }

    public function test_the_collaboration_server_credits_the_last_editor(): void
    {
        $editor = User::factory()->create(['name' => 'Ed']);

        $this->withToken('shared-secret')
            ->putJson("/internal/collab/documents/{$this->document->id}", ['state' => 'AA', 'content' => self::content('Live'), 'user_id' => $editor->id])
            ->assertNoContent();

        $this->assertSame([$editor->id], $this->document->versions()->first()->editors);
    }

    public function test_only_editors_see_history(): void
    {
        $this->save('Secret first draft');
        $id = $this->getJson("/docs/{$this->document->id}/versions")->json('versions.0.id');
        $commenter = User::factory()->create();
        $this->document->shares()->create(['user_id' => $commenter->id, 'role' => DriveRole::Commenter]);

        $this->actingAs($commenter)->getJson("/docs/{$this->document->id}/versions")->assertForbidden();
        $this->getJson("/docs/{$this->document->id}/versions/{$id}")->assertForbidden();
        $this->postJson("/docs/{$this->document->id}/versions/{$id}/copy")->assertForbidden();
    }

    public function test_versions_cannot_be_read_through_another_document(): void
    {
        $this->save('Private');
        $id = $this->getJson("/docs/{$this->document->id}/versions")->json('versions.0.id');
        $this->post('/docs');
        $other = DriveItem::where('type', DriveItemType::Document)->where('id', '!=', $this->document->id)->first();

        $this->getJson("/docs/{$other->id}/versions/{$id}")->assertNotFound();
    }
}
