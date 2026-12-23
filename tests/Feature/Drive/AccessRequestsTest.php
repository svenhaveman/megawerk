<?php

namespace Tests\Feature\Drive;

use App\Enums\OrganizationRole;
use App\Mail\AccessRequestedMail;
use App\Mail\ItemSharedMail;
use App\Models\DriveAccessRequest;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Asking for access to something you can't open, and the owner sharing it or not. */
class AccessRequestsTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private DriveItem $doc;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $acme = Organization::factory()->create();
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
        $this->actingAs($this->ada->fresh())->post('/docs', ['name' => 'Budget']);
        $this->doc = DriveItem::where('type', 'document')->sole();
    }

    public function test_opening_it_without_access_offers_a_request_without_naming_it(): void
    {
        $this->actingAs($this->grace->fresh())->get("/docs/{$this->doc->id}")->assertForbidden()
            ->assertInertia(fn (Assert $page) => $page->component('drive/request-access')->where('canRequest', true)->where('pending', false))
            ->assertDontSee('Budget');

        // Someone from another organization can't ask.
        $stranger = User::factory()->create();
        Organization::factory()->create()->addMember($stranger, OrganizationRole::Owner);
        $this->actingAs($stranger->fresh())->get("/docs/{$this->doc->id}")->assertInertia(fn (Assert $page) => $page->where('canRequest', false));
        $this->post("/drive/items/{$this->doc->id}/access-requests", ['role' => 'viewer'])->assertForbidden();
    }

    public function test_the_owner_is_asked_and_shares_it(): void
    {
        $this->actingAs($this->grace->fresh())->post("/drive/items/{$this->doc->id}/access-requests", ['role' => 'editor', 'message' => 'For the Q3 review'])->assertRedirect();
        // Asking again doesn't ask twice.
        $this->post("/drive/items/{$this->doc->id}/access-requests", ['role' => 'editor']);
        Mail::assertSent(AccessRequestedMail::class, 1);
        $this->assertSame('Grace is asking for access to “Budget”', $this->ada->notifications()->sole()->data['title']);
        $this->get("/docs/{$this->doc->id}")->assertInertia(fn (Assert $page) => $page->where('pending', true));

        $request = DriveAccessRequest::sole();
        // Only someone who may share it can answer.
        $this->get("/drive/access-requests/{$request->id}")->assertForbidden();
        $this->actingAs($this->ada->fresh())->get("/drive/access-requests/{$request->id}")
            ->assertInertia(fn (Assert $page) => $page->component('drive/access-request')->where('request.role', 'editor')->where('request.message', 'For the Q3 review'));
        $this->post("/drive/access-requests/{$request->id}", ['action' => 'share', 'role' => 'commenter'])->assertRedirect();

        $this->assertSame('granted', $request->fresh()->status);
        Mail::assertSent(ItemSharedMail::class, fn (ItemSharedMail $mail) => $mail->hasTo($this->grace->email));
        $this->actingAs($this->grace->fresh())->get("/docs/{$this->doc->id}")->assertOk();
        $this->actingAs($this->ada->fresh())->post("/drive/access-requests/{$request->id}", ['action' => 'decline'])->assertStatus(409);
    }

    public function test_a_declined_request_shares_nothing(): void
    {
        $this->actingAs($this->grace->fresh())->post("/drive/items/{$this->doc->id}/access-requests", ['role' => 'viewer']);
        $this->actingAs($this->ada->fresh())->post('/drive/access-requests/'.DriveAccessRequest::sole()->id, ['action' => 'decline']);

        $this->assertSame('declined', DriveAccessRequest::sole()->status);
        $this->assertSame(0, $this->doc->shares()->count());
    }
}
