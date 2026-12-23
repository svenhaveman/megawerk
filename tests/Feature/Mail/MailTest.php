<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Models\DriveItem;
use App\Models\MailAttachment;
use App\Models\MailFilter;
use App\Models\MailMessage;
use App\Models\MailSetting;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\OutboundMail;
use App\Support\Mail\SafeFetch;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class MailTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private User $bob;

    protected function setUp(): void
    {
        parent::setUp();

        config(['megawerk.edition' => 'cloud', 'megawerk.mail.inbound_secret' => 'inbound-test-secret']);
        Mail::fake();
        Storage::fake(config('drive.disk'));

        $acme = Organization::factory()->create(['name' => 'Acme']);
        $globex = Organization::factory()->create(['name' => 'Globex']);
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@gmail.com']);
        $this->grace = User::factory()->create(['name' => 'Grace', 'email' => 'grace@outlook.com']);
        $this->bob = User::factory()->create(['name' => 'Bob', 'email' => 'bob@yahoo.com']);
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
        $globex->addMember($this->bob, OrganizationRole::Owner);
        // Mail with the outside world is for paid plans; these tests are about mail itself.
    }

    private function address(User $user): string
    {
        return Mailboxes::for($user->fresh())->address;
    }

    private function send(User $from, array $to, string $subject = 'Hello', array $extra = []): string
    {
        return $this->actingAs($from)->postJson('/mail/send', [
            'to' => array_map(fn ($email) => ['email' => $email], $to),
            'subject' => $subject,
            'html' => '<p>Hi <b>there</b></p><script>alert(1)</script>',
            ...$extra,
        ])->assertCreated()->json('thread_id');
    }

    public function test_the_card_on_a_sender_says_who_they_are_from_contacts_and_the_organization(): void
    {
        $grace = $this->address($this->grace);
        $this->send($this->grace, [$this->address($this->ada)]);
        $this->send($this->grace, [$this->address($this->ada)], 'Again');
        $this->send($this->bob, [$this->address($this->ada)]);
        $card = fn (string $email) => $this->actingAs($this->ada->fresh())->getJson('/mail/person?'.http_build_query(['email' => $email]));

        $card(strtoupper($grace))->assertJson(['name' => 'Grace', 'colleague' => true, 'contact' => null, 'messages' => 2]);
        // Bob is in another organization: only the address until he's a contact.
        $bob = $this->address($this->bob);
        $card($bob)->assertJson(['name' => null, 'colleague' => false, 'contact' => null, 'job_title' => null, 'messages' => 1]);
        $this->postJson('/contacts/add', ['email' => $bob, 'name' => 'Bob Builder'])->assertCreated();
        $card($bob)->assertJson(['name' => 'Bob Builder', 'colleague' => false])->assertJsonPath('contact', fn ($url) => str_contains($url, '/contacts?contact='));
        // Someone else's contacts stay theirs.
        $this->actingAs($this->grace->fresh())->getJson('/mail/person?'.http_build_query(['email' => $bob]))->assertJson(['name' => null, 'contact' => null]);
    }

    public function test_every_organization_gets_its_own_domain_and_each_member_an_address_on_it(): void
    {
        $this->assertSame('ada@acme.megawerk.eu', $this->address($this->ada));
        $this->assertSame('grace@acme.megawerk.eu', $this->address($this->grace));
        $this->assertSame('bob@globex.megawerk.eu', $this->address($this->bob));
    }

    public function test_mail_between_hosted_addresses_is_delivered_here_even_across_organizations(): void
    {
        $this->send($this->ada, [$this->address($this->bob), $this->address($this->grace)]);

        foreach ([$this->bob, $this->grace] as $recipient) {
            $copy = Mailboxes::for($recipient->fresh())->messages()->sole();
            // A colleague's mail to you is important; mail from another organization isn't, yet.
            $this->assertSame($recipient->is($this->grace) ? ['INBOX', 'IMPORTANT'] : ['INBOX'], $copy->labels);
            $this->assertSame('ada@acme.megawerk.eu', $copy->from_email);
            $this->assertStringNotContainsString('<script', $copy->html);
        }
        $this->assertSame(['SENT'], Mailboxes::for($this->ada)->messages()->sole()->labels);
        Mail::assertNothingSent();
    }

    public function test_a_login_email_is_not_a_mailbox_so_mail_to_it_leaves_through_the_mailer(): void
    {
        $this->send($this->ada, ['bob@yahoo.com']);

        $this->assertSame(0, Mailboxes::for($this->bob)->messages()->count());
        Mail::assertSent(OutboundMail::class, fn (OutboundMail $mail) => $mail->recipients === [['name' => null, 'email' => 'bob@yahoo.com']]);
    }

    public function test_nobody_can_read_or_change_another_mailbox(): void
    {
        $thread = $this->send($this->ada, ['someone@example.com']);

        $this->actingAs($this->grace)->getJson("/mail/threads/{$thread}")->assertNotFound();
        $this->actingAs($this->bob)->patchJson('/mail/threads', ['threads' => [$thread], 'action' => 'trash'])->assertOk();
        $this->assertSame(['SENT'], Mailboxes::for($this->ada)->messages()->sole()->labels);

        $this->actingAs($this->grace)->get('/mail')->assertInertia(fn (Assert $page) => $page->component('mail/index')->where('threads', []));
    }

    public function test_an_unknown_address_on_a_hosted_domain_bounces_back(): void
    {
        $this->send($this->ada, ['nobody@acme.megawerk.eu']);

        $bounce = Mailboxes::for($this->ada)->messages()->labelled('INBOX')->sole();
        $this->assertSame('Address not found', $bounce->subject);
        Mail::assertNothingSent();
    }

    public function test_replies_join_the_thread_on_both_sides(): void
    {
        $this->send($this->ada, [$this->address($this->bob)], 'Plans');
        $received = Mailboxes::for($this->bob)->messages()->sole();
        $bobThread = $this->send($this->bob, [$this->address($this->ada)], 'Re: Plans', ['in_reply_to' => $received->message_id]);

        $this->assertSame($received->thread_id, $bobThread);
        $ada = Mailboxes::for($this->ada)->messages()->get();
        $this->assertCount(2, $ada);
        $this->assertCount(1, $ada->pluck('thread_id')->unique());
    }

    public function test_labels_nest_move_with_their_parent_and_say_where_they_show(): void
    {
        $this->send($this->ada, [$this->address($this->grace)]);
        $mailbox = Mailboxes::for($this->grace);
        $thread = $mailbox->messages()->sole()->thread_id;
        $this->actingAs($this->grace);
        $clients = $this->postJson('/mail/labels', ['name' => 'Clients'])->json('id');
        $acme = $this->postJson('/mail/labels', ['name' => 'Acme', 'parent' => $clients])->assertCreated()->assertJsonPath('name', 'Clients/Acme')->json('id');
        $q4 = $this->postJson('/mail/labels', ['name' => 'Q4', 'parent' => $acme])->assertJsonPath('name', 'Clients/Acme/Q4')->json('id');
        $names = fn () => $mailbox->labels()->orderBy('name')->pluck('name')->all();

        // Renaming a parent moves its sub-labels along; a rename alone keeps the label where it is.
        $this->patchJson("/mail/labels/{$clients}", ['name' => 'Customers'])->assertOk();
        $this->patchJson("/mail/labels/{$acme}", ['name' => 'Acme Corp'])->assertOk();
        $this->assertSame(['Customers', 'Customers/Acme Corp', 'Customers/Acme Corp/Q4'], $names());
        // Never under itself or its own sub-labels; anywhere else, or back to the top.
        $this->patchJson("/mail/labels/{$acme}", ['name' => 'Acme Corp', 'parent' => $q4])->assertJsonValidationErrors('parent');
        $this->patchJson("/mail/labels/{$acme}", ['name' => 'Acme Corp', 'parent' => null])->assertOk();
        $this->assertSame(['Acme Corp', 'Acme Corp/Q4', 'Customers'], $names());
        $this->postJson('/mail/labels', ['name' => 'Bad//name'])->assertJsonValidationErrors('name');

        // Unread conversations per label, and whether it shows in the list.
        $this->patchJson('/mail/threads', ['threads' => [$thread], 'add' => [$q4]])->assertOk();
        $this->patchJson("/mail/labels/{$q4}", ['show_in_menu' => 'unread', 'show_in_list' => false])->assertOk();
        $this->patchJson("/mail/labels/{$q4}", ['show_in_menu' => 'sometimes'])->assertJsonValidationErrors('show_in_menu');
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->where("counts.labels.{$q4}", 1)
            ->where('labels', fn ($labels) => collect($labels)->firstWhere('id', $q4)['show_in_menu'] === 'unread' && collect($labels)->firstWhere('id', $q4)['show_in_list'] === false));

        // Removing a parent: its sub-labels move up a level and keep their mail.
        $this->deleteJson("/mail/labels/{$acme}")->assertOk();
        $this->assertSame(['Customers', 'Q4'], $names());
        $this->assertSame([$q4], array_values(array_diff($mailbox->messages()->sole()->labels, ['INBOX', 'IMPORTANT'])));
        // Someone else's labels are theirs.
        $this->actingAs($this->ada)->patchJson("/mail/labels/{$q4}", ['name' => 'Mine'])->assertNotFound();
        $this->postJson('/mail/labels', ['name' => 'X', 'parent' => $clients])->assertNotFound();
    }

    public function test_threads_can_be_archived_trashed_restored_labelled_and_deleted_from_trash(): void
    {
        $this->send($this->ada, [$this->address($this->grace)]);
        $mailbox = Mailboxes::for($this->grace);
        $thread = $mailbox->messages()->sole()->thread_id;
        $this->actingAs($this->grace);
        $label = $this->postJson('/mail/labels', ['name' => 'Projects', 'color' => '#2a78d6'])->assertCreated()->json('id');

        $this->patchJson('/mail/threads', ['threads' => [$thread], 'action' => 'archive', 'add' => [$label], 'starred' => true])->assertOk();
        $this->assertSame(['IMPORTANT', $label], $mailbox->messages()->sole()->labels);
        $this->get("/mail?folder={$label}")->assertInertia(fn (Assert $page) => $page->where('threads.0.id', $thread)->where('threads.0.starred', true));

        $this->deleteJson('/mail/threads', ['threads' => [$thread]])->assertOk();
        $this->assertSame(1, $mailbox->messages()->count());

        $this->patchJson('/mail/threads', ['threads' => [$thread], 'action' => 'trash'])->assertOk();
        $this->get('/mail?folder=trash')->assertInertia(fn (Assert $page) => $page->where('threads.0.id', $thread));
        $this->deleteJson('/mail/threads', ['threads' => [$thread]])->assertOk();
        $this->assertSame(0, $mailbox->messages()->count());
    }

    public function test_search_finds_by_words_and_operators(): void
    {
        $this->send($this->ada, [$this->address($this->grace)], 'Quarterly budget');
        $this->send($this->bob, [$this->address($this->grace)], 'Lunch?');
        $this->actingAs($this->grace);

        $this->get('/mail?q=budget')->assertInertia(fn (Assert $page) => $page->has('threads', 1)->where('threads.0.subject', 'Quarterly budget'));
        $this->get('/mail?q=from:globex')->assertInertia(fn (Assert $page) => $page->has('threads', 1)->where('threads.0.subject', 'Lunch?'));
        $this->get('/mail?q=is:unread')->assertInertia(fn (Assert $page) => $page->has('threads', 2));
    }

    public function test_drafts_carry_attachments_into_the_sent_message_and_every_copy(): void
    {
        $this->actingAs($this->ada);
        $draft = $this->postJson('/mail/drafts', ['to' => [['email' => $this->address($this->grace)]], 'subject' => 'Report'])->json('id');
        $this->post("/mail/drafts/{$draft}/attachments", ['file' => UploadedFile::fake()->create('report.pdf', 100, 'application/pdf')])->assertCreated();

        $file = DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'data.csv', 'size' => 4]);
        Storage::disk($file->disk)->put($file->path, 'a,b');
        $this->postJson("/mail/drafts/{$draft}/attachments/drive", ['item' => $file->id])->assertCreated();
        $someoneElses = DriveItem::factory()->for($this->bob, 'owner')->create();
        $this->postJson("/mail/drafts/{$draft}/attachments/drive", ['item' => $someoneElses->id])->assertForbidden();

        $this->postJson('/mail/send', ['draft' => $draft, 'to' => [['email' => $this->address($this->grace)]], 'subject' => 'Report', 'html' => 'See attached'])->assertCreated();

        $copy = Mailboxes::for($this->grace)->messages()->with('attachments')->sole();
        $this->assertSame(['report.pdf', 'data.csv'], $copy->attachments->pluck('name')->all());
        $this->actingAs($this->grace)->get("/mail/attachments/{$copy->attachments[1]->id}")->assertOk()->assertDownload('data.csv');
        $this->actingAs($this->bob)->get("/mail/attachments/{$copy->attachments[1]->id}")->assertNotFound();
        $this->assertSame(['SENT'], Mailboxes::for($this->ada)->messages()->sole()->labels);

        // Previewed in the conversation when the browser can show it, in a sandbox; anything else only downloads.
        $this->actingAs($this->grace)->get("/mail/attachments/{$copy->attachments[0]->id}?inline=1")
            ->assertHeader('Content-Type', 'application/pdf')->assertHeader('Content-Security-Policy', 'sandbox');
        $copy->attachments[1]->update(['mime_type' => 'text/html']);
        $this->get("/mail/attachments/{$copy->attachments[1]->id}?inline=1")->assertHeader('Content-Type', 'application/octet-stream');

        // Save to Drive: a copy in My Drive, counted against storage.
        $saved = $this->postJson("/mail/attachments/{$copy->attachments[1]->id}/drive")->assertCreated()->json('id');
        $item = DriveItem::find($saved);
        $this->assertSame([$this->grace->id, null, 'data.csv', 'a,b'], [$item->user_id, $item->parent_id, $item->name, Storage::disk($item->disk)->get($item->path)]);
        $this->actingAs($this->bob)->postJson("/mail/attachments/{$copy->attachments[1]->id}/drive")->assertNotFound();
        $this->grace->currentOrganization->members()->updateExistingPivot($this->grace->id, ['storage_limit' => 1]);
        $this->actingAs($this->grace->fresh())->postJson("/mail/attachments/{$copy->attachments[0]->id}/drive")->assertJsonValidationErrors('size');
    }

    public function test_pasted_images_travel_as_inline_parts_and_show_in_the_body(): void
    {
        $this->actingAs($this->ada);
        $draft = $this->postJson('/mail/drafts', ['to' => [['email' => $this->address($this->grace)]], 'subject' => 'Look'])->json('id');
        $image = $this->post("/mail/drafts/{$draft}/attachments", ['file' => UploadedFile::fake()->image('cat.png'), 'inline' => true])->assertCreated()->json();
        $unused = $this->post("/mail/drafts/{$draft}/attachments", ['file' => UploadedFile::fake()->image('dog.png'), 'inline' => true])->json();

        $this->postJson('/mail/send', ['draft' => $draft, 'to' => [['email' => $this->address($this->grace)]], 'subject' => 'Look', 'html' => '<p>Cat:</p><img src="'.$image['url'].'">'])->assertCreated();

        $sent = Mailboxes::for($this->ada)->messages()->with('attachments')->sole();
        $this->assertStringContainsString('cid:'.$image['content_id'], $sent->html);
        $this->assertSame(['cat.png'], $sent->attachments->pluck('name')->all(), 'an image taken out of the body is not sent');

        $copy = Mailboxes::for($this->grace)->messages()->sole();
        $this->actingAs($this->grace)->getJson("/mail/threads/{$copy->thread_id}")
            ->assertJsonPath('messages.0.attachments', [])
            ->assertJsonPath('messages.0.html', fn (string $html) => str_contains($html, "/mail/attachments/{$copy->attachments()->sole()->id}?inline=1"));
        $this->get("/mail/attachments/{$copy->attachments()->sole()->id}?inline=1")->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->assertNull(MailAttachment::find($unused['id']));
    }

    public function test_forwarding_brings_the_attachments_along(): void
    {
        $this->actingAs($this->ada);
        $draft = $this->postJson('/mail/drafts', ['subject' => 'Report'])->json('id');
        $this->post("/mail/drafts/{$draft}/attachments", ['file' => UploadedFile::fake()->create('report.pdf', 10, 'application/pdf')]);
        $this->postJson('/mail/send', ['draft' => $draft, 'to' => [['email' => $this->address($this->grace)]], 'subject' => 'Report', 'html' => 'Here'])->assertCreated();
        $received = Mailboxes::for($this->grace)->messages()->sole();

        $this->actingAs($this->grace);
        $forward = $this->postJson('/mail/drafts', ['subject' => 'Fwd: Report'])->json('id');
        $this->postJson("/mail/drafts/{$forward}/attachments/forward", ['message' => $received->id])
            ->assertCreated()->assertJsonPath('attachments.0.name', 'report.pdf');
        $notMine = Mailboxes::for($this->ada)->messages()->sole();
        $this->postJson("/mail/drafts/{$forward}/attachments/forward", ['message' => $notMine->id])->assertNotFound();
    }

    public function test_a_forwarded_inline_image_goes_out_as_the_forwards_own_part(): void
    {
        $this->actingAs($this->ada);
        $draft = $this->postJson('/mail/drafts', ['subject' => 'Look'])->json('id');
        $image = $this->post("/mail/drafts/{$draft}/attachments", ['file' => UploadedFile::fake()->image('cat.png'), 'inline' => true])->json();
        $this->postJson('/mail/send', ['draft' => $draft, 'to' => [['email' => $this->address($this->grace)]], 'subject' => 'Look', 'html' => '<img src="'.$image['url'].'">']);

        $forward = $this->postJson('/mail/drafts', ['subject' => 'Fwd: Look'])->json('id');
        $this->postJson("/mail/drafts/{$forward}/attachments/forward", ['message' => $draft])->assertCreated()->assertJsonPath('attachments', []);
        $this->postJson('/mail/send', ['draft' => $forward, 'to' => [['email' => 'alan@example.org']], 'subject' => 'Fwd: Look', 'html' => '<p>FYI</p><img src="'.$image['url'].'">'])->assertCreated();

        $sent = MailMessage::with('attachments')->find($forward);
        $this->assertStringContainsString('cid:'.$image['content_id'], $sent->html);
        $this->assertSame(['cat.png'], $sent->attachments->pluck('name')->all());
    }

    public function test_the_drive_picker_lists_folders_and_finds_files_you_can_open(): void
    {
        $folder = DriveItem::factory()->for($this->ada, 'owner')->folder()->create(['name' => 'Reports']);
        DriveItem::factory()->for($this->ada, 'owner')->create(['name' => 'q3.pdf', 'parent_id' => $folder->id]);
        DriveItem::factory()->for($this->bob, 'owner')->create(['name' => 'q3-secret.pdf']);

        $this->actingAs($this->ada)->getJson('/mail/drive')->assertJsonPath('items.0.name', 'Reports')->assertJsonPath('items.0.type', 'folder');
        $this->getJson("/mail/drive?folder={$folder->id}")->assertJsonPath('items.*.name', ['q3.pdf']);
        $this->getJson('/mail/drive?q=q3')->assertJsonPath('items.*.name', ['q3.pdf']);
        $this->actingAs($this->bob)->getJson("/mail/drive?folder={$folder->id}")->assertForbidden();
    }

    public function test_undo_send_holds_the_message_until_released_or_cancelled(): void
    {
        $grace = $this->address($this->grace);
        $this->actingAs($this->ada);
        $held = $this->postJson('/mail/send', ['to' => [['email' => $grace]], 'subject' => 'Oops', 'html' => 'Hi', 'undo' => true])
            ->assertCreated()->assertJsonStructure(['undo_until'])->json('id');
        $this->assertSame(0, Mailboxes::for($this->grace)->messages()->count(), 'nothing leaves during the undo window');

        $this->postJson("/mail/outbox/{$held}/cancel")->assertOk()->assertJsonPath('draft', true)->assertJsonPath('subject', 'Oops');
        $this->postJson("/mail/outbox/{$held}/send")->assertJsonPath('sent', false);

        $again = $this->postJson('/mail/send', ['draft' => $held, 'to' => [['email' => $grace]], 'subject' => 'Fixed', 'html' => 'Hi', 'undo' => true])->json('id');
        $this->assertSame($held, $again, 'the draft is what gets sent');
        $this->actingAs($this->bob)->postJson("/mail/outbox/{$held}/send")->assertNotFound();
        $this->actingAs($this->ada)->postJson("/mail/outbox/{$held}/send")->assertJsonPath('sent', true);
        $this->postJson("/mail/outbox/{$held}/cancel")->assertConflict();

        $this->assertSame('Fixed', Mailboxes::for($this->grace)->messages()->sole()->subject);
        $this->assertSame(['SENT'], Mailboxes::for($this->ada)->messages()->sole()->labels);
    }

    public function test_scheduled_mail_and_unreleased_undo_windows_go_out_on_the_minute_tick(): void
    {
        $grace = $this->address($this->grace);
        $this->actingAs($this->ada);
        $this->postJson('/mail/send', ['to' => [['email' => $grace]], 'subject' => 'Monday', 'html' => 'Hi', 'send_at' => now()->addDay()->toIso8601String()])->assertCreated();
        $this->postJson('/mail/send', ['to' => [['email' => $grace]], 'subject' => 'Tab closed', 'html' => 'Hi', 'undo' => true]);
        $this->get('/mail?folder=scheduled')->assertInertia(fn (Assert $page) => $page->has('threads', 2)->where('counts.scheduled', 2));
        $this->postJson('/mail/send', ['to' => [['email' => $grace]], 'send_at' => now()->subMinute()->toIso8601String()])->assertUnprocessable();

        $this->travel(30)->seconds();
        $this->artisan('mail:tick');
        $this->assertSame(['Tab closed'], Mailboxes::for($this->grace)->messages()->pluck('subject')->all());

        $this->travel(1)->days();
        $this->artisan('mail:tick');
        $this->assertSame(['Tab closed', 'Monday'], Mailboxes::for($this->grace)->messages()->orderBy('sent_at')->pluck('subject')->all());
    }

    public function test_snoozed_conversations_come_back_on_top_unread_at_the_time_or_when_answered(): void
    {
        $first = $this->send($this->ada, [$this->address($this->grace)], 'Later');
        $this->travel(1)->minutes();
        $this->send($this->ada, [$this->address($this->grace)], 'Newer');
        $this->actingAs($this->grace);
        $later = Mailboxes::for($this->grace)->messages()->where('subject', 'Later')->sole();
        $later->update(['read' => true]);

        $this->patchJson('/mail/threads', ['threads' => [$later->thread_id], 'action' => 'snooze', 'until' => now()->addHours(3)->toIso8601String()])->assertOk();
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->has('threads', 1));
        $this->get('/mail?folder=snoozed')->assertInertia(fn (Assert $page) => $page->has('threads', 1)->where('threads.0.snoozed_until', fn ($until) => $until !== null));

        $this->travel(3)->hours();
        $this->artisan('mail:tick');
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->has('threads', 2)->where('threads.0.subject', 'Later')->where('threads.0.unread', true));

        // A reply wakes it before its time.
        $this->patchJson('/mail/threads', ['threads' => [$later->thread_id], 'action' => 'snooze', 'until' => now()->addDay()->toIso8601String()]);
        $this->actingAs($this->ada)->postJson('/mail/send', ['to' => [['email' => $this->address($this->grace)]], 'subject' => 'Re: Later', 'html' => 'Ping', 'in_reply_to' => Mailboxes::for($this->ada)->messages()->where('thread_id', $first)->value('message_id')]);
        $this->assertFalse(Mailboxes::for($this->grace)->messages()->whereJsonContains('labels', 'SNOOZED')->exists());
    }

    public function test_filters_sort_incoming_mail_and_can_tidy_what_is_already_there(): void
    {
        $this->send($this->ada, [$this->address($this->grace)], 'Invoice 41');
        $this->actingAs($this->grace);
        $label = $this->postJson('/mail/labels', ['name' => 'Invoices'])->json('id');

        $this->postJson('/mail/filters', ['criteria' => ['from' => ''], 'actions' => ['star' => true]])->assertJsonValidationErrors('criteria');
        $this->postJson('/mail/filters', ['criteria' => ['subject' => 'invoice'], 'actions' => []])->assertJsonValidationErrors('actions');
        $this->postJson('/mail/filters', ['criteria' => ['subject' => 'invoice'], 'actions' => ['label' => 'someone-elses']])->assertJsonValidationErrors('actions.label');
        $filter = $this->postJson('/mail/filters', [
            'criteria' => ['from' => 'acme.megawerk.eu', 'subject' => 'invoice', 'doesnt_have' => 'draft'],
            'actions' => ['label' => $label, 'skip_inbox' => true, 'mark_read' => true],
            'apply_existing' => true,
        ])->assertCreated()->assertJsonPath('applied', 1)->json('id');

        $this->send($this->ada, [$this->address($this->grace)], 'Invoice 42');
        $this->send($this->ada, [$this->address($this->grace)], 'Lunch?');
        $this->send($this->ada, [$this->address($this->grace)], 'Invoice draft');

        $this->actingAs($this->grace)->get("/mail?folder={$label}")->assertInertia(fn (Assert $page) => $page->has('threads', 2));
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->has('threads', 2)->where('counts.inbox', 2));

        $this->actingAs($this->bob)->deleteJson("/mail/filters/{$filter}")->assertNotFound();
        $this->actingAs($this->grace)->deleteJson("/mail/labels/{$label}");
        $this->assertSame(['skip_inbox' => true, 'mark_read' => true], MailFilter::find($filter)->actions);
    }

    public function test_a_filter_can_answer_with_a_template_once_a_day_per_sender(): void
    {
        $this->actingAs($this->grace);
        $template = $this->postJson('/mail/templates', ['name' => 'Got it', 'subject' => 'Thanks, we have your order', 'html' => '<p>We’ll ship it soon.</p>'])->json('id');
        $this->postJson('/mail/filters', ['criteria' => ['subject' => 'order'], 'actions' => ['template' => 'someone-elses']])->assertJsonValidationErrors('actions.template');
        $this->postJson('/mail/filters', ['criteria' => ['subject' => 'order'], 'actions' => ['template' => $template, 'star' => true]])->assertCreated();
        $replies = fn () => Mailboxes::for($this->ada)->messages()->where('subject', 'Thanks, we have your order')->get();

        $this->send($this->ada, [$this->address($this->grace)], 'My order');
        $this->assertCount(1, $replies());
        $this->assertStringContainsString('We’ll ship it soon.', $replies()->sole()->html);
        $this->assertSame(Mailboxes::for($this->ada)->messages()->where('subject', 'My order')->value('message_id'), $replies()->sole()->in_reply_to);
        // Again the same day: no second answer. Mail that doesn't match: none.
        $this->send($this->ada, [$this->address($this->grace)], 'Another order');
        $this->send($this->ada, [$this->address($this->grace)], 'Lunch?');
        $this->assertCount(1, $replies());
        $this->travel(25)->hours();
        $this->send($this->ada, [$this->address($this->grace)], 'Third order');
        $this->assertCount(2, $replies());

        // Deleting the template takes it out of the filter, which keeps its other actions.
        $this->actingAs($this->grace)->deleteJson("/mail/templates/{$template}")->assertOk();
        $this->assertSame(['star' => true], MailFilter::sole()->actions);
    }

    public function test_new_mail_for_desktop_notifications_since_the_last_check(): void
    {
        $this->travelTo('2026-11-05T09:00:00Z');
        $this->send($this->ada, [$this->address($this->grace)], 'Before');
        $this->travel(2)->minutes();
        $this->send($this->ada, [$this->address($this->grace)], 'After');
        $this->send($this->grace, [$this->address($this->ada)], 'Mine to Ada');

        $new = $this->actingAs($this->grace)->getJson('/mail/new?since=2026-11-05T09:01:00Z')->assertOk();
        $this->assertSame(['After'], array_column($new->json('messages'), 'subject'));
        $this->assertSame('Ada', $new->json('messages.0.from'));
        $this->assertTrue($new->json('messages.0.important'), 'a colleague');
        // Read mail doesn't notify, and it never looks back more than ten minutes.
        Mailboxes::for($this->grace)->messages()->where('subject', 'After')->update(['read' => true]);
        $this->getJson('/mail/new?since=2026-11-05T09:01:00Z')->assertJsonPath('messages', []);
        $this->travel(30)->minutes();
        $this->getJson('/mail/new?since=2026-11-01T00:00:00Z')->assertJsonPath('messages', []);
        $this->getJson('/mail/new')->assertJsonValidationErrors('since');
    }

    public function test_nudges_suggest_mail_to_answer_and_sent_mail_to_follow_up_on(): void
    {
        $this->travelTo('2026-11-01T09:00:00Z');
        $grace = $this->address($this->grace);
        $this->send($this->ada, [$grace], 'Can you review this?');           // from a colleague: important
        $this->send($this->grace, [$this->address($this->ada)], 'Lunch Friday?'); // Grace asks, nobody answers
        $this->receive("From: news@shop.example\r\nTo: {$grace}\r\nSubject: Sale\r\nList-Unsubscribe: <https://shop.example/u>\r\n\r\nBuy", $this->grace);
        $nudges = fn () => collect($this->actingAs($this->grace)->get('/mail')->viewData('page')['props']['nudges'])->mapWithKeys(fn ($nudge) => [$nudge['subject'] => $nudge['kind']])->all();

        $this->assertSame([], $nudges(), 'not before three days');
        $this->travel(4)->days();
        $this->assertEqualsCanonicalizing(['Can you review this?' => 'reply', 'Lunch Friday?' => 'follow_up'], $nudges());

        // Answering ends the nudge, and so does waving it away.
        $review = Mailboxes::for($this->grace)->messages()->where('subject', 'Can you review this?')->sole();
        $this->postJson('/mail/send', ['to' => [['email' => $this->address($this->ada)]], 'subject' => 'Re: Can you review this?', 'html' => 'Done', 'in_reply_to' => $review->message_id])->assertCreated();
        $lunch = Mailboxes::for($this->grace)->messages()->where('subject', 'Lunch Friday?')->value('thread_id');
        $this->postJson("/mail/nudges/{$lunch}/dismiss")->assertOk();
        $this->assertSame([], $nudges());

        $this->putJson('/mail/settings', ['nudges' => false])->assertOk();
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->where('settings.nudges', false)->where('nudges', []));
    }

    public function test_mail_from_colleagues_and_people_you_write_to_is_marked_important(): void
    {
        $grace = $this->address($this->grace);
        $this->send($this->ada, [$grace], 'From a colleague');
        $news = "From: news@shop.example\r\nTo: {$grace}\r\nSubject: Sale\r\n\r\nBuy";
        $this->call('POST', '/internal/mail/inbound?to[]='.$grace, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $news);
        $alan = "From: Alan <alan@example.org>\r\nTo: {$grace}\r\nSubject: Hi\r\n\r\nHello";
        $this->call('POST', '/internal/mail/inbound?to[]='.$grace, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $alan);

        $important = fn () => Mailboxes::for($this->grace)->messages()->labelled('IMPORTANT')->pluck('subject')->sort()->values()->all();
        $this->assertSame(['From a colleague'], $important());

        // Once you write to someone, their mail counts.
        $this->send($this->grace, ['alan@example.org'], 'Re: Hi');
        $this->call('POST', '/internal/mail/inbound?to[]='.$grace, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], str_replace('Subject: Hi', 'Subject: Again', $alan));
        $this->assertSame(['Again', 'From a colleague'], $important());

        $sale = Mailboxes::for($this->grace)->messages()->where('subject', 'Sale')->value('thread_id');
        $this->actingAs($this->grace)->patchJson('/mail/threads', ['threads' => [$sale], 'action' => 'important'])->assertOk();
        $this->get('/mail?folder=important')->assertInertia(fn (Assert $page) => $page->has('threads', 3)->where('threads.0.important', true));
        $this->patchJson('/mail/threads', ['threads' => [$sale], 'action' => 'not_important']);
        $this->assertNotContains('Sale', $important());
    }

    public function test_muted_conversations_stay_out_of_the_inbox_when_answered(): void
    {
        $thread = $this->send($this->ada, [$this->address($this->grace), $this->address($this->bob)], 'Big thread');
        $copy = Mailboxes::for($this->grace)->messages()->sole();
        $this->actingAs($this->grace)->patchJson('/mail/threads', ['threads' => [$copy->thread_id], 'action' => 'mute'])->assertOk();

        $this->actingAs($this->bob)->postJson('/mail/send', [
            'to' => [['email' => $this->address($this->ada)], ['email' => $this->address($this->grace)]],
            'subject' => 'Re: Big thread', 'html' => 'Me too', 'in_reply_to' => $copy->message_id,
        ]);
        $reply = Mailboxes::for($this->grace)->messages()->where('subject', 'Re: Big thread')->sole();
        $this->assertSame($copy->thread_id, $reply->thread_id);
        $this->assertFalse($reply->hasLabel('INBOX'));
        $this->assertTrue($reply->hasLabel('MUTED'));
        $this->assertTrue(Mailboxes::for($this->ada)->messages()->where('subject', 'Re: Big thread')->sole()->hasLabel('INBOX'), 'muting is yours alone');
    }

    public function test_mail_from_blocked_senders_goes_to_spam(): void
    {
        $grace = $this->address($this->grace);
        $this->actingAs($this->grace)->postJson('/mail/blocked', ['email' => 'Pest@Example.org'])->assertJsonPath('blocked', ['pest@example.org']);
        $this->postJson('/mail/blocked', ['email' => $grace])->assertUnprocessable();

        $raw = "From: pest@example.org\r\nTo: {$grace}\r\nSubject: Buy now\r\n\r\nSpam";
        $this->call('POST', '/internal/mail/inbound?to[]='.$grace, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $raw);
        $this->assertSame(['SPAM'], Mailboxes::for($this->grace)->messages()->sole()->labels);

        $this->actingAs($this->grace)->deleteJson('/mail/blocked', ['email' => 'pest@example.org'])->assertJsonPath('blocked', []);
        $this->call('POST', '/internal/mail/inbound?to[]='.$grace, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], str_replace('Buy now', 'Sorry', $raw));
        $this->assertSame(['INBOX'], Mailboxes::for($this->grace)->messages()->where('subject', 'Sorry')->sole()->labels);
    }

    public function test_people_you_write_to_often_are_suggested_first(): void
    {
        $this->send($this->ada, ['alan@example.org'], 'One');
        $this->send($this->ada, ['alice@example.org'], 'Two');
        $this->actingAs($this->ada)->postJson('/mail/send', ['to' => [['email' => 'alice@example.org', 'name' => 'Alice']], 'subject' => 'Three', 'html' => 'x']);

        $this->getJson('/mail/contacts?q=example')->assertJsonPath('people', [
            ['name' => 'Alice', 'email' => 'alice@example.org'],
            ['name' => null, 'email' => 'alan@example.org'],
        ]);
        $this->actingAs($this->grace)->getJson('/mail/contacts?q=example')->assertJsonPath('people', []);
    }

    public function test_a_conversation_prints_and_a_message_downloads_as_eml(): void
    {
        $this->actingAs($this->ada);
        $draft = $this->postJson('/mail/drafts', ['subject' => 'Report'])->json('id');
        $this->post("/mail/drafts/{$draft}/attachments", ['file' => UploadedFile::fake()->create('report.pdf', 10, 'application/pdf')]);
        $thread = $this->postJson('/mail/send', ['draft' => $draft, 'to' => [['email' => 'alan@example.org', 'name' => 'Alan']], 'subject' => 'Report', 'html' => '<p>See attached</p>'])->json('thread_id');

        $print = $this->get("/mail/threads/{$thread}/print")->assertOk()->assertSee('Report')->assertSee('<p>See attached</p>', false)->assertSee('report.pdf');
        $this->assertStringContainsString("default-src 'none'", $print->headers->get('Content-Security-Policy'));
        $eml = $this->get("/mail/messages/{$draft}/download")->assertOk()->assertHeader('Content-Type', 'message/rfc822')->getContent();
        $this->assertStringContainsString('Subject: Report', $eml);
        $this->assertStringContainsString('To: Alan <alan@example.org>', $eml);
        $this->assertStringContainsString('filename=report.pdf', $eml);

        $this->actingAs($this->bob)->get("/mail/threads/{$thread}/print")->assertNotFound();
        $this->get("/mail/messages/{$draft}/download")->assertNotFound();
    }

    public function test_inbox_categories_sort_mail_into_tabs_and_mail_can_move_between_them(): void
    {
        $grace = $this->address($this->grace);
        $mail = fn (string $from, string $subject, string $headers = '') => $this->receive("From: {$from}\r\nTo: {$grace}\r\nSubject: {$subject}\r\n{$headers}\r\nHi", $this->grace);
        $mail('news@shop.example', 'Winter sale', "List-Unsubscribe: <https://shop.example/u>\r\n");
        $mail('notification@facebookmail.com', 'Ada tagged you');
        $mail('no-reply@bank.example', 'Your statement is ready');
        $mail('dev@lists.example', 'Re: patch', "List-Id: <dev.lists.example>\r\nList-Post: <mailto:dev@lists.example>\r\n");
        $mail('alan@example.org', 'Coffee?');
        $this->send($this->ada, [$grace], 'From a colleague');
        $this->actingAs($this->grace);
        $subjects = fn (string $query = '') => collect($this->get('/mail'.$query)->viewData('page')['props']['threads'])->pluck('subject')->sort()->values()->all();

        // Off: one inbox with everything.
        $this->assertCount(6, $subjects());
        $this->putJson('/mail/settings', ['categories' => ['promotions', 'social', 'updates', 'forums']])->assertOk();
        $this->assertSame(['Coffee?', 'From a colleague'], $subjects());
        $this->assertSame(['Winter sale'], $subjects('?category=promotions'));
        $this->assertSame(['Ada tagged you'], $subjects('?category=social'));
        $this->assertSame(['Your statement is ready'], $subjects('?category=updates'));
        $this->assertSame(['Re: patch'], $subjects('?category=forums'));
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->where('category', 'primary')->where('counts.categories.promotions', 1)->where('counts.categories.primary', 2));

        // A tab that's off goes back into Primary; moving a conversation changes its tab.
        $this->putJson('/mail/settings', ['categories' => ['promotions']])->assertOk();
        $this->assertCount(5, $subjects());
        $sale = Mailboxes::for($this->grace)->messages()->where('subject', 'Winter sale')->value('thread_id');
        $this->patchJson('/mail/threads', ['threads' => [$sale], 'category' => 'primary'])->assertOk();
        $this->assertSame([], $subjects('?category=promotions'));
        $this->patchJson('/mail/threads', ['threads' => [$sale], 'category' => 'promotions'])->assertOk();
        $this->assertSame(['Winter sale'], $subjects('?category=promotions'));
        $this->putJson('/mail/settings', ['categories' => ['spam']])->assertUnprocessable();
        // The tabs are for the default inbox type only.
        $this->putJson('/mail/settings', ['inbox_type' => 'unread'])->assertOk();
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->where('category', null)->has('threads', 6));
    }

    public function test_with_conversation_view_off_each_message_has_its_own_row(): void
    {
        $grace = $this->address($this->grace);
        $this->send($this->ada, [$grace], 'Plan');
        $first = Mailboxes::for($this->grace)->messages()->sole();
        $this->travel(1)->minutes();
        $this->actingAs($this->grace)->postJson('/mail/send', ['to' => [['email' => $this->address($this->ada)]], 'subject' => 'Re: Plan', 'html' => 'Ok', 'in_reply_to' => $first->message_id])->assertCreated();
        $reply = Mailboxes::for($this->ada)->messages()->where('subject', 'Re: Plan')->sole();
        $this->travel(1)->minutes();
        $this->actingAs($this->ada)->postJson('/mail/send', ['to' => [['email' => $grace]], 'subject' => 'Re: Plan', 'html' => 'Thanks', 'in_reply_to' => $reply->message_id])->assertCreated();
        $this->actingAs($this->grace);

        $this->get('/mail?folder=all')->assertInertia(fn (Assert $page) => $page->has('threads', 1)->where('threads.0.count', 3));
        $this->putJson('/mail/settings', ['conversation_view' => false])->assertOk();
        $rows = collect($this->get('/mail?folder=all')->viewData('page')['props']['threads']);
        $this->assertCount(3, $rows);
        $this->assertSame([1, 1, 1], $rows->pluck('count')->all());

        // A row opens on its own; archiving it leaves the rest of the conversation where it is.
        $latest = $rows->first()['id'];
        $this->getJson("/mail/threads/{$latest}")->assertJsonCount(1, 'messages')->assertJsonPath('messages.0.html', fn ($html) => str_contains($html, 'Thanks'));
        $this->patchJson('/mail/threads', ['threads' => [$latest], 'action' => 'archive'])->assertOk();
        $this->assertSame(['Plan'], collect($this->get('/mail')->viewData('page')['props']['threads'])->pluck('subject')->all());
        // Someone else's message stays theirs.
        $this->actingAs($this->bob)->getJson("/mail/threads/{$latest}")->assertNotFound();
    }

    private function receive(string $raw, User $to): void
    {
        $this->call('POST', '/internal/mail/inbound?to[]='.$this->address($to), [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $raw)->assertOk();
    }

    public function test_remote_images_load_through_the_proxy_and_never_from_the_sender(): void
    {
        $this->app->instance(SafeFetch::class, new class extends SafeFetch
        {
            protected function resolve(string $host): array
            {
                return ['shop.example' => ['93.184.216.34'], 'sneaky.example' => ['93.184.216.34', '10.0.0.5']][$host] ?? [];
            }
        });
        Http::fake([
            'https://shop.example/pixel.png' => Http::response('PNG', 200, ['Content-Type' => 'image/png']),
            'https://shop.example/page' => Http::response('<html>', 200, ['Content-Type' => 'text/html']),
            'https://shop.example/hop' => Http::response('', 302, ['Location' => 'http://169.254.169.254/latest/meta-data']),
        ]);
        $grace = $this->address($this->grace);
        $this->receive("From: shop@shop.example\r\nTo: {$grace}\r\nSubject: Sale\r\nContent-Type: text/html\r\n\r\n<p style=\"background:url(https://shop.example/bg.png)\">Sale</p><img src=\"https://shop.example/pixel.png\">", $this->grace);

        $thread = Mailboxes::for($this->grace)->messages()->sole()->thread_id;
        $html = $this->actingAs($this->grace)->getJson("/mail/threads/{$thread}")->json('messages.0.html');
        $this->assertStringNotContainsString('https://shop.example', $html, 'nothing loads from the sender');
        preg_match('#src="([^"]+/mail/image\?[^"]+)"#', $html, $match);
        $this->get(html_entity_decode($match[1]))->assertOk()->assertHeader('Content-Type', 'image/png');

        $proxy = fn (string $url, ?string $signature = null) => $this->get('/mail/image?'.http_build_query(['u' => rtrim(strtr(base64_encode($url), '+/', '-_'), '='), 's' => $signature ?? substr(hash_hmac('sha256', 'mail-image|'.$url, config('app.key')), 0, 32)]));
        $proxy('https://shop.example/pixel.png', 'forged')->assertNotFound();
        $proxy('https://shop.example/page')->assertNotFound();
        $proxy('http://127.0.0.1/admin')->assertNotFound();
        $proxy('https://sneaky.example/x.png')->assertNotFound();
        $proxy('https://shop.example/hop')->assertNotFound();
        $proxy('https://shop.example:8080/pixel.png')->assertNotFound();
        $this->actingAs($this->bob);
        Http::assertNotSent(fn ($request) => str_contains($request->url(), '169.254') || str_contains($request->url(), '127.0.0.1') || str_contains($request->url(), 'sneaky'));
    }

    public function test_asking_before_showing_images_holds_them_back_and_replies_quote_the_original(): void
    {
        $grace = $this->address($this->grace);
        $this->receive("From: shop@shop.example\r\nTo: {$grace}\r\nSubject: Sale\r\nContent-Type: text/html\r\n\r\n<img src=\"https://shop.example/pixel.png\">", $this->grace);
        $this->send($this->ada, [$grace], 'Logo', ['html' => '<img src="https://acme.example/logo.png">']);
        $this->actingAs($this->grace)->putJson('/mail/settings', ['ask_images' => true])->assertOk();

        $mailbox = Mailboxes::for($this->grace);
        $sale = $mailbox->messages()->where('subject', 'Sale')->sole();
        $this->getJson("/mail/threads/{$sale->thread_id}")->assertJsonPath('messages.0.images_blocked', true)
            ->assertJsonPath('messages.0.html', fn ($html) => ! str_contains($html, ' src='));
        $shown = $this->getJson("/mail/threads/{$sale->thread_id}?images=1")->assertJsonPath('messages.0.images_blocked', false)->json('messages.0.html');
        $logo = $mailbox->messages()->where('subject', 'Logo')->sole();
        $this->getJson("/mail/threads/{$logo->thread_id}")->assertJsonPath('messages.0.images_blocked', false, 'a colleague’s images show');

        // Replying quotes the message as shown; what's sent points at the original image again.
        $this->postJson('/mail/send', ['to' => [['email' => 'shop@shop.example']], 'subject' => 'Re: Sale', 'html' => '<p>Thanks</p><blockquote>'.$shown.'</blockquote>', 'in_reply_to' => $sale->message_id])->assertCreated();
        $reply = $mailbox->messages()->where('subject', 'Re: Sale')->sole();
        $this->assertStringContainsString('src="https://shop.example/pixel.png"', $reply->html);
        $this->assertStringNotContainsString('/mail/image', $reply->html);
    }

    public function test_only_our_mail_servers_authentication_results_count(): void
    {
        config(['megawerk.mail.authserv_id' => 'mx.megawerk.test']);
        $grace = $this->address($this->grace);
        $mail = fn (string $from, string $results, string $subject) => "Authentication-Results: {$results}\r\nFrom: {$from}\r\nTo: {$grace}\r\nSubject: {$subject}\r\n\r\nHello";

        $this->receive($mail('bank@bank.example', 'mx.megawerk.test; spf=fail smtp.mailfrom=evil.example; dkim=none; dmarc=fail (p=reject) header.from=bank.example', 'Verify your account'), $this->grace);
        // Our server adds its header on top; one the sender wrote in sits below it.
        $this->receive(str_replace("\r\nFrom:", "\r\nAuthentication-Results: mx.megawerk.test; spf=pass; dkim=pass header.d=bank.example; dmarc=pass\r\nFrom:", $mail('bank@bank.example', 'mx.megawerk.test; spf=fail; dmarc=fail', 'Forged pass')), $this->grace);
        $this->receive($mail('ceo@acme.megawerk.eu', 'evil.example; dmarc=pass', 'Wire the money'), $this->grace);
        $this->receive($mail('news@shop.example', 'mx.megawerk.test; spf=pass smtp.mailfrom=shop.example; dkim=pass header.d=shop.example header.s=s1; dmarc=pass header.from=shop.example', 'Real news'), $this->grace);

        $labels = Mailboxes::for($this->grace)->messages()->get()->mapWithKeys(fn ($message) => [$message->subject => [$message->labels[0], $message->auth['spam_reason'] ?? null]]);
        $this->assertSame(['SPAM', 'dmarc'], $labels['Verify your account']);
        $this->assertSame(['SPAM', 'dmarc'], $labels['Forged pass'], 'the topmost header is ours; one written by the sender below it is not');
        $this->assertSame(['SPAM', 'spoofed'], $labels['Wire the money'], 'someone else’s server can’t vouch for our domain');
        $this->assertSame(['INBOX', null], $labels['Real news']);

        $news = Mailboxes::for($this->grace)->messages()->where('subject', 'Real news')->sole();
        $this->actingAs($this->grace)->getJson("/mail/threads/{$news->thread_id}")
            ->assertJsonPath('messages.0.auth', ['spf' => 'pass', 'mailfrom' => 'shop.example', 'dkim' => 'pass', 'dkim_domain' => 'shop.example', 'dmarc' => 'pass']);
    }

    public function test_the_mail_servers_spam_verdict_counts_only_when_configured(): void
    {
        $raw = fn (string $subject) => "X-Spam-Status: Yes, score=12.1\r\nFrom: x@spam.example\r\nTo: {$this->address($this->grace)}\r\nSubject: {$subject}\r\n\r\nWin";
        $this->receive($raw('Untrusted'), $this->grace);
        config(['megawerk.mail.trust_spam_header' => true]);
        $this->receive($raw('Trusted'), $this->grace);

        $this->assertSame(['INBOX'], Mailboxes::for($this->grace)->messages()->where('subject', 'Untrusted')->sole()->labels);
        $this->assertSame(['SPAM'], Mailboxes::for($this->grace)->messages()->where('subject', 'Trusted')->sole()->labels);
    }

    public function test_the_spam_filter_learns_from_what_you_report(): void
    {
        $grace = $this->address($this->grace);
        foreach (range(1, 5) as $i) {
            $this->receive("From: deals{$i}@cheap-pills.example\r\nTo: {$grace}\r\nSubject: Cheap pills discount {$i}\r\n\r\nBuy cheap pills now, huge discount, limited offer", $this->grace);
            $this->receive("From: friend{$i}@club.example\r\nTo: {$grace}\r\nSubject: Climbing on Saturday {$i}\r\n\r\nShall we go climbing at the gym on Saturday morning?", $this->grace);
        }
        $mailbox = Mailboxes::for($this->grace);
        $threads = fn (string $like) => $mailbox->messages()->where('subject', 'like', $like)->pluck('thread_id')->all();
        $this->actingAs($this->grace)->patchJson('/mail/threads', ['threads' => $threads('Cheap%'), 'action' => 'spam'])->assertOk();
        $this->patchJson('/mail/threads', ['threads' => $threads('Climbing%'), 'action' => 'spam']);
        $this->patchJson('/mail/threads', ['threads' => $threads('Climbing%'), 'action' => 'not_spam']);

        $this->receive("From: offers@pills-direct.example\r\nTo: {$grace}\r\nSubject: Huge discount on pills\r\n\r\nCheap pills, limited offer, buy now", $this->grace);
        $this->receive("From: friend9@club.example\r\nTo: {$grace}\r\nSubject: Climbing again?\r\n\r\nSaturday morning at the gym?", $this->grace);
        $this->assertSame([['SPAM'], 'learned'], [$mailbox->messages()->where('subject', 'Huge discount on pills')->value('labels'), $mailbox->messages()->where('subject', 'Huge discount on pills')->sole()->auth['spam_reason']]);
        $this->assertSame(['INBOX'], $mailbox->messages()->where('subject', 'Climbing again?')->sole()->labels);
        $this->assertSame([5, 5], [MailSetting::find($mailbox->id)->spam_trained, MailSetting::find($mailbox->id)->ham_trained], 'changing your mind unlearns the first verdict');

        // Someone you write to isn't judged by words.
        $this->send($this->grace, ['offers@pills-direct.example'], 'Stop');
        $this->receive("From: offers@pills-direct.example\r\nTo: {$grace}\r\nSubject: Cheap pills discount\r\n\r\nCheap pills, limited offer", $this->grace);
        $this->assertContains('INBOX', $mailbox->messages()->where('subject', 'Cheap pills discount')->sole()->labels);
    }

    public function test_the_vacation_responder_answers_each_sender_once(): void
    {
        $this->actingAs($this->grace)->putJson('/mail/settings', [
            'vacation' => ['enabled' => true, 'subject' => 'Away', 'message' => 'Back Monday', 'contacts_only' => false],
        ])->assertOk();

        $this->send($this->ada, [$this->address($this->grace)], 'One');
        $this->send($this->ada, [$this->address($this->grace)], 'Two');

        $replies = Mailboxes::for($this->ada)->messages()->labelled('INBOX')->get();
        $this->assertCount(1, $replies);
        $this->assertSame('Away', $replies[0]->subject);
    }

    public function test_contacts_suggest_colleagues_from_the_same_organization_only(): void
    {
        $this->address($this->grace);
        $this->address($this->bob);

        $this->actingAs($this->ada)->getJson('/mail/contacts?q=')->assertJsonPath('people', [['name' => 'Grace', 'email' => 'grace@acme.megawerk.eu']]);
    }

    public function test_the_mail_server_hands_over_incoming_mail_by_envelope_recipient(): void
    {
        $address = $this->address($this->grace);
        $raw = "From: Alan <alan@example.org>\r\nTo: {$address}\r\nSubject: Hi Grace\r\nMessage-ID: <abc@example.org>\r\nContent-Type: text/html\r\n\r\n<p>Hello</p><img src=x onerror=alert(1)>";

        $this->call('POST', '/internal/mail/inbound?to[]='.$address, [], [], [], ['CONTENT_TYPE' => 'message/rfc822'], $raw)->assertForbidden();
        $this->call('POST', '/internal/mail/inbound?to[]='.$address, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret', 'CONTENT_TYPE' => 'message/rfc822'], $raw)->assertOk();
        $this->call('POST', '/internal/mail/inbound?to[]=ghost@acme.megawerk.eu', [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $raw)->assertNotFound();

        $message = Mailboxes::for($this->grace)->messages()->sole();
        $this->assertSame(['alan@example.org', 'Hi Grace', '<abc@example.org>'], [$message->from_email, $message->subject, $message->message_id]);
        $this->assertStringNotContainsString('onerror', $message->html);
    }

    public function test_inline_images_in_incoming_mail_show_in_the_body(): void
    {
        $address = $this->address($this->grace);
        $png = base64_encode(UploadedFile::fake()->image('logo.png')->getContent());
        $raw = "From: alan@example.org\r\nTo: {$address}\r\nSubject: Logo\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary=b\r\n\r\n"
            ."--b\r\nContent-Type: text/html\r\n\r\n<p>Our logo</p><img src=\"cid:logo.1@example.org\">\r\n"
            ."--b\r\nContent-Type: image/png; name=logo.png\r\nContent-ID: <logo.1@example.org>\r\nContent-Transfer-Encoding: base64\r\n\r\n{$png}\r\n--b--\r\n";
        $this->call('POST', '/internal/mail/inbound?to[]='.$address, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $raw)->assertOk();

        $message = Mailboxes::for($this->grace)->messages()->with('attachments')->sole();
        $attachment = $message->attachments->sole();
        $this->assertTrue($attachment->inline);
        $this->actingAs($this->grace)->getJson("/mail/threads/{$message->thread_id}")
            ->assertJsonPath('messages.0.attachments', [])
            ->assertJsonPath('messages.0.html', fn (string $html) => str_contains($html, "/mail/attachments/{$attachment->id}?inline=1"));
    }

    public function test_inbox_types_put_unread_conversations_first_under_their_own_heading(): void
    {
        $grace = $this->address($this->grace);
        $this->receive("From: old@shop.example\r\nTo: {$grace}\r\nSubject: Older unread\r\nDate: Mon, 02 Nov 2026 09:00:00 +0000\r\n\r\nHi", $this->grace);
        $this->receive("From: new@shop.example\r\nTo: {$grace}\r\nSubject: Newer read\r\nDate: Tue, 03 Nov 2026 09:00:00 +0000\r\n\r\nHi", $this->grace);
        Mailboxes::for($this->grace)->messages()->where('subject', 'Newer read')->update(['read' => true]);
        $this->actingAs($this->grace);

        $this->get('/mail')->assertInertia(fn ($page) => $page->where('threads.0.subject', 'Newer read')->where('threads.0.section', null));
        $this->putJson('/mail/settings', ['inbox_type' => 'unread', 'reading_pane' => 'right'])->assertOk();
        $this->get('/mail')->assertInertia(fn ($page) => $page->where('settings.reading_pane', 'right')
            ->where('threads.0.subject', 'Older unread')->where('threads.0.section', 'first')
            ->where('threads.1.subject', 'Newer read')->where('threads.1.section', 'rest'));
        // Searching and other folders keep plain date order.
        $this->get('/mail?q=Hi')->assertInertia(fn ($page) => $page->where('threads.0.subject', 'Newer read'));
        $this->putJson('/mail/settings', ['inbox_type' => 'everything'])->assertUnprocessable();

        // The pane below the list, and how many conversations a page holds.
        $this->putJson('/mail/settings', ['reading_pane' => 'below', 'page_size' => 25])->assertOk();
        $this->putJson('/mail/settings', ['page_size' => 30])->assertUnprocessable();
        foreach (range(1, 25) as $n) {
            $this->receive("From: shop{$n}@shop.example\r\nTo: {$grace}\r\nSubject: Offer {$n}\r\n\r\nHi", $this->grace);
        }
        $this->actingAs($this->grace)->get('/mail')->assertInertia(fn ($page) => $page->where('settings.reading_pane', 'below')
            ->where('settings.page_size', 25)->has('threads', 25)->where('more', true));
        $this->get('/mail?page=2')->assertInertia(fn ($page) => $page->has('threads', 2)->where('more', false));
    }

    public function test_one_click_unsubscribe_posts_to_the_list_and_never_to_internal_addresses(): void
    {
        $this->app->instance(SafeFetch::class, new class extends SafeFetch
        {
            protected function resolve(string $host): array
            {
                return ['news.example' => ['93.184.216.34'], 'inside.example' => ['10.0.0.8']][$host] ?? [];
            }
        });
        Http::fake(['https://news.example/*' => Http::response('', 200)]);
        $grace = $this->address($this->grace);
        $list = fn (string $subject, string $headers) => $this->receive("From: news@news.example\r\nTo: {$grace}\r\nSubject: {$subject}\r\n{$headers}\r\n\r\nNews", $this->grace);
        $list('Weekly', "List-Unsubscribe: <mailto:leave@news.example?subject=bye>, <https://news.example/u/1>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click");
        $list('Internal', "List-Unsubscribe: <https://inside.example/u/2>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click");
        $list('Old style', 'List-Unsubscribe: <mailto:leave@news.example>');
        $messages = Mailboxes::for($this->grace)->messages()->pluck('id', 'subject');
        $this->actingAs($this->grace);

        $thread = Mailboxes::for($this->grace)->messages()->where('subject', 'Weekly')->value('thread_id');
        $this->getJson("/mail/threads/{$thread}")->assertJsonPath('messages.0.unsubscribe', ['mailto' => 'leave@news.example?subject=bye', 'url' => 'https://news.example/u/1', 'one_click' => true]);
        $this->postJson("/mail/messages/{$messages['Weekly']}/unsubscribe")->assertJson(['done' => true]);
        Http::assertSent(fn ($request) => $request->method() === 'POST' && $request->url() === 'https://news.example/u/1' && $request['List-Unsubscribe'] === 'One-Click');

        $this->postJson("/mail/messages/{$messages['Internal']}/unsubscribe")->assertJson(['done' => false, 'url' => 'https://inside.example/u/2']);
        $this->postJson("/mail/messages/{$messages['Old style']}/unsubscribe")->assertJson(['done' => false, 'mailto' => 'leave@news.example']);
        Http::assertSentCount(1);
        $this->actingAs($this->bob)->postJson("/mail/messages/{$messages['Weekly']}/unsubscribe")->assertNotFound();
    }
}
