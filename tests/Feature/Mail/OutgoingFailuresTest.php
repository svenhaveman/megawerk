<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Models\MailMessage;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\MailDomains;
use App\Support\Mail\Postman;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\Exception\UnexpectedResponseException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\AbstractTransport;
use Tests\TestCase;
use Throwable;

/** Mail the outside mail service won't take: refused for good it bounces, refused for now it's tried again, a few times. */
class OutgoingFailuresTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    /** What the mail service answers next; null takes the message. */
    private ?Throwable $answer = null;

    private int $tries = 0;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.edition' => 'cloud', 'mail.default' => 'service', 'mail.mailers.service' => ['transport' => 'service']]);
        Mail::extend('service', fn () => new class($this) extends AbstractTransport
        {
            public function __construct(private OutgoingFailuresTest $test)
            {
                parent::__construct();
            }

            protected function doSend(SentMessage $message): void
            {
                $this->test->tried();
            }

            public function __toString(): string
            {
                return 'service';
            }
        });

        $acme = Organization::factory()->create(['name' => 'Acme']);
        $this->ada = User::factory()->create(['name' => 'Ada', 'email' => 'ada@gmail.com']);
        $this->grace = User::factory()->create(['name' => 'Grace', 'email' => 'grace@outlook.com']);
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
    }

    /** Called by the fake mail service for every message handed to it. */
    public function tried(): void
    {
        $this->tries++;
        if ($this->answer) {
            throw $this->answer;
        }
    }

    private function refused(): UnexpectedResponseException
    {
        return new UnexpectedResponseException('Expected response code "250" but got code "551", with message "551 5.5.3 Domain name \'acme.megawerk.eu\' must be added, and validated, before using it".', 551);
    }

    /** A message to someone elsewhere and a colleague, held in the undo window. */
    private function hold(): MailMessage
    {
        $id = $this->actingAs($this->ada)->postJson('/mail/send', [
            'to' => [['email' => 'bob@elsewhere.example'], ['email' => Mailboxes::for($this->grace->fresh())->address]],
            'subject' => 'Hello',
            'html' => 'Hi',
            'undo' => true,
        ])->assertCreated()->json('id');

        return MailMessage::findOrFail($id);
    }

    private function bounces(): Collection
    {
        return Mailboxes::for($this->ada)->messages()->labelled('INBOX')->get();
    }

    public function test_a_permanent_refusal_marks_the_message_sent_and_bounces_instead_of_hanging(): void
    {
        $this->answer = $this->refused();
        $held = $this->hold();

        $this->postJson("/mail/outbox/{$held->id}/send")->assertOk()->assertJsonPath('sent', true);

        $held->refresh();
        $this->assertNull($held->scheduled_at);
        $this->assertSame([MailMessage::SENT], $held->labels);
        $this->assertSame(1, Mailboxes::for($this->grace)->messages()->count(), 'colleagues still get it');
        $bounce = $this->bounces()->sole();
        $this->assertSame('Message not delivered', $bounce->subject);
        $this->assertSame($held->thread_id, $bounce->thread_id);
        $this->assertStringContainsString('bob@elsewhere.example', $bounce->text);
        $this->assertStringContainsString('551 5.5.3 Domain name', $bounce->text);

        $this->travel(5)->minutes();
        $this->artisan('mail:tick');
        $this->assertSame(1, $this->tries, 'not tried again');
    }

    public function test_a_permanent_refusal_on_a_direct_send_bounces_too(): void
    {
        $this->answer = $this->refused();

        $this->actingAs($this->ada)->postJson('/mail/send', ['to' => [['email' => 'bob@elsewhere.example']], 'subject' => 'Now', 'html' => 'Hi'])->assertCreated();

        $this->assertSame('Now', Mailboxes::for($this->ada)->messages()->labelled('SENT')->sole()->subject);
        $this->assertSame('Message not delivered', $this->bounces()->sole()->subject);
    }

    public function test_the_bounce_says_when_the_senders_own_domain_isnt_set_up_for_sending_yet(): void
    {
        config(['megawerk.mail.tem' => ['token' => 'scw-secret', 'project_id' => 'project', 'region' => 'fr-par']]);
        $own = $this->ada->fresh()->currentOrganization->mailDomains()->create(['domain' => 'own.example', 'verified_at' => now(), 'verification_token' => 'verified']);
        app(MailDomains::class)->makePrimary($own);
        $this->answer = $this->refused();

        $this->actingAs($this->ada->fresh())->postJson('/mail/send', ['to' => [['email' => 'bob@elsewhere.example']], 'subject' => 'Now', 'html' => 'Hi'])->assertCreated();

        $this->assertStringContainsString("sending mail from {$own->domain} isn’t set up yet", $this->bounces()->sole()->text);
    }

    public function test_a_temporary_failure_is_tried_again_later_and_given_up_on_after_the_last_attempt(): void
    {
        $this->answer = new TransportException('Connection could not be established with host "smtp.tem.scaleway.com:587"');
        $held = $this->hold();

        $this->postJson("/mail/outbox/{$held->id}/send")->assertOk()->assertJson(['sent' => false, 'retrying' => true]);
        $held->refresh();
        $this->assertSame(1, $held->send_attempts);
        $this->assertTrue($held->scheduled_at->isFuture(), 'it waits before the next try');
        $this->assertSame(0, Mailboxes::for($this->grace)->messages()->count(), 'nothing half-sent');
        $this->assertCount(0, $this->bounces());

        for ($attempt = 2; $attempt < Postman::SEND_ATTEMPTS; $attempt++) {
            $this->travelTo($held->refresh()->scheduled_at);
            $this->artisan('mail:tick');
            $this->assertSame($attempt, $held->refresh()->send_attempts);
        }
        $this->assertNotNull($held->scheduled_at);
        $this->assertCount(0, $this->bounces());

        $this->travelTo($held->scheduled_at);
        $this->artisan('mail:tick');
        $held->refresh();
        $this->assertNull($held->scheduled_at);
        $this->assertSame([MailMessage::SENT], $held->labels);
        $this->assertSame(1, Mailboxes::for($this->grace)->messages()->count());
        $this->assertStringContainsString('couldn’t take it, after trying', $this->bounces()->sole()->text);
        $this->assertSame(Postman::SEND_ATTEMPTS, $this->tries);
    }

    public function test_a_temporary_failure_then_success_sends_normally(): void
    {
        $this->answer = new UnexpectedResponseException('Expected response code "250" but got code "451", with message "451 4.3.0 Try again later".', 451);
        $held = $this->hold();
        $this->travel(1)->minutes();
        $this->artisan('mail:tick');
        $this->assertSame(1, $held->refresh()->send_attempts);

        $this->answer = null;
        $this->travelTo($held->scheduled_at);
        $this->artisan('mail:tick');

        $this->assertNull($held->refresh()->scheduled_at);
        $this->assertSame(2, $this->tries);
        $this->assertCount(0, $this->bounces());
    }
}
