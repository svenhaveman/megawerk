<?php

namespace Tests\Feature\Slides;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Enums\OrganizationRole;
use App\Mail\CommentMail;
use App\Mail\ItemSharedMail;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Slides: presentations in Drive, saved, shared, commented on, copied and given images. */
class PresentationTest extends TestCase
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

    private function newPresentation(array $attributes = []): DriveItem
    {
        $this->post('/slides', $attributes)->assertRedirect();

        return DriveItem::where('type', DriveItemType::Presentation)->latest('id')->firstOrFail();
    }

    private static function content(string $title): array
    {
        return ['type' => 'presentation', 'theme' => 'midnight', 'slides' => [[
            'id' => 's1', 'layout' => 'title', 'background' => null, 'hidden' => false, 'transition' => 'fade', 'notes' => null,
            'elements' => [['id' => 'a', 'kind' => 'text', 'role' => 'title', 'x' => 80, 'y' => 160, 'w' => 800, 'h' => 130, 'rot' => 0, 'z' => 1,
                'doc' => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $title]]]]]]],
        ]]];
    }

    public function test_a_new_presentation_lives_in_drive_with_a_title_slide(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->owner, 'owner')->create();
        $presentation = $this->newPresentation(['parent_id' => $folder->id]);

        $this->assertSame(['Untitled presentation', 'application/vnd.megawerk.presentation'], [$presentation->name, $presentation->mime_type]);
        $this->get("/drive/folders/{$folder->id}")->assertInertia(fn (Assert $page) => $page->where('items.0.type', 'presentation'));
        $this->get("/slides/{$presentation->id}")->assertInertia(fn (Assert $page) => $page
            ->component('slides/show')
            ->where('presentation.content.slides.0.layout', 'title')
            ->where('presentation.content.slides.0.elements.0.role', 'title')
            ->where('presentation.role', 'owner'));
    }

    public function test_saving_keeps_the_slides_and_refuses_stale_versions_and_other_content(): void
    {
        $presentation = $this->newPresentation();

        $this->putJson("/slides/{$presentation->id}/content", ['content' => self::content('Q3 review'), 'version' => 0])->assertOk()->assertJsonPath('version', 1);
        $this->putJson("/slides/{$presentation->id}/content", ['content' => self::content('stale'), 'version' => 0])->assertConflict();
        $this->putJson("/slides/{$presentation->id}/content", ['content' => ['type' => 'presentation', 'slides' => []], 'version' => 1])->assertJsonValidationErrors('content.slides');
        $this->putJson("/slides/{$presentation->id}/content", ['content' => ['type' => 'spreadsheet', 'sheets' => []], 'version' => 1])->assertJsonValidationErrors('content.type');

        $this->assertSame('Q3 review', $presentation->document->fresh()->content['slides'][0]['elements'][0]['doc']['content'][0]['content'][0]['text']);
        // The home page's card shows the first slide, fetched by the card itself.
        $this->get('/slides')->assertInertia(fn (Assert $page) => $page->component('slides/index')->where('presentations.0.id', $presentation->id));
        $this->get("/drive/items/{$presentation->id}/preview")->assertJsonPath('theme', 'midnight')->assertJsonPath('slide.id', 's1');
    }

    public function test_viewers_open_but_cannot_save_and_strangers_cannot_open(): void
    {
        $presentation = $this->newPresentation();
        $viewer = User::factory()->create();
        $presentation->shares()->create(['user_id' => $viewer->id, 'role' => DriveRole::Viewer]);

        $this->actingAs($viewer)->get("/slides/{$presentation->id}")->assertInertia(fn (Assert $page) => $page->where('presentation.role', 'viewer'));
        $this->putJson("/slides/{$presentation->id}/content", ['content' => self::content('x'), 'version' => 0])->assertForbidden();
        $this->postJson("/slides/{$presentation->id}/images", ['name' => 'a.png', 'size' => 1, 'mime_type' => 'image/png'])->assertForbidden();
        $this->actingAs(User::factory()->create())->get("/slides/{$presentation->id}")->assertForbidden();

        // A presentation isn't a document or a spreadsheet.
        $this->actingAs($this->owner)->get("/docs/{$presentation->id}")->assertNotFound();
        $this->get("/sheets/{$presentation->id}")->assertNotFound();
    }

    public function test_images_go_next_to_the_presentation_hidden_from_drive(): void
    {
        $presentation = $this->newPresentation();

        $response = $this->postJson("/slides/{$presentation->id}/images", ['name' => 'photo.jpg', 'size' => 5, 'mime_type' => 'image/jpeg'])->assertOk();
        $image = DriveItem::findOrFail($response->json('id'));
        $this->call('PUT', $response->json('upload_url'), content: 'image');
        $this->postJson("/drive/uploads/{$image->id}/complete")->assertOk();

        $this->assertSame($presentation->id, $image->parent_id);
        $this->get('/drive/recent')->assertInertia(fn (Assert $page) => $page->has('items', 1)->where('items.0.id', $presentation->id));
        $this->get($response->json('src'))->assertOk();
        $this->postJson("/slides/{$presentation->id}/images", ['name' => 'run.svg', 'size' => 5, 'mime_type' => 'image/svg+xml'])->assertJsonValidationErrors('mime_type');
    }

    public function test_comments_sit_on_a_slide_or_something_on_it(): void
    {
        Mail::fake();
        $presentation = $this->newPresentation();
        $commenter = User::factory()->create();
        $presentation->shares()->create(['user_id' => $commenter->id, 'role' => DriveRole::Commenter]);
        $url = "/slides/{$presentation->id}/comments";

        $this->actingAs($commenter)->postJson($url, ['body' => 'Bigger title?', 'anchor' => ['slide' => 'slide1', 'element' => 'el1']])
            ->assertCreated()->assertJsonPath('threads.0.anchor', ['slide' => 'slide1', 'element' => 'el1']);
        $this->postJson($url, ['body' => 'x', 'anchor' => ['exact' => 'text']])->assertJsonValidationErrors('anchor');

        Mail::assertSent(CommentMail::class, fn (CommentMail $mail) => $mail->hasTo($this->owner->email) && str_starts_with($mail->url, route('slides.show', $presentation)));
    }

    public function test_a_copy_and_a_version_copy_open_in_slides(): void
    {
        $presentation = $this->newPresentation(['name' => 'Pitch']);
        $this->putJson("/slides/{$presentation->id}/content", ['content' => self::content('Hello'), 'version' => 0]);

        $this->post("/slides/{$presentation->id}/copy")->assertRedirect();
        $copy = DriveItem::where('name', 'Copy of Pitch')->sole();
        $this->assertSame([DriveItemType::Presentation, 'midnight'], [$copy->type, $copy->document->content['theme']]);

        $version = $presentation->versions()->first();
        $this->postJson("/slides/{$presentation->id}/versions/{$version->id}/copy")->assertCreated()->assertJsonPath('url', fn (string $url) => str_contains($url, '/slides/'));
    }

    public function test_the_collaboration_server_loads_and_stores_presentations(): void
    {
        config(['collab.secret' => 'shared-secret', 'collab.url' => 'ws://collab.test']);
        $presentation = $this->newPresentation();
        $url = "/internal/collab/documents/{$presentation->id}";

        $this->withToken('shared-secret')->getJson($url)->assertJsonPath('type', 'presentation');
        $this->withToken('shared-secret')->putJson($url, ['state' => 'AA', 'content' => self::content('Live')])->assertNoContent();
        $this->withToken('shared-secret')->putJson($url, ['state' => 'AA', 'content' => ['type' => 'doc']])->assertUnprocessable();
        $this->postJson("/slides/{$presentation->id}/collab-token")->assertOk()->assertJsonStructure(['token']);
    }

    public function test_sharing_a_presentation_emails_a_link_to_slides(): void
    {
        Mail::fake();
        $organization = Organization::factory()->create();
        $organization->addMember($this->owner, OrganizationRole::Owner);
        $organization->addMember(User::factory()->create(['email' => 'grace@example.com']), OrganizationRole::Member);
        $presentation = $this->newPresentation();

        $this->actingAs($this->owner->fresh())->postJson("/drive/items/{$presentation->id}/sharing/people", ['email' => 'grace@example.com', 'role' => 'editor'])->assertOk();
        Mail::assertSent(ItemSharedMail::class, fn (ItemSharedMail $mail) => $mail->hasTo('grace@example.com') && $mail->url === route('slides.show', $presentation));
    }
}
