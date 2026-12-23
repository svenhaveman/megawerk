<?php

namespace Tests\Feature\Sheets;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class SpreadsheetTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create();
        $this->actingAs($this->owner);
    }

    private function newSpreadsheet(array $attributes = []): DriveItem
    {
        $this->post('/sheets', $attributes)->assertRedirect();

        return DriveItem::where('type', DriveItemType::Spreadsheet)->latest('id')->firstOrFail();
    }

    private static function content(string $a1): array
    {
        return ['type' => 'spreadsheet', 'sheets' => [['id' => 's1', 'name' => 'Sheet1', 'cells' => ['0:0' => ['v' => $a1]], 'cols' => []]]];
    }

    public function test_a_new_spreadsheet_lives_in_drive_with_one_empty_sheet(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->owner, 'owner')->create();
        $sheet = $this->newSpreadsheet(['parent_id' => $folder->id]);

        $this->assertSame('Untitled spreadsheet', $sheet->name);
        $this->assertSame('application/vnd.megawerk.spreadsheet', $sheet->mime_type);
        $this->get("/drive/folders/{$folder->id}")->assertInertia(fn (Assert $page) => $page->where('items.0.type', 'spreadsheet'));
        $this->get("/sheets/{$sheet->id}")->assertInertia(fn (Assert $page) => $page
            ->component('sheets/show')
            ->where('spreadsheet.content.sheets.0.name', 'Sheet1')
            ->where('spreadsheet.role', 'owner'));
    }

    public function test_saving_keeps_every_cell_and_refuses_stale_versions(): void
    {
        $sheet = $this->newSpreadsheet();

        $this->putJson("/sheets/{$sheet->id}/content", ['content' => self::content('=SUM(1,2)'), 'version' => 0])->assertOk()->assertJsonPath('version', 1);
        $this->putJson("/sheets/{$sheet->id}/content", ['content' => self::content('stale'), 'version' => 0])->assertConflict();

        $this->assertSame('=SUM(1,2)', $sheet->document->fresh()->content['sheets'][0]['cells']['0:0']['v']);
        $this->assertSame(1, $sheet->versions()->count());
    }

    public function test_content_must_be_a_spreadsheet(): void
    {
        $sheet = $this->newSpreadsheet();

        $this->putJson("/sheets/{$sheet->id}/content", ['content' => ['type' => 'doc'], 'version' => 0])
            ->assertJsonValidationErrors(['content.type', 'content.sheets']);
    }

    public function test_viewers_open_but_cannot_save_and_strangers_cannot_open(): void
    {
        $sheet = $this->newSpreadsheet();
        $viewer = User::factory()->create();
        $sheet->shares()->create(['user_id' => $viewer->id, 'role' => DriveRole::Viewer]);

        $this->actingAs($viewer)->get("/sheets/{$sheet->id}")->assertInertia(fn (Assert $page) => $page->where('spreadsheet.role', 'viewer'));
        $this->putJson("/sheets/{$sheet->id}/content", ['content' => self::content('x'), 'version' => 0])->assertForbidden();
        $this->actingAs(User::factory()->create())->get("/sheets/{$sheet->id}")->assertForbidden();
    }

    public function test_documents_and_spreadsheets_open_only_in_their_own_app(): void
    {
        $sheet = $this->newSpreadsheet();
        $this->post('/docs');
        $document = DriveItem::firstWhere('type', DriveItemType::Document);

        $this->get("/docs/{$sheet->id}")->assertNotFound();
        $this->get("/sheets/{$document->id}")->assertNotFound();
    }

    public function test_the_collaboration_server_loads_and_stores_spreadsheets(): void
    {
        config(['collab.secret' => 'shared-secret', 'collab.url' => 'ws://collab.test']);
        $sheet = $this->newSpreadsheet();
        $url = "/internal/collab/documents/{$sheet->id}";

        $this->withToken('shared-secret')->getJson($url)->assertJsonPath('type', 'spreadsheet');
        $this->withToken('shared-secret')->putJson($url, ['state' => 'AA', 'content' => self::content('42')])->assertNoContent();
        $this->withToken('shared-secret')->putJson($url, ['state' => 'AA', 'content' => ['type' => 'doc']])->assertUnprocessable();

        $this->postJson("/sheets/{$sheet->id}/collab-token")->assertOk()->assertJsonStructure(['token']);
    }

    public function test_the_sheets_home_lists_spreadsheets_only(): void
    {
        $this->newSpreadsheet(['name' => 'Budget']);
        $this->post('/docs', ['name' => 'Budget notes']);

        $this->get('/sheets')->assertInertia(fn (Assert $page) => $page
            ->component('sheets/index')
            ->has('spreadsheets', 1)
            ->where('spreadsheets.0.name', 'Budget'));
    }
}
