<?php

namespace Tests\Feature\Sheets;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Mail\CommentMail;
use App\Models\DocumentVersion;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class CommentsAndHistoryTest extends TestCase
{
    use RefreshDatabase;

    private const CELL = ['sheet' => 's1', 'row' => 2, 'col' => 1];

    private User $owner;

    private User $commenter;

    private DriveItem $spreadsheet;

    protected function setUp(): void
    {
        parent::setUp();

        Mail::fake();
        $this->owner = User::factory()->create();
        $this->commenter = User::factory()->create();
        $this->actingAs($this->owner)->post('/sheets');
        $this->spreadsheet = DriveItem::firstWhere('type', DriveItemType::Spreadsheet);
        $this->spreadsheet->shares()->create(['user_id' => $this->commenter->id, 'role' => DriveRole::Commenter]);
    }

    private static function content(string $a1): array
    {
        return ['type' => 'spreadsheet', 'sheets' => [['id' => 's1', 'name' => 'Sheet1', 'cells' => ['0:0' => ['v' => $a1]], 'cols' => []]]];
    }

    public function test_commenters_comment_on_a_cell_and_the_owner_is_emailed_a_link_to_the_spreadsheet(): void
    {
        $this->actingAs($this->commenter)
            ->postJson("/sheets/{$this->spreadsheet->id}/comments", ['body' => 'Is B3 right?', 'anchor' => self::CELL])
            ->assertCreated()
            ->assertJsonPath('threads.0.anchor', self::CELL);

        Mail::assertSent(CommentMail::class, fn (CommentMail $mail) => $mail->hasTo($this->owner->email)
            && str_starts_with($mail->url, route('sheets.show', $this->spreadsheet)));
    }

    public function test_a_cell_anchor_must_be_on_the_grid_and_a_text_anchor_is_refused(): void
    {
        $this->actingAs($this->commenter);
        $url = "/sheets/{$this->spreadsheet->id}/comments";

        $this->postJson($url, ['body' => 'x', 'anchor' => [...self::CELL, 'row' => 50000]])->assertJsonValidationErrors('anchor.row');
        $this->postJson($url, ['body' => 'x', 'anchor' => ['exact' => 'some text']])->assertJsonValidationErrors('anchor');
    }

    public function test_viewers_cannot_comment(): void
    {
        $viewer = User::factory()->create();
        $this->spreadsheet->shares()->create(['user_id' => $viewer->id, 'role' => DriveRole::Viewer]);

        $this->actingAs($viewer)->getJson("/sheets/{$this->spreadsheet->id}/comments")->assertForbidden();
    }

    public function test_editors_see_versions_name_them_and_copy_one_into_a_new_spreadsheet(): void
    {
        $this->putJson("/sheets/{$this->spreadsheet->id}/content", ['content' => self::content('first'), 'version' => 0])->assertOk();
        $this->travel(DocumentVersion::QUIET_MINUTES + 1)->minutes();

        $this->postJson("/sheets/{$this->spreadsheet->id}/versions", ['content' => self::content('second'), 'name' => 'Before the budget review'])
            ->assertCreated()
            ->assertJsonPath('versions.0.name', 'Before the budget review');

        $versions = $this->getJson("/sheets/{$this->spreadsheet->id}/versions")->assertOk()->json('versions');
        $this->assertCount(2, $versions);

        $this->getJson("/sheets/{$this->spreadsheet->id}/versions/{$versions[0]['id']}")
            ->assertOk()
            ->assertJsonPath('content.sheets.0.cells.0:0.v', 'second')
            ->assertJsonPath('previous.sheets.0.cells.0:0.v', 'first');

        $url = $this->postJson("/sheets/{$this->spreadsheet->id}/versions/{$versions[1]['id']}/copy")->assertCreated()->json('url');
        $copy = DriveItem::where('type', DriveItemType::Spreadsheet)->whereKeyNot($this->spreadsheet->id)->sole();
        $this->assertSame(route('sheets.show', $copy), $url);
        $this->assertSame('first', $copy->document->content['sheets'][0]['cells']['0:0']['v']);
    }

    public function test_a_spreadsheet_version_must_be_spreadsheet_content_and_commenters_see_no_history(): void
    {
        $this->postJson("/sheets/{$this->spreadsheet->id}/versions", ['content' => ['type' => 'doc', 'content' => []]])
            ->assertJsonValidationErrors('content.type');

        $this->actingAs($this->commenter)->getJson("/sheets/{$this->spreadsheet->id}/versions")->assertForbidden();
    }
}
