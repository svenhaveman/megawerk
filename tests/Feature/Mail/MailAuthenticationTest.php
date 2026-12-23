<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Dkim;
use App\Support\Mail\DkimTransport;
use App\Support\Mail\Dns;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\TransportInterface;
use Symfony\Component\Mime\Crypto\DkimSigner;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mime\RawMessage;
use Tests\TestCase;

/** SPF, DKIM and DMARC: checking incoming mail ourselves, and signing what we send. */
class MailAuthenticationTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, array<int, string>> */
    private array $txt = [];

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.edition' => 'cloud', 'megawerk.mail.inbound_secret' => 'inbound-test-secret']);
        Mail::fake();
        $records = &$this->txt;
        $this->app->instance(Dns::class, new class($records) extends Dns
        {
            public function __construct(private array &$records) {}

            public function getTXTRecords(string $domain): array
            {
                return $this->records[strtolower($domain)] ?? [];
            }

            public function getIPAddressesFromDomainName(string $domain): array
            {
                return [];
            }

            public function getMXRecords(string $domain): array
            {
                return [];
            }
        });
        $acme = Organization::factory()->create(['name' => 'Acme']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $acme->addMember($this->grace, OrganizationRole::Owner);
    }

    /** @return array{private: string, public: string} */
    private function keys(): array
    {
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $private);
        $public = preg_replace('/-----[^-]+-----|\s+/', '', openssl_pkey_get_details($key)['key']);

        return ['private' => $private, 'public' => $public];
    }

    /** Send through the signing transport and return the message as it would leave. */
    private function sign(Email $email): string
    {
        $sent = new class implements TransportInterface
        {
            public string $raw = '';

            public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
            {
                $this->raw = $message->toString();

                return null;
            }

            public function __toString(): string
            {
                return 'capture';
            }
        };
        (new DkimTransport($sent))->send($email);

        return $sent->raw;
    }

    public function test_outgoing_mail_is_signed_and_the_signature_verifies(): void
    {
        $keys = $this->keys();
        config(['megawerk.mail.dkim' => ['domain' => 'megawerk.eu', 'selector' => 'mw1', 'private_key' => base64_encode($keys['private'])]]);
        $this->txt['mw1._domainkey.megawerk.eu'] = ["v=DKIM1; k=rsa; p={$keys['public']}"];
        $email = fn (string $from) => (new Email)->from($from)->to('alan@example.org')->bcc('boss@example.org')->subject('Hello')->html('<p>Hi   there</p>')->text("Hi there\n\n");

        $raw = $this->sign($email('grace@acme.megawerk.eu'));
        $this->assertStringContainsString('d=megawerk.eu', $raw);
        $this->assertStringNotContainsString('boss@example.org', $raw, 'Bcc stays in the envelope');
        $dkim = new Dkim(app(Dns::class));
        $this->assertSame(['result' => 'pass', 'domains' => ['megawerk.eu']], $dkim->verify($raw));
        $this->assertSame('fail', $dkim->verify(str_replace('Hi there', 'Pay me', $raw))['result']);
        $this->assertSame('fail', $dkim->verify(preg_replace('/^Subject: Hello/m', 'Subject: Urgent', $raw))['result']);

        $this->assertStringNotContainsString('DKIM-Signature', $this->sign($email('someone@elsewhere.example')), 'only our own domains are signed');
    }

    public function test_an_organizations_own_domain_is_signed_with_its_own_key(): void
    {
        $keys = $this->keys();
        Organization::first()->mailDomains()->create(['domain' => 'acme.example', 'verified_at' => now(), 'dkim_selector' => 'acme1', 'dkim_private_key' => $keys['private'], 'dkim_public_key' => $keys['public']]);
        $this->txt['acme1._domainkey.acme.example'] = ["v=DKIM1; p={$keys['public']}"];

        $raw = $this->sign((new Email)->from('grace@acme.example')->to('alan@example.org')->subject('Hi')->text('Hello'));
        $this->assertSame(['result' => 'pass', 'domains' => ['acme.example']], (new Dkim(app(Dns::class)))->verify($raw));
    }

    private function deliver(string $raw, array $envelope): array
    {
        $address = Mailboxes::for($this->grace->fresh())->address;
        $this->call('POST', '/internal/mail/inbound?'.http_build_query(['to' => [$address], ...$envelope]), [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], str_replace('{to}', $address, $raw))->assertOk();
        $message = Mailboxes::for($this->grace)->messages()->latest('id')->first();

        return [$message->labels[0], $message->auth];
    }

    public function test_spf_dkim_and_dmarc_are_checked_from_the_envelope_the_mail_server_passes_on(): void
    {
        $keys = $this->keys();
        $this->txt['shop.example'] = ['v=spf1 ip4:203.0.113.5 -all'];
        $this->txt['_dmarc.shop.example'] = ['v=DMARC1; p=reject; rua=mailto:dmarc@shop.example'];
        $this->txt['_dmarc.newsletter.example'] = ['v=DMARC1; p=none'];
        $this->txt['s1._domainkey.mail.shop.example'] = ["v=DKIM1; p={$keys['public']}"];
        $signed = (new DkimSigner($keys['private'], 'mail.shop.example', 's1'))
            ->sign((new Email)->from('news@shop.example')->to(Mailboxes::for($this->grace->fresh())->address)->subject('Sale')->text('50% off'))->toString();

        // SPF passes for the connecting server, and DKIM for a subdomain: both align.
        [$label, $auth] = $this->deliver($signed, ['ip' => '203.0.113.5', 'helo' => 'mx.shop.example', 'sender' => 'bounce@shop.example']);
        $this->assertSame('INBOX', $label);
        $this->assertSame(['spf' => 'pass', 'mailfrom' => 'shop.example', 'dkim' => 'pass', 'dkim_domain' => 'mail.shop.example', 'dmarc' => 'pass', 'dmarc_policy' => 'reject'], array_diff_key($auth, ['external' => 1]));

        // From someone else's server, unsigned: SPF fails, and the domain says to reject that.
        [$label, $auth] = $this->deliver("From: news@shop.example\r\nTo: {to}\r\nSubject: Fake\r\n\r\nClick", ['ip' => '198.51.100.9', 'helo' => 'evil.example', 'sender' => 'news@shop.example']);
        $this->assertSame(['SPAM', 'fail', 'fail', 'dmarc'], [$label, $auth['spf'], $auth['dmarc'], $auth['spam_reason']]);

        // A domain with p=none only watches: the failure shows, the mail stays.
        [$label, $auth] = $this->deliver("From: hi@newsletter.example\r\nTo: {to}\r\nSubject: Weekly\r\n\r\nNews", ['ip' => '198.51.100.9', 'helo' => 'x.example', 'sender' => 'hi@newsletter.example']);
        $this->assertSame(['INBOX', 'fail', 'none'], [$label, $auth['dmarc'], $auth['dmarc_policy']]);

        // Pretending to be from our own domain gets nowhere.
        [$label, $auth] = $this->deliver("From: ceo@acme.megawerk.eu\r\nTo: {to}\r\nSubject: Wire the money\r\n\r\nNow", ['ip' => '198.51.100.9', 'helo' => 'x.example', 'sender' => 'ceo@acme.megawerk.eu']);
        $this->assertSame(['SPAM', 'spoofed'], [$label, $auth['spam_reason']]);
    }

    public function test_the_mail_server_can_ask_whether_an_address_exists_before_accepting_mail(): void
    {
        $address = Mailboxes::for($this->grace->fresh())->address;
        $this->getJson('/internal/mail/recipient?address='.urlencode($address))->assertForbidden();
        $ask = fn (string $address) => $this->getJson('/internal/mail/recipient?address='.urlencode($address), ['Authorization' => 'Bearer inbound-test-secret']);
        $ask('<'.strtoupper($address).'>')->assertOk()->assertJsonPath('exists', true);
        $ask('nobody@acme.megawerk.eu')->assertNotFound();
    }
}
