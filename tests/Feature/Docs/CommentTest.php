<?php

namespace Tests\Feature\Docs;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Mail\CommentMail;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class CommentTest extends TestCase
{
    use RefreshDatabase;

    private const ANCHOR = ['exact' => 'quarterly numbers', 'prefix' => 'the ', 'suffix' => ' look'];

    private User $owner;

    private User $commenter;

    private DriveItem $document;

    protected function setUp(): void
    {
        parent::setUp();

        Mail::fake();
        $this->owner = User::factory()->create();
        $this->commenter = User::factory()->create();
        $this->actingAs($this->owner)->post('/docs');
        $this->document = DriveItem::firstWhere('type', DriveItemType::Document);
        $this->document->shares()->create(['user_id' => $this->commenter->id, 'role' => DriveRole::Commenter]);
    }

    private function url(string $path = ''): string
    {
        return "/docs/{$this->document->id}/comments{$path}";
    }

    private function startThread(?User $as = null, array $extra = []): string
    {
        return $this->actingAs($as ?? $this->commenter)
            ->postJson($this->url(), ['body' => 'Can we double-check these?', 'anchor' => self::ANCHOR, ...$extra])
            ->assertCreated()
            ->json('threads.0.id');
    }

    public function test_commenters_start_threads_that_everyone_with_comment_access_sees(): void
    {
        $this->startThread();

        $this->actingAs($this->owner)->getJson($this->url())
            ->assertOk()
            ->assertJsonPath('threads.0.body', 'Can we double-check these?')
            ->assertJsonPath('threads.0.anchor', self::ANCHOR)
            ->assertJsonPath('threads.0.author.name', $this->commenter->name)
            ->assertJsonPath('threads.0.mine', false)
            ->assertJsonPath('canDeleteAny', true);
    }

    public function test_the_owner_is_emailed_about_new_threads(): void
    {
        $this->startThread();

        Mail::assertSent(CommentMail::class, fn (CommentMail $mail) => $mail->hasTo($this->owner->email) && ! $mail->mentioned);
        Mail::assertSentCount(1);
    }

    public function test_viewers_and_strangers_cannot_see_or_add_comments(): void
    {
        $viewer = User::factory()->create();
        $this->document->shares()->create(['user_id' => $viewer->id, 'role' => DriveRole::Viewer]);

        $this->actingAs($viewer)->getJson($this->url())->assertForbidden();
        $this->postJson($this->url(), ['body' => 'Hi', 'anchor' => self::ANCHOR])->assertForbidden();
        $this->actingAs(User::factory()->create())->getJson($this->url())->assertForbidden();
    }

    public function test_replies_notify_the_thread_and_reopen_it(): void
    {
        $thread = $this->startThread();
        $this->actingAs($this->owner)->postJson($this->url("/{$thread}/resolve"))->assertJsonPath('threads.0.resolved', true);
        Mail::fake();

        $this->postJson($this->url("/{$thread}/replies"), ['body' => 'Fixed in the latest draft.'])
            ->assertCreated()
            ->assertJsonPath('threads.0.resolved', false)
            ->assertJsonPath('threads.0.replies.0.body', 'Fixed in the latest draft.');

        Mail::assertSent(CommentMail::class, fn (CommentMail $mail) => $mail->hasTo($this->commenter->email));
        Mail::assertNotSent(CommentMail::class, fn (CommentMail $mail) => $mail->hasTo($this->owner->email));
    }

    public function test_mentions_notify_people_with_access_and_refuse_everyone_else(): void
    {
        $editor = User::factory()->create();
        $this->document->shares()->create(['user_id' => $editor->id, 'role' => DriveRole::Editor]);
        $stranger = User::factory()->create();

        $this->startThread(extra: ['body' => "@{$editor->name} can you check?", 'mentions' => [$editor->id]]);
        Mail::assertSent(CommentMail::class, fn (CommentMail $mail) => $mail->hasTo($editor->email) && $mail->mentioned);

        $this->postJson($this->url(), ['body' => 'Hi', 'anchor' => self::ANCHOR, 'mentions' => [$stranger->id]])
            ->assertJsonValidationErrors('mentions.0');
    }

    public function test_only_authors_edit_and_only_authors_or_the_owner_delete(): void
    {
        $thread = $this->startThread();
        $editor = User::factory()->create();
        $this->document->shares()->create(['user_id' => $editor->id, 'role' => DriveRole::Editor]);

        $this->actingAs($editor)->patchJson($this->url("/{$thread}"), ['body' => 'Changed'])->assertForbidden();
        $this->deleteJson($this->url("/{$thread}"))->assertForbidden();

        $this->actingAs($this->commenter)->patchJson($this->url("/{$thread}"), ['body' => 'Clearer question'])
            ->assertJsonPath('threads.0.body', 'Clearer question')
            ->assertJsonPath('threads.0.edited', true);

        $this->actingAs($this->owner)->deleteJson($this->url("/{$thread}"))->assertJsonCount(0, 'threads');
    }

    public function test_deleting_the_first_comment_removes_the_whole_thread(): void
    {
        $thread = $this->startThread();
        $this->postJson($this->url("/{$thread}/replies"), ['body' => 'Also this.']);

        $this->deleteJson($this->url("/{$thread}"))->assertJsonCount(0, 'threads');
        $this->assertDatabaseCount('comments', 0);
    }

    public function test_comments_cannot_be_reached_through_another_document(): void
    {
        $thread = $this->startThread();
        $this->actingAs($this->owner)->post('/docs');
        $other = DriveItem::where('type', DriveItemType::Document)->where('id', '!=', $this->document->id)->first();

        $this->postJson("/docs/{$other->id}/comments/{$thread}/resolve")->assertNotFound();
        $this->deleteJson("/docs/{$other->id}/comments/{$thread}")->assertNotFound();
    }

    public function test_replies_cannot_be_resolved_or_replied_to_directly(): void
    {
        $thread = $this->startThread();
        $reply = $this->postJson($this->url("/{$thread}/replies"), ['body' => 'Reply'])->json('threads.0.replies.0.id');

        $this->postJson($this->url("/{$reply}/resolve"))->assertNotFound();
        $this->postJson($this->url("/{$reply}/replies"), ['body' => 'Nested'])->assertNotFound();
    }
}
