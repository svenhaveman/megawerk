<?php

namespace Tests\Feature\Mail;

use App\Enums\OrganizationRole;
use App\Models\AppPassword;
use App\Models\MailMessage;
use App\Models\Organization;
use App\Models\User;
use App\Support\Imap\Imap;
use App\Support\Imap\Session;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Mail apps over IMAP: signing in with an app password, folders from labels, reading and organizing mail. */
class ImapTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $grace;

    private string $password;

    private Session $imap;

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
        [, $this->password] = AppPasswords::issue($this->grace, 'Thunderbird');
        $this->imap = new Session('127.0.0.1');
    }

    private function address(User $user): string
    {
        return Mailboxes::for($user->fresh())->address;
    }

    private function send(string $subject, array $extra = []): void
    {
        $this->actingAs($this->ada)->postJson('/mail/send', [
            'to' => [['email' => $this->address($this->grace)]], 'subject' => $subject, 'html' => '<p>Hello <b>Grace</b></p>', ...$extra,
        ])->assertCreated();
    }

    /** Send a command; returns the whole response, asserting the tagged result. */
    private function say(string $command, string $status = 'OK'): string
    {
        $response = $this->imap->handle($command);
        $tag = strtok($command, ' ');
        $this->assertMatchesRegularExpression("/^{$tag} {$status}\\b/m", $response, "{$command}\n{$response}");

        return $response;
    }

    private function signIn(): void
    {
        $this->say('a LOGIN '.$this->address($this->grace).' "'.$this->password.'"');
    }

    public function test_mail_apps_sign_in_with_an_app_password_only(): void
    {
        $this->assertStringContainsString('IMAP4rev1', $this->imap->greeting());
        $this->say('a SELECT INBOX', 'BAD');
        $this->say('a LOGIN '.$this->address($this->grace).' password', 'NO');
        $this->say('a LOGIN '.$this->address($this->grace).' "'.strtoupper($this->password).'"', 'NO');

        $plain = base64_encode("\0".$this->address($this->grace)."\0".str_replace(' ', '', $this->password));
        $this->assertSame("+ \r\n", $this->imap->handle('b AUTHENTICATE PLAIN'));
        $this->assertStringContainsString('b OK', $this->imap->handle($plain));
        $this->assertNotNull(AppPassword::first()->last_used_at);
    }

    public function test_labels_are_folders_with_special_use_flags(): void
    {
        $this->actingAs($this->grace)->postJson('/mail/labels', ['name' => 'Projects/Q4']);
        $this->signIn();
        $list = $this->say('b LIST "" "*"');
        $this->assertStringContainsString('* LIST (\HasNoChildren) "/" "INBOX"', $list);
        $this->assertStringContainsString('* LIST (\HasNoChildren \Sent) "/" "Sent"', $list);
        $this->assertStringContainsString('* LIST (\HasNoChildren \Junk) "/" "Spam"', $list);
        $this->assertStringContainsString('"Projects/Q4"', $list);
        $this->assertStringNotContainsString('"Projects/Q4"', $this->say('c LIST (SPECIAL-USE) "" "*"'));

        $this->say('d CREATE "Klanten/Zürich"');
        $this->assertStringContainsString('"Klanten/Z&APw-rich"', $this->say('e LIST "" "Klanten/%"'));
        $this->say('f RENAME "Klanten/Z&APw-rich" "Klanten/Bern"');
        $this->say('g DELETE "Klanten/Bern"');
        $this->say('h DELETE Trash', 'NO');
        $this->assertSame([], Mailboxes::for($this->grace)->labels()->where('name', 'like', 'Klanten%')->pluck('name')->all());
    }

    public function test_reading_mail_gives_the_same_bytes_as_the_structure_says(): void
    {
        $this->actingAs($this->ada);
        $draft = $this->postJson('/mail/drafts', ['subject' => 'Report'])->json('id');
        $this->post("/mail/drafts/{$draft}/attachments", ['file' => UploadedFile::fake()->createWithContent('notes.txt', "line one\nline two\n")]);
        $this->send('Report', ['draft' => $draft]);
        $this->send('Lunch?');

        $this->signIn();
        $select = $this->say('b SELECT INBOX');
        $this->assertStringContainsString('* 2 EXISTS', $select);
        $this->assertMatchesRegularExpression('/UIDVALIDITY \d+/', $select);
        $this->assertStringContainsString('[READ-WRITE]', $select);

        $fetch = $this->say('c FETCH 1:* (UID FLAGS RFC822.SIZE ENVELOPE)');
        $this->assertStringContainsString('* 1 FETCH (UID 1 FLAGS () RFC822.SIZE ', $fetch);
        $this->assertStringContainsString('"Report" (("Ada" NIL ', $fetch);

        $structure = $this->say('d UID FETCH 1 BODYSTRUCTURE');
        $this->assertStringContainsString('"MIXED"', $structure);
        $this->assertStringContainsString('("ATTACHMENT" ("NAME" "notes.txt" "FILENAME" "notes.txt"))', $structure);

        // The attachment part, fetched on its own, is exactly what the source has.
        $raw = MailMessage::where('mailbox_id', Mailboxes::for($this->grace)->id)->where('subject', 'Report')->sole();
        $part = $this->say('e UID FETCH 1 (BODY.PEEK[2] BODY.PEEK[HEADER.FIELDS (SUBJECT)])');
        $this->assertStringContainsString(base64_encode("line one\nline two\n"), str_replace("\r\n", '', $part));
        $this->assertStringContainsString("BODY[HEADER.FIELDS (SUBJECT)] {19}\r\nSubject: Report\r\n\r\n", $part);
        $this->assertFalse($raw->fresh()->read, 'PEEK leaves it unread');

        $read = $this->say('f FETCH 2 (BODY[TEXT]<0.20>)');
        $this->assertStringContainsString('BODY[TEXT]<0> {20}', $read);
        $this->assertStringContainsString('FLAGS (\Seen)', $read);
        $this->assertTrue(MailMessage::where('subject', 'Lunch?')->where('mailbox_id', Mailboxes::for($this->grace)->id)->value('read'));
    }

    public function test_flags_search_and_the_inbox_changing_meanwhile(): void
    {
        $this->send('Invoice 41');
        $this->send('Lunch?');
        $this->signIn();
        $this->say('b SELECT INBOX');

        $this->assertStringContainsString('* 1 FETCH (FLAGS (\Flagged \Seen))', $this->say('c STORE 1 +FLAGS (\Seen \Flagged)'));
        $this->assertStringNotContainsString('FETCH', $this->say('d UID STORE 2 +FLAGS.SILENT (\Answered)'));
        $this->assertTrue(Mailboxes::for($this->grace)->messages()->where('subject', 'Invoice 41')->value('starred'));

        $this->assertStringContainsString('* SEARCH 2', $this->say('e SEARCH UNSEEN'));
        $this->assertStringContainsString('* SEARCH 1', $this->say('f UID SEARCH SUBJECT invoice FLAGGED'));
        $this->assertStringContainsString('* SEARCH 1 2', $this->say('g SEARCH OR SUBJECT lunch FROM ada SINCE 1-Jan-2020'));
        $this->assertStringContainsString('* SEARCH 2', $this->say('h SEARCH NOT (SEEN) ANSWERED'));
        $this->assertStringContainsString('* SEARCH 2', $this->say('h2 UID SEARCH (SUBJECT "lunch?")'));

        // Meanwhile, the web app archives one and new mail comes in.
        $first = Mailboxes::for($this->grace)->messages()->where('subject', 'Invoice 41')->sole();
        $first->update(['labels' => ['IMPORTANT']]);
        $this->send('Coffee');
        $noop = $this->say('i NOOP');
        $this->assertStringContainsString('* 1 EXPUNGE', $noop);
        $this->assertStringContainsString('* 2 EXISTS', $noop);
        $this->assertStringContainsString('* SEARCH 3', $this->say('j UID SEARCH SUBJECT coffee'));
    }

    public function test_copy_move_and_expunge_work_like_labels(): void
    {
        $this->actingAs($this->grace)->postJson('/mail/labels', ['name' => 'Work']);
        $this->send('One');
        $this->send('Two');
        $this->send('Three');
        $this->signIn();
        $this->say('b SELECT INBOX');

        $copy = $this->say('c UID COPY 1 Work');
        $this->assertMatchesRegularExpression('/\[COPYUID \d+ 1 1\]/', $copy);
        $move = $this->say('d UID MOVE 2 Trash');
        $this->assertStringContainsString('* 2 EXPUNGE', $move);
        $this->assertStringContainsString('NO [TRYCREATE]', $this->say('e COPY 1 Nowhere', 'NO'));

        // Deleting from the inbox archives; from Trash it's gone for good.
        $this->say('f STORE 1 +FLAGS (\Deleted)');
        $this->assertStringContainsString('* 1 EXPUNGE', $this->say('g EXPUNGE'));
        $mailbox = Mailboxes::for($this->grace);
        $one = $mailbox->messages()->where('subject', 'One')->sole();
        $this->assertNotContains('INBOX', $one->labels);
        $this->assertContains($mailbox->labels()->where('name', 'Work')->value('id'), $one->labels);

        $this->say('h SELECT Trash');
        $this->say('i STORE 1 +FLAGS (\Deleted)');
        $this->say('j CLOSE');
        $this->assertNull($mailbox->messages()->where('subject', 'Two')->first());

        $this->say('k EXAMINE INBOX');
        $this->say('l STORE 1 +FLAGS (\Deleted)', 'NO');
    }

    public function test_apps_save_drafts_and_sent_copies_without_duplicates(): void
    {
        $this->signIn();
        $draft = "From: Grace <{$this->address($this->grace)}>\r\nTo: alan@example.org\r\nSubject: Plan\r\nMessage-ID: <draft-1@app>\r\n\r\nFirst idea";
        $append = $this->say('b APPEND Drafts (\Seen \Draft) {'.strlen($draft)."+}\r\n".$draft);
        $this->assertMatchesRegularExpression('/\[APPENDUID \d+ 1\]/', $append);
        $saved = Mailboxes::for($this->grace)->messages()->sole();
        $this->assertSame(['DRAFT'], $saved->labels);
        $this->assertSame('Plan', $saved->subject);

        // Sent through MegaWerk's SMTP with the app's own Message-ID, then saved to Sent by the app: one message.
        $this->actingAs($this->grace)->postJson('/mail/send', ['to' => [['email' => 'alan@example.org']], 'subject' => 'Hi', 'html' => 'x']);
        $sent = Mailboxes::for($this->grace)->messages()->labelled('SENT')->sole();
        $copy = "From: {$this->address($this->grace)}\r\nTo: alan@example.org\r\nSubject: Hi\r\nMessage-ID: {$sent->message_id}\r\n\r\nx";
        $this->say('c APPEND Sent (\Seen) {'.strlen($copy)."+}\r\n".$copy);
        $this->assertSame(1, Mailboxes::for($this->grace)->messages()->labelled('SENT')->count());

        $this->say('d SELECT Drafts');
        $this->assertStringContainsString('FLAGS (\Seen \Draft)', $this->say('e FETCH 1 FLAGS'));
    }

    public function test_idle_reports_new_mail(): void
    {
        $this->signIn();
        $this->say('b SELECT INBOX');
        $this->assertSame("+ idling\r\n", $this->imap->handle('c IDLE'));
        $this->assertTrue($this->imap->idling());
        $this->assertSame('', $this->imap->poll());
        $this->send('Ping');
        $this->assertSame("* 1 EXISTS\r\n", $this->imap->poll());
        $this->assertSame("c OK IDLE terminated\r\n", $this->imap->handle('DONE'));
    }

    public function test_app_passwords_are_shown_once_and_revoked_by_their_owner_only(): void
    {
        config(['megawerk.mail.mx_host' => 'mx.megawerk.test']);
        $this->actingAs($this->grace)->post('/settings/mail-apps', ['name' => 'iPhone'])->assertSessionHas('appPassword');
        $this->get('/settings/mail-apps')->assertInertia(fn ($page) => $page
            ->where('servers.imap', ['host' => 'mx.megawerk.test', 'port' => 993])
            ->where('servers.smtp', ['host' => 'mx.megawerk.test', 'port' => 465])
            ->where('address', $this->address($this->grace))
            ->has('passwords', 2)
            ->where('created.name', 'iPhone')
            ->where('created.password', fn ($password) => preg_match('/^[a-z]{4}( [a-z]{4}){3}$/', $password) === 1)
            ->missing('passwords.0.password'));
        $this->get('/settings/mail-apps')->assertInertia(fn ($page) => $page->where('created', null)->where('outsideHeld', false));

        $iphone = AppPassword::where('name', 'iPhone')->sole();
        $this->actingAs($this->ada)->delete("/settings/mail-apps/{$iphone->id}")->assertNotFound();
        $this->actingAs($this->grace)->delete("/settings/mail-apps/{$iphone->id}")->assertRedirect();
        $this->assertNull($iphone->fresh());
    }

    public function test_sequence_sets(): void
    {
        $this->assertSame([2, 3, 4, 9], Imap::set('2:4,9:*', [1, 2, 3, 4, 9]));
        $this->assertSame([3, 4], Imap::set('4:3', [1, 2, 3, 4]));
        $this->assertSame('1:3,7,9:10', Imap::compact([1, 2, 3, 7, 9, 10]));
        $this->assertSame("{3}\r\na\nb", Imap::string("a\nb"));
        $this->assertSame('"say \"hi\""', Imap::string('say "hi"'));
    }
}
