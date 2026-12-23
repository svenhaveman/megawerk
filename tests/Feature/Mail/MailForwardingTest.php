<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Mail\ForwardedMail;
use App\Mail\ForwardingConfirmationMail;
use App\Models\MailForwardingAddress;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** Forwarding: to confirmed addresses only, automatically or by filter, never round in circles. */
class MailForwardingTest extends TestCase
{
    use RefreshDatabase;

    private Organization $acme;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.edition' => 'cloud', 'megawerk.mail.inbound_secret' => 'inbound-test-secret']);
        Mail::fake();
        $this->acme = Organization::factory()->create(['name' => 'Acme']);
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->grace, OrganizationRole::Member);
    }

    private function receive(User $to, string $subject = 'Hello', string $extra = ''): void
    {
        $address = Mailboxes::for($to->fresh())->address;
        $raw = "From: Alan <alan@example.org>\r\nTo: {$address}\r\nSubject: {$subject}\r\n{$extra}\r\nHi there";
        $this->call('POST', '/internal/mail/inbound?to[]='.$address, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $raw)->assertOk();
    }

    /** Add a forwarding address and confirm it as its owner would. */
    private function confirmed(User $user, string $address): void
    {
        $this->actingAs($user)->postJson('/mail/forwarding', ['address' => $address])->assertCreated();
        $url = null;
        Mail::assertSent(ForwardingConfirmationMail::class, function ($mail) use ($address, &$url) {
            if ($mail->forwarding->address === $address) {
                $url = $mail->url;
            }

            return $mail->hasTo($address);
        });
        $this->post($url)->assertOk();
    }

    public function test_an_address_is_used_only_once_its_owner_confirms(): void
    {
        $this->actingAs($this->ada)->postJson('/mail/forwarding', ['address' => 'ada@home.example'])->assertCreated();
        $this->putJson('/mail/settings', ['forward_to' => 'ada@home.example'])->assertJsonValidationErrors('forward_to');

        $url = null;
        Mail::assertSent(ForwardingConfirmationMail::class, function ($mail) use (&$url) {
            $url = $mail->url;

            return true;
        });
        $this->get($url)->assertOk()->assertSee('Confirm forwarding');
        $this->assertNull(MailForwardingAddress::sole()->verified_at, 'opening the link (as link scanners do) confirms nothing');
        $this->post($url)->assertOk()->assertSee('Forwarding confirmed');
        $this->get('/mail/forwarding/confirm/not-a-token')->assertNotFound();

        $this->putJson('/mail/settings', ['forward_to' => 'ada@home.example', 'forward_keep' => 'archive'])->assertOk();
    }

    public function test_automatic_forwarding_sends_a_copy_as_the_mailbox_with_replies_to_the_sender(): void
    {
        $this->confirmed($this->ada, 'ada@home.example');
        $this->putJson('/mail/settings', ['forward_to' => 'ada@home.example', 'forward_keep' => 'archive']);

        $this->receive($this->ada, 'Invoice');
        $address = Mailboxes::for($this->ada->fresh())->address;
        Mail::assertSent(ForwardedMail::class, fn (ForwardedMail $mail) => $mail->destination === 'ada@home.example'
            && $mail->envelope()->from->address === $address && $mail->envelope()->from->name === 'Alan via '.config('app.name')
            && $mail->envelope()->replyTo[0]->address === 'alan@example.org');
        $this->assertNotContains('INBOX', Mailboxes::for($this->ada)->messages()->sole()->labels, 'MegaWerk’s copy is archived');
    }

    public function test_forwarding_within_megawerk_delivers_the_original_and_never_loops(): void
    {
        $graceAddress = Mailboxes::for($this->grace->fresh())->address;
        $adaAddress = Mailboxes::for($this->ada->fresh())->address;
        $this->confirmed($this->ada, $graceAddress);
        $this->putJson('/mail/settings', ['forward_to' => $graceAddress]);
        $this->confirmed($this->grace, $adaAddress);
        $this->putJson('/mail/settings', ['forward_to' => $adaAddress]);

        $this->receive($this->ada, 'Round and round');

        $this->assertSame(1, Mailboxes::for($this->ada)->messages()->count());
        $copy = Mailboxes::for($this->grace)->messages()->sole();
        $this->assertSame(['alan@example.org', 'Round and round'], [$copy->from_email, $copy->subject]);
        Mail::assertNotSent(ForwardedMail::class);
    }

    public function test_filters_forward_matching_mail_and_spam_and_looped_mail_never_go(): void
    {
        $this->confirmed($this->ada, 'books@accounting.example');
        $this->postJson('/mail/filters', ['criteria' => ['subject' => 'invoice'], 'actions' => ['forward' => 'stranger@else.example']])->assertJsonValidationErrors('actions.forward');
        $this->postJson('/mail/filters', ['criteria' => ['subject' => 'invoice'], 'actions' => ['forward' => 'books@accounting.example']])->assertCreated();

        $this->receive($this->ada, 'Lunch?');
        $this->receive($this->ada, 'Invoice 7');
        Mail::assertSent(ForwardedMail::class, 1);

        // Already forwarded by this mailbox once (X-Loop): it doesn't go out again.
        $this->receive($this->ada, 'Invoice 8', 'X-Loop: '.Mailboxes::for($this->ada->fresh())->address."\r\n");
        Mail::assertSent(ForwardedMail::class, 1);

        $this->actingAs($this->ada)->postJson('/mail/blocked', ['email' => 'alan@example.org']);
        $this->receive($this->ada, 'Invoice 9');
        Mail::assertSent(ForwardedMail::class, 1);
    }

    public function test_a_mailbox_does_not_forward_to_itself(): void
    {
        $address = Mailboxes::for($this->ada->fresh())->address;
        $this->actingAs($this->ada->fresh())->postJson('/mail/forwarding', ['address' => $address])->assertJsonValidationErrors('address');
    }
}
