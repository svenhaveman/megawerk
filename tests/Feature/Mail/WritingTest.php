<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Models\MailMessage;
use App\Models\MailSetting;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Writing mail: several signatures, templates, and sending from an alias. */
class WritingTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        config(['megawerk.mail.domain' => 'acme.test']);
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $acme = Organization::factory()->create();
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
        $this->actingAs($this->ada->fresh());
    }

    public function test_signatures_for_new_mail_and_replies(): void
    {
        $work = $this->postJson('/mail/signatures', ['name' => 'Work', 'html' => '<p>Ada, Acme</p><script>x</script>'])->assertCreated()->json('id');
        $short = $this->postJson('/mail/signatures', ['name' => 'Short', 'html' => '<p>A.</p>'])->assertCreated()->json('id');
        // The first one is used for both straight away.
        $this->assertSame([$work, $work], [MailSetting::sole()->signature_new, MailSetting::sole()->signature_reply]);

        $this->putJson('/mail/signature-defaults', ['signature_new' => $work, 'signature_reply' => $short])->assertOk();
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->where('settings.signature_reply', $short)->has('settings.signatures', 2)
            ->where('settings.signatures.1.html', '<p>Ada, Acme</p>'));

        $this->deleteJson("/mail/signatures/{$short}")->assertOk();
        $this->assertNull(MailSetting::sole()->signature_reply);
        // Someone else's can't be touched.
        $this->actingAs($this->grace->fresh())->deleteJson("/mail/signatures/{$work}")->assertNotFound();
        $this->putJson('/mail/signature-defaults', ['signature_new' => $work])->assertJsonValidationErrors('signature_new');
    }

    public function test_an_alias_can_have_signatures_of_its_own(): void
    {
        $mailbox = Mailboxes::for($this->ada->fresh());
        $mailbox->aliases()->create(['address' => 'sales@acme.test']);
        $settings = fn () => MailSetting::where('mailbox_id', $mailbox->id)->sole();
        $work = $this->postJson('/mail/signatures', ['name' => 'Work', 'html' => '<p>Ada</p>'])->assertCreated()->json('id');
        $sales = $this->postJson('/mail/signatures', ['name' => 'Sales', 'html' => '<p>Acme Sales</p>'])->assertCreated()->json('id');

        $this->putJson('/mail/signature-defaults', ['address' => 'sales@acme.test', 'signature_new' => $sales, 'signature_reply' => 'same'])->assertOk();
        // The mailbox's own stay as they were.
        $this->assertSame([$work, $work], [$settings()->signature_new, $settings()->signature_reply]);
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->where('settings.address_signatures', ['sales@acme.test' => ['new' => $sales]]));
        $this->putJson('/mail/signature-defaults', ['signature_new' => 'same'])->assertJsonValidationErrors('signature_new');

        // Only the mailbox's own aliases, and only its own signatures.
        $this->putJson('/mail/signature-defaults', ['address' => 'ceo@elsewhere.example', 'signature_new' => $sales])->assertJsonValidationErrors('address');
        $graces = $this->actingAs($this->grace->fresh())->postJson('/mail/signatures', ['name' => 'G', 'html' => '<p>G</p>'])->json('id');
        $this->actingAs($this->ada->fresh())->putJson('/mail/signature-defaults', ['address' => 'sales@acme.test', 'signature_new' => $graces])->assertJsonValidationErrors('signature_new');

        // A deleted signature leaves the alias with none; "same" hands it back to the mailbox's.
        $this->deleteJson("/mail/signatures/{$sales}")->assertOk();
        $this->assertSame(['sales@acme.test' => ['new' => null]], $settings()->address_signatures);
        $this->putJson('/mail/signature-defaults', ['address' => 'sales@acme.test', 'signature_new' => 'same', 'signature_reply' => 'same'])->assertOk();
        $this->assertNull($settings()->address_signatures);
    }

    public function test_templates_are_saved_and_listed(): void
    {
        $id = $this->postJson('/mail/templates', ['name' => 'Thanks', 'subject' => 'Thank you', 'html' => '<p>Thanks for your order.</p>'])->assertCreated()->json('id');
        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->where('settings.templates.0.subject', 'Thank you'));
        $this->actingAs($this->grace->fresh())->deleteJson("/mail/templates/{$id}")->assertNotFound();
        $this->actingAs($this->ada->fresh())->deleteJson("/mail/templates/{$id}")->assertOk();
    }

    public function test_sending_from_an_alias_but_not_from_someone_elses_address(): void
    {
        $mailbox = Mailboxes::for($this->ada->fresh());
        $mailbox->aliases()->create(['address' => 'sales@acme.test']);
        $grace = Mailboxes::for($this->grace->fresh())->address;

        $this->get('/mail')->assertInertia(fn (Assert $page) => $page->where('settings.addresses', [$mailbox->address, 'sales@acme.test']));
        $this->postJson('/mail/send', ['to' => [['email' => $grace]], 'subject' => 'Hi', 'html' => '<p>x</p>', 'from' => 'sales@acme.test'])->assertCreated();
        $this->assertSame('sales@acme.test', MailMessage::where('mailbox_id', $mailbox->id)->where('subject', 'Hi')->value('from_email'));

        $this->postJson('/mail/send', ['to' => [['email' => $grace]], 'subject' => 'Spoof', 'html' => '<p>x</p>', 'from' => $grace])->assertJsonValidationErrors('from');
        $this->postJson('/mail/drafts', ['subject' => 'Draft', 'from' => 'ceo@elsewhere.example'])->assertJsonValidationErrors('from');
    }
}
