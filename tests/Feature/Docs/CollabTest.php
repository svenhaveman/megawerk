<?php

namespace Tests\Feature\Docs;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Models\DriveItem;
use App\Models\User;
use App\Support\CollabToken;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class CollabTest extends TestCase
{
    use RefreshDatabase;

    private const CONTENT = ['type' => 'doc', 'content' => [['type' => 'paragraph']]];

    private User $owner;

    private DriveItem $document;

    protected function setUp(): void
    {
        parent::setUp();

        config(['collab.url' => 'ws://collab.test', 'collab.secret' => 'shared-secret']);
        $this->owner = User::factory()->create();
        $this->actingAs($this->owner)->post('/docs');
        $this->document = DriveItem::firstWhere('type', DriveItemType::Document);
    }

    private function claims(string $token): array
    {
        [$claims, $signature] = explode('.', $token);
        $this->assertSame(CollabToken::sign($claims), $signature);

        return json_decode(base64_decode(strtr($claims, '-_', '+/')), true);
    }

    public function test_the_token_carries_the_document_and_the_role(): void
    {
        $viewer = User::factory()->create();
        $this->document->shares()->create(['user_id' => $viewer->id, 'role' => DriveRole::Viewer]);

        $owner = $this->claims($this->postJson("/docs/{$this->document->id}/collab-token")->json('token'));
        $view = $this->claims($this->actingAs($viewer)->postJson("/docs/{$this->document->id}/collab-token")->json('token'));

        $this->assertSame([$this->document->id, 'owner'], [$owner['doc'], $owner['role']]);
        $this->assertSame('viewer', $view['role']);
        $this->assertGreaterThan(time(), $view['exp']);
    }

    public function test_strangers_get_no_token(): void
    {
        $this->actingAs(User::factory()->create())->postJson("/docs/{$this->document->id}/collab-token")->assertForbidden();
    }

    public function test_the_editor_page_gets_the_role_and_server_url(): void
    {
        $this->get("/docs/{$this->document->id}")->assertInertia(fn (Assert $page) => $page
            ->where('document.role', 'owner')
            ->where('collabUrl', 'ws://collab.test'));
    }

    public function test_the_server_loads_and_stores_with_the_shared_secret_only(): void
    {
        $url = "/internal/collab/documents/{$this->document->id}";

        $this->getJson($url)->assertForbidden();
        $this->withToken('wrong')->getJson($url)->assertForbidden();

        $this->withToken('shared-secret')->putJson($url, ['state' => 'AAEC', 'content' => self::CONTENT])->assertNoContent();
        $this->withToken('shared-secret')->getJson($url)->assertOk()->assertJson(['state' => 'AAEC', 'content' => self::CONTENT]);
        $this->assertSame(1, $this->document->document->fresh()->version);
    }

    public function test_saving_without_the_server_discards_the_stale_yjs_state(): void
    {
        $this->document->document->update(['ydoc' => 'AAEC']);
        $this->assertSame('AAEC', $this->document->document->fresh()->ydoc);

        $this->putJson("/docs/{$this->document->id}/content", ['content' => self::CONTENT, 'version' => 0])->assertOk();

        $this->assertNull($this->document->document->fresh()->ydoc);
    }

    public function test_viewers_cannot_save_or_add_images(): void
    {
        $viewer = User::factory()->create();
        $this->document->shares()->create(['user_id' => $viewer->id, 'role' => DriveRole::Commenter]);
        $this->actingAs($viewer);

        $this->putJson("/docs/{$this->document->id}/content", ['content' => self::CONTENT, 'version' => 0])->assertForbidden();
        $this->postJson("/docs/{$this->document->id}/images", ['name' => 'a.png', 'size' => 1, 'mime_type' => 'image/png'])->assertForbidden();
        $this->get("/docs/{$this->document->id}")->assertInertia(fn (Assert $page) => $page->where('document.role', 'commenter'));
    }
}
