<?php

namespace Tests\Feature\Mcp;

use App\Enums\DriveItemType;
use App\Enums\OrganizationRole;
use App\Models\AuditEvent;
use App\Models\DriveItem;
use App\Models\McpConnection;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\ConnectsAssistants;
use Tests\TestCase;

/**
 * The MCP server: the protocol, who may use it (plan, the admin's switch, membership), and that the tools return
 * exactly what the person could open in MegaWerk, in the organization they connected the assistant for.
 */
class McpServerTest extends TestCase
{
    use ConnectsAssistants, RefreshDatabase;

    private User $ada;

    private User $grace;

    private Organization $acme;

    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpOAuthServer();
        Storage::fake(config('drive.disk'));
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $this->acme = Organization::factory()->create(['name' => 'Acme', 'security' => ['ai_assistants' => true]]);
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->grace, OrganizationRole::Member);
        $this->token = $this->connectAssistant($this->ada, $this->acme)['access_token'];
    }

    private function doc(User $owner, string $name, string $text, array $attributes = []): DriveItem
    {
        $item = DriveItem::factory()->for($owner, 'owner')->create(['type' => DriveItemType::Document, 'name' => $name, 'mime_type' => null, 'size' => 0, 'disk' => null, 'path' => null, ...$attributes]);
        $item->document()->create(['content' => ['type' => 'doc', 'content' => [
            ['type' => 'heading', 'attrs' => ['level' => 1], 'content' => [['type' => 'text', 'text' => $name]]],
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $text]]],
        ]]]);

        return $item;
    }

    private function search(string $query, array $extra = []): array
    {
        return $this->tool($this->token, 'search_documents', ['query' => $query, ...$extra])['structuredContent'];
    }

    public function test_the_protocol_handshake_lists_and_calls_read_only_tools(): void
    {
        // Clients on the 2025-11-25 revision start with initialize; 2026-07-28 clients may discover.
        $this->call('POST', '/mcp', [], [], [], $this->transformHeadersToServerVars(['Authorization' => "Bearer {$this->token}", 'Content-Type' => 'application/json', 'Accept' => 'application/json, text/event-stream']),
            json_encode(['jsonrpc' => '2.0', 'id' => 1, 'method' => 'initialize', 'params' => ['protocolVersion' => '2025-11-25', 'capabilities' => (object) [], 'clientInfo' => ['name' => 'test', 'version' => '1']]]))
            ->assertOk()->assertJsonPath('result.protocolVersion', '2025-11-25')->assertJsonPath('result.serverInfo.name', 'MegaWerk');
        $this->mcp($this->token, 'server/discover')->assertOk()->assertJsonPath('result.supportedVersions', ['2026-07-28']);

        $tools = collect($this->mcp($this->token, 'tools/list')->assertOk()->json('result.tools'))->keyBy('name');
        $this->assertSame(['search_documents', 'get_document'], $tools->keys()->all());
        foreach ($tools as $tool) {
            $this->assertTrue($tool['annotations']['readOnlyHint']);
            $this->assertFalse($tool['annotations']['destructiveHint']);
            $this->assertArrayHasKey('outputSchema', $tool);
        }

        $this->doc($this->ada, 'Roadmap', 'Ship the quarterly budget.');
        $result = $this->tool($this->token, 'search_documents', ['query' => 'budget']);
        $this->assertFalse($result['isError']);
        $this->assertSame('Roadmap', $result['structuredContent']['results'][0]['title']);
    }

    public function test_only_organizations_with_the_switch_on(): void
    {
        $this->mcp($this->token, 'tools/list')->assertOk();

        $this->acme->update(['security' => ['ai_assistants' => false]]);
        $this->mcp($this->token, 'tools/list')->assertForbidden()->assertJsonPath('error.message', fn ($message) => str_contains($message, 'hasn\'t allowed AI assistants'));
    }

    public function test_the_admin_switch_is_off_until_turned_on(): void
    {
        $settings = fn (array $changes) => [
            'require_two_factor' => false, 'session_hours' => 0, 'public_links' => true, 'external_forwarding' => true,
            'app_passwords' => true, 'password_min_length' => 8, 'breached_passwords' => false, 'admin_networks' => [], ...$changes,
        ];
        $fresh = Organization::factory()->create();
        $fresh->addMember($admin = User::factory()->create(), OrganizationRole::Owner);
        $this->actingAs($admin->fresh())->get('/admin/security')->assertInertia(fn ($page) => $page->where('settings.ai_assistants', false));

        $this->actingAs($admin->fresh())->put('/admin/security', $settings(['ai_assistants' => true]))->assertRedirect();
        $this->assertTrue($fresh->fresh()->security['ai_assistants']);
        $this->assertTrue(AuditEvent::where('action', 'security.settings_changed')->where('organization_id', $fresh->id)->exists());
    }

    public function test_settings_list_your_connected_apps_and_whether_they_work(): void
    {
        $page = fn () => $this->actingAs($this->ada->fresh())->get('/settings/connected-apps')->assertOk();
        $page()->assertInertia(fn ($page) => $page->where('apps.0.name', 'Claude')->where('apps.0.organization', 'Acme')->where('apps.0.paused', null));

        $this->acme->update(['security' => ['ai_assistants' => false]]);
        $page()->assertInertia(fn ($page) => $page->where('apps.0.paused', fn ($reason) => str_contains($reason, 'hasn\'t allowed AI assistants')));
    }

    public function test_suspended_members_and_disconnected_apps_are_refused(): void
    {
        $this->acme->members()->updateExistingPivot($this->ada->id, ['suspended_at' => now()]);
        $this->mcp($this->token, 'tools/list')->assertForbidden();
        $this->acme->members()->updateExistingPivot($this->ada->id, ['suspended_at' => null]);

        $this->actingAs($this->ada)->delete('/settings/connected-apps/'.McpConnection::sole()->id)->assertRedirect();
        $this->mcp($this->token, 'tools/list')->assertUnauthorized();
        $this->assertTrue(AuditEvent::where('action', 'mcp.disconnected')->exists());
    }

    public function test_others_cannot_disconnect_your_apps(): void
    {
        $this->actingAs($this->grace)->delete('/settings/connected-apps/'.McpConnection::sole()->id)->assertNotFound();
        $this->mcp($this->token, 'tools/list')->assertOk();
    }

    public function test_other_sites_pages_are_refused(): void
    {
        $this->mcp($this->token, 'tools/list', headers: ['Origin' => 'https://evil.example'])->assertForbidden();
    }

    public function test_search_finds_yours_and_shared_never_others_or_other_organizations(): void
    {
        $mine = $this->doc($this->ada, 'Budget plan', 'numbers');
        $shared = $this->doc($this->grace, 'Team notes', 'the budget for Q3');
        $shared->shares()->create(['user_id' => $this->ada->id, 'role' => 'viewer']);
        $folder = DriveItem::factory()->folder()->for($this->grace, 'owner')->create(['name' => 'Finance']);
        $folder->shares()->create(['user_id' => $this->ada->id, 'role' => 'viewer']);
        $inSharedFolder = $this->doc($this->grace, 'Budget forecast', 'more', ['parent_id' => $folder->id]);
        $this->doc($this->grace, 'Grace private budget', 'secret');
        // Anyone in Acme with the link may open it, but it isn't shared with Ada: search doesn't find it.
        $linked = $this->doc($this->grace, 'Budget by link', 'secret', ['link_role' => 'viewer']);
        $this->doc($this->ada, 'Trashed budget', 'old', ['trashed_at' => now()]);
        // Ada's own documents in another organization stay out of a connection made for Acme.
        $elsewhere = Organization::factory()->create(['security' => ['ai_assistants' => true]]);
        $elsewhere->addMember($this->ada, OrganizationRole::Owner);
        $this->doc($this->ada, 'Other company budget', 'x', ['organization_id' => $elsewhere->id]);

        $found = collect($this->search('budget')['results'])->pluck('id')->sort()->values()->all();

        $this->assertSame(collect([$mine->id, $shared->id, $inSharedFolder->id])->sort()->values()->all(), $found);
        $result = collect($this->search('budget')['results'])->firstWhere('id', $shared->id);
        $this->assertSame('Grace', $result['owner']['name']);
        $this->assertSame('document', $result['type']);
        $this->assertStringContainsString('the budget for Q3', $result['snippet']);

        // By link it can still be read, as in MegaWerk.
        $this->assertFalse($this->tool($this->token, 'get_document', ['id' => $linked->id])['isError']);
    }

    public function test_search_pages_with_a_cursor(): void
    {
        foreach (range(1, 5) as $n) {
            $this->doc($this->ada, "Report {$n}", 'quarterly')->forceFill(['updated_at' => now()->subMinutes($n)])->save();
        }

        $first = $this->search('quarterly', ['limit' => 2]);
        $second = $this->search('quarterly', ['limit' => 2, 'cursor' => $first['next_cursor']]);
        $third = $this->search('quarterly', ['limit' => 2, 'cursor' => $second['next_cursor']]);

        $this->assertSame(['Report 1', 'Report 2', 'Report 3', 'Report 4', 'Report 5'], collect([$first, $second, $third])->flatMap(fn ($page) => array_column($page['results'], 'title'))->all());
        $this->assertNull($third['next_cursor']);
        $this->assertTrue($this->tool($this->token, 'search_documents', ['query' => 'other', 'cursor' => $first['next_cursor']])['isError']);
    }

    public function test_get_document_reads_only_what_you_can_open(): void
    {
        $theirs = $this->doc($this->grace, 'Private', 'secret');
        $elsewhere = Organization::factory()->create();
        $elsewhere->addMember($stranger = User::factory()->create(), OrganizationRole::Owner);
        $foreign = $this->doc($stranger, 'Foreign', 'secret');
        $foreign->shares()->create(['user_id' => $this->ada->id, 'role' => 'viewer']);

        foreach ([$theirs->id, $foreign->id, 'not-an-id', '01JAAAAAAAAAAAAAAAAAAAAAAA'] as $id) {
            $result = $this->tool($this->token, 'get_document', ['id' => $id]);
            $this->assertTrue($result['isError']);
            $this->assertStringNotContainsString('secret', json_encode($result));
        }

        $theirs->shares()->create(['user_id' => $this->ada->id, 'role' => 'commenter']);
        $read = $this->tool($this->token, 'get_document', ['id' => $theirs->id]);
        $this->assertFalse($read['isError']);
        $this->assertSame('commenter', $read['structuredContent']['your_role']);
        $this->assertSame("# Private\n\nsecret\n", $read['structuredContent']['content']);
        $this->assertTrue(AuditEvent::where('action', 'mcp.document_read')->where('details->item', $theirs->id)->exists());
    }

    public function test_get_document_turns_sheets_slides_and_text_files_into_text_in_parts(): void
    {
        $sheet = DriveItem::factory()->for($this->ada, 'owner')->create(['type' => DriveItemType::Spreadsheet, 'name' => 'Sales', 'mime_type' => null, 'disk' => null, 'path' => null]);
        $sheet->document()->create(['content' => ['type' => 'spreadsheet', 'sheets' => [
            ['id' => 's1', 'name' => 'Q1', 'cells' => ['0:0' => ['v' => 'Item'], '0:1' => ['v' => 'Amount'], '1:0' => ['v' => 'Pens'], '1:1' => ['v' => '2'], '2:0' => ['v' => 'Total'], '2:1' => ['v' => '=B2*3']]],
            ['id' => 's2', 'name' => 'Q2', 'cells' => []],
        ]]]);
        $table = $this->tool($this->token, 'get_document', ['id' => $sheet->id])['structuredContent'];
        $this->assertSame(['Q1', 'Q2'], $table['sheets']);
        $this->assertStringContainsString("| Item | Amount |\n| --- | --- |\n| Pens | 2 |\n| Total | 6 |", $table['content']);
        $csv = $this->tool($this->token, 'get_document', ['id' => $sheet->id, 'format' => 'csv', 'sheet' => 'q1'])['structuredContent'];
        $this->assertSame("## Q1\n\nItem,Amount\nPens,2\nTotal,6\n", $csv['content']);

        $deck = DriveItem::factory()->for($this->ada, 'owner')->create(['type' => DriveItemType::Presentation, 'name' => 'Pitch', 'mime_type' => null, 'disk' => null, 'path' => null]);
        $text = fn (string $words) => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $words]]]]];
        $deck->document()->create(['content' => ['type' => 'presentation', 'theme' => 'paper', 'slides' => [
            ['id' => 'a', 'layout' => 'title', 'elements' => [['kind' => 'text', 'x' => 0, 'y' => 300, 'doc' => $text('Subtitle')], ['kind' => 'text', 'role' => 'title', 'x' => 0, 'y' => 100, 'doc' => $text('Welcome')]], 'notes' => $text('Say hello')],
        ]]]);
        $this->assertSame("## Slide 1\n\nWelcome\n\nSubtitle\n\nSpeaker notes:\n\nSay hello\n", $this->tool($this->token, 'get_document', ['id' => $deck->id])['structuredContent']['content']);

        $file = DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'notes.txt', 'mime_type' => 'text/plain', 'size' => 3000]);
        Storage::disk($file->disk)->put($file->path, str_repeat('abc', 1000));
        $first = $this->tool($this->token, 'get_document', ['id' => $file->id, 'max_characters' => 1000])['structuredContent'];
        $this->assertSame(1000, mb_strlen($first['content']));
        $this->assertSame(1000, $first['next_offset']);
        $last = $this->tool($this->token, 'get_document', ['id' => $file->id, 'max_characters' => 2000, 'offset' => 1000])['structuredContent'];
        $this->assertNull($last['next_offset']);
        $this->assertSame(3000, $last['total_characters']);
    }
}
