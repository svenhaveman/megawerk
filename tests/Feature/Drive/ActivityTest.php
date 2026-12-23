<?php

namespace Tests\Feature\Drive;

use App\Enums\OrganizationRole;
use App\Models\DriveActivity;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** The activity panel: who made, renamed, moved, shared and edited what, and when. */
class ActivityTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $acme = Organization::factory()->create();
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
        $this->actingAs($this->ada->fresh());
    }

    private function actions(?DriveItem $item = null): array
    {
        return collect($this->getJson(route('drive.activity', $item ? ['item' => $item->id] : []))->assertOk()->json('activities'))
            ->map(fn ($activity) => trim("{$activity['actor']} {$activity['action']} {$activity['item']['name']}"))->all();
    }

    public function test_what_happens_to_a_file_is_noted_newest_first(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->ada, 'owner')->create(['name' => 'Plans'])->id;
        $file = DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'budget.xlsx']);

        $this->patch("/drive/items/{$file->id}", ['name' => 'budget 2027.xlsx']);
        $this->patch("/drive/items/{$file->id}", ['parent_id' => $folder]);
        $this->postJson("/drive/items/{$file->id}/sharing/people", ['email' => $this->grace->email, 'role' => 'editor']);
        $this->delete("/drive/items/{$file->id}");

        $this->assertSame([
            'You trashed budget 2027.xlsx',
            'You shared budget 2027.xlsx',
            'You moved budget 2027.xlsx',
            'You renamed budget 2027.xlsx',
            'You created budget 2027.xlsx',
        ], $this->actions($file->fresh()));
        $moved = DriveActivity::where('action', 'moved')->first();
        $this->assertSame(['from' => null, 'to' => 'Plans'], $moved->details);
        $this->assertSame(['from' => 'budget.xlsx', 'to' => 'budget 2027.xlsx'], DriveActivity::where('action', 'renamed')->value('details'));
    }

    public function test_a_folder_shows_what_happened_inside_it(): void
    {
        $folder = DriveItem::factory()->folder()->for($this->ada, 'owner')->create(['name' => 'Plans']);
        $inner = DriveItem::factory()->folder()->for($this->ada, 'owner')->create(['name' => 'Q1', 'parent_id' => $folder->id]);
        DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'deep.txt', 'parent_id' => $inner->id]);
        DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'elsewhere.txt']);

        $this->assertEqualsCanonicalizing(['You created Plans', 'You created Q1', 'You created deep.txt'], $this->actions($folder));
        $this->assertCount(4, $this->actions());
    }

    public function test_only_people_with_access_see_activity(): void
    {
        $file = DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'secret.txt']);
        $this->actingAs($this->grace->fresh());

        $this->getJson(route('drive.activity', ['item' => $file->id]))->assertForbidden();
        $this->assertSame([], $this->actions());

        // Shared with Grace: she sees it, and Ada's name rather than "You".
        $this->actingAs($this->ada->fresh())->postJson("/drive/items/{$file->id}/sharing/people", ['email' => $this->grace->email, 'role' => 'viewer']);
        $this->actingAs($this->grace->fresh());
        $this->assertSame(['Ada shared secret.txt', 'Ada created secret.txt'], $this->actions($file));
        $this->assertSame(['Ada shared secret.txt', 'Ada created secret.txt'], $this->actions());
    }

    public function test_an_hour_of_editing_is_one_entry(): void
    {
        $this->post('/docs');
        $doc = DriveItem::where('type', 'document')->firstOrFail();
        $content = ['type' => 'doc', 'content' => [['type' => 'paragraph']]];

        $this->putJson("/docs/{$doc->id}/content", ['content' => $content, 'version' => $doc->document->version])->assertSuccessful();
        $this->putJson("/docs/{$doc->id}/content", ['content' => $content, 'version' => $doc->document->fresh()->version])->assertSuccessful();
        $this->assertSame(1, DriveActivity::where('action', 'edited')->count());

        $this->travel(2)->hours();
        $this->putJson("/docs/{$doc->id}/content", ['content' => $content, 'version' => $doc->document->fresh()->version])->assertSuccessful();
        $this->assertSame(2, DriveActivity::where('action', 'edited')->count());
    }
}
