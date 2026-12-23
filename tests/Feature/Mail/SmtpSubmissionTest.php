<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\OutboundMail;
use App\Support\Smtp\Session;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Mail apps sending over SMTP submission: signed in with an app password, as yourself only. */
class SmtpSubmissionTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private string $password;

    private Session $smtp;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.edition' => 'cloud']);
        Mail::fake();
        Storage::fake(config('drive.disk'));
        $acme = Organization::factory()->create(['name' => 'Acme']);
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $acme->addMember($this->ada, OrganizationRole::Owner);
        $acme->addMember($this->grace, OrganizationRole::Member);
        [, $this->password] = AppPasswords::issue($this->grace, 'Phone');
        $this->smtp = new Session('mx.megawerk.test', '127.0.0.1');
    }

    private function address(User $user): string
    {
        return Mailboxes::for($user->fresh())->address;
    }

    private function expect(string $line, string $code): string
    {
        $response = $this->smtp->handle($line);
        $this->assertStringStartsWith($code, $response, "{$line}\n{$response}");

        return $response;
    }

    public function test_only_a_signed_in_app_sends_and_only_as_its_own_address(): void
    {
        $this->assertStringStartsWith('220', $this->smtp->greeting());
        $this->assertStringContainsString('AUTH PLAIN LOGIN', $this->expect('EHLO laptop', '250'));
        $this->expect('MAIL FROM:<'.$this->address($this->grace).'>', '530');
        $this->expect('AUTH PLAIN '.base64_encode("\0".$this->address($this->grace)."\0wrong"), '535');

        // AUTH LOGIN, step by step.
        $this->expect('AUTH LOGIN', '334');
        $this->expect(base64_encode($this->address($this->grace)), '334');
        $this->expect(base64_encode($this->password), '235');

        $this->expect('MAIL FROM:<'.$this->address($this->ada).'>', '553');
        $this->expect('RCPT TO:<alan@example.org>', '503');
        $this->expect('MAIL FROM:<'.strtoupper($this->address($this->grace)).'> SIZE=1000', '250');
        $this->expect('MAIL FROM:<'.$this->address($this->grace).'> SIZE=999999999', '552');
    }

    public function test_a_message_goes_out_like_one_written_in_the_webmail(): void
    {
        $grace = $this->address($this->grace);
        $ada = $this->address($this->ada);
        $this->expect('EHLO phone', '250');
        $this->expect('AUTH PLAIN '.base64_encode("\0{$grace}\0".$this->password), '235');
        $this->expect("MAIL FROM:<{$grace}>", '250');
        foreach ([$ada, 'alan@example.org', 'boss@example.org'] as $to) {
            $this->expect("RCPT TO:<{$to}>", '250');
        }
        $this->expect('DATA', '354');
        $message = [
            "From: Grace <{$grace}>", "To: Ada <{$ada}>, alan@example.org", 'Subject: From my phone', 'Message-ID: <phone-1@grace.example>',
            'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=b', '', '--b', 'Content-Type: text/plain', '',
            'Sent from my phone.', '..and a line that starts with a dot.', '--b', 'Content-Type: text/plain; name=list.txt',
            'Content-Disposition: attachment; filename=list.txt', '', 'milk', '--b--',
        ];
        foreach ($message as $line) {
            $this->assertSame('', $this->smtp->handle(str_starts_with($line, '.') ? '.'.$line : $line));
        }
        $this->assertStringContainsString('<phone-1@grace.example>', $this->expect('.', '250'));

        $sent = Mailboxes::for($this->grace)->messages()->with('attachments')->sole();
        $this->assertSame(['SENT'], $sent->labels);
        $this->assertSame('<phone-1@grace.example>', $sent->message_id, 'the app’s Message-ID, so its copy in Sent is recognised');
        $this->assertSame(['boss@example.org'], array_column($sent->bcc, 'email'), 'envelope recipients not in To or Cc are Bcc');
        $this->assertSame(['list.txt'], $sent->attachments->pluck('name')->all());
        $this->assertStringContainsString('.and a line that starts with a dot.', $sent->text);

        $copy = Mailboxes::for($this->ada)->messages()->sole();
        $this->assertSame(['From my phone', []], [$copy->subject, $copy->bcc]);
        Mail::assertSent(OutboundMail::class, fn (OutboundMail $mail) => collect($mail->recipients)->pluck('email')->sort()->values()->all() === ['alan@example.org', 'boss@example.org']);

        $this->expect('QUIT', '221');
        $this->assertTrue($this->smtp->closed);
    }
}
