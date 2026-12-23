<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Models\DriveItem;
use App\Models\Group;
use App\Models\Organization;
use App\Models\User;
use App\Support\Auth\Totp;
use App\Support\Calendar\Calendars;
use App\Support\Mail\Authentication;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** What the security audit found, kept fixed: each test is a way in that must stay closed. */
class HardeningTest extends TestCase
{
    use RefreshDatabase;

    private Organization $acme;

    private User $ada;

    private User $grace;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        Storage::fake(config('drive.disk'));
        config(['megawerk.mail.domain' => 'acme.test', 'megawerk.mail.inbound_secret' => 'inbound-test-secret']);
        $this->acme = Organization::factory()->create(['name' => 'Acme']);
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->grace, OrganizationRole::Member);
    }

    private function security(array $settings): void
    {
        $this->actingAs($this->ada->fresh())->put('/admin/security', [
            'require_two_factor' => false, 'session_hours' => 0, 'public_links' => true, 'external_forwarding' => true,
            'app_passwords' => true, 'password_min_length' => 8, 'breached_passwords' => true, 'admin_networks' => [], ...$settings,
        ])->assertSessionHasNoErrors();
    }

    public function test_required_2_step_verification_holds_for_json_requests_too(): void
    {
        $this->acme->update(['security' => ['require_two_factor' => true]]);

        $this->actingAs($this->grace->fresh())->getJson('/drive')->assertForbidden();
        $this->postJson('/settings/two-factor')->assertOk();
    }

    public function test_a_client_cannot_pass_for_another_address(): void
    {
        $seen = function (?string $proxies) {
            config(['trustedproxy.proxies' => $proxies ?? []]);
            $this->get('/login', ['X-Forwarded-For' => '198.51.100.7', 'REMOTE_ADDR' => '127.0.0.1']);

            return request()->ip();
        };

        $this->assertSame('127.0.0.1', $seen(null));
        $this->assertSame('198.51.100.7', $seen('127.0.0.0/8'));
        $this->assertSame('127.0.0.1', $seen('10.0.0.0/8'));
    }

    public function test_switching_off_links_for_anyone_ends_the_ones_there_are(): void
    {
        $file = DriveItem::factory()->for($this->ada, 'owner')->create();
        $url = $this->actingAs($this->ada->fresh())->patchJson("/drive/items/{$file->id}/sharing/link", ['public' => true, 'link_role' => 'viewer'])->json('publicUrl');
        $this->get($url)->assertOk();

        // The organization the file belongs to decides, not the one its owner works in now.
        $other = Organization::factory()->create();
        $other->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->update(['security' => ['public_links' => false]]);
        $this->ada->forceFill(['current_organization_id' => $other->id])->save();
        $this->get($url)->assertNotFound();

        $this->ada->forceFill(['current_organization_id' => $this->acme->id])->save();
        $this->security(['public_links' => false]);
        $this->security(['public_links' => true]);
        $this->get($url)->assertNotFound();
    }

    public function test_an_editor_shares_with_the_files_own_organization_only(): void
    {
        $file = DriveItem::factory()->for($this->ada, 'owner')->create();
        $this->actingAs($this->ada->fresh())->postJson("/drive/items/{$file->id}/sharing/people", ['email' => $this->grace->email, 'role' => 'editor'])->assertOk();
        $elsewhere = Organization::factory()->create();
        $elsewhere->addMember($this->grace, OrganizationRole::Owner);
        $stranger = User::factory()->create();
        $elsewhere->addMember($stranger, OrganizationRole::Member);
        Group::create(['organization_id' => $elsewhere->id, 'name' => 'Everyone there']);
        $this->grace->forceFill(['current_organization_id' => $elsewhere->id])->save();

        $this->actingAs($this->grace->fresh())->postJson("/drive/items/{$file->id}/sharing/people", ['email' => $stranger->email, 'role' => 'viewer'])->assertUnprocessable();
        $this->postJson("/drive/items/{$file->id}/sharing/people", ['email' => 'Everyone there', 'role' => 'viewer'])->assertUnprocessable();
        $this->assertNotContains($stranger->email, array_column($this->getJson("/drive/items/{$file->id}/sharing")->json('members'), 'email'));
    }

    public function test_a_new_versions_upload_only_finishes_as_a_version(): void
    {
        $file = DriveItem::factory()->for($this->ada, 'owner')->create();
        $this->actingAs($this->ada->fresh());
        $upload = $this->postJson("/drive/items/{$file->id}/file-versions", ['name' => 'new.txt', 'size' => 3])->assertOk()->json('id');
        Storage::disk(config('drive.disk'))->put(DriveItem::find($upload)->path, 'new');

        $this->postJson("/drive/uploads/{$upload}/complete")->assertNotFound();
        config(['drive.max_upload_size' => 2]);
        $this->postJson("/drive/items/{$file->id}/file-versions/{$upload}/complete")->assertUnprocessable();
    }

    public function test_an_exported_calendar_keeps_private_events_private(): void
    {
        $calendar = Calendars::primary($this->ada->fresh());
        $calendar->update(['org_access' => 'reader']);
        foreach (['private' => 'Doctor', 'default' => 'Stand-up'] as $visibility => $title) {
            $this->actingAs($this->ada->fresh())->postJson('/calendar/events', [
                'calendar_id' => $calendar->id, 'timezone' => 'UTC', 'title' => $title, 'location' => "{$title} street", 'visibility' => $visibility,
                'start' => '2027-02-01T10:00:00Z', 'end' => '2027-02-01T11:00:00Z', 'guests' => [['email' => "{$visibility}@partner.example"]],
            ])->assertCreated();
        }
        $export = fn (User $user) => $this->actingAs($user->fresh())->get("/calendar/calendars/{$calendar->id}/export")->assertOk()->getContent();

        $this->assertStringContainsString('Doctor', $export($this->ada));
        $seen = $export($this->grace);
        $this->assertStringContainsString('Stand-up', $seen);
        $this->assertStringContainsString('SUMMARY:Busy', $seen);
        $this->assertStringNotContainsString('Doctor', $seen);
        $this->assertStringNotContainsString('private@partner.example', $seen);
    }

    public function test_only_a_guest_answers_for_themselves(): void
    {
        config(['megawerk.mail.authserv_id' => 'mx.acme.test']);
        $id = $this->actingAs($this->ada->fresh())->postJson('/calendar/events', [
            'calendar_id' => Calendars::primary($this->ada->fresh())->id, 'timezone' => 'UTC', 'title' => 'Kick-off',
            'start' => '2027-02-01T10:00:00Z', 'end' => '2027-02-01T11:00:00Z', 'guests' => [['email' => 'alan@partner.example']],
        ])->assertCreated()->json('id');
        $uid = CalendarEvent::find($id)->uid;
        $to = Mailboxes::for($this->ada->fresh())->address;
        $answer = function (string $from, string $checks) use ($uid, $to) {
            $raw = "Authentication-Results: mx.acme.test; {$checks}\r\nFrom: {$from}\r\nTo: {$to}\r\nSubject: Accepted\r\nMIME-Version: 1.0\r\nContent-Type: text/calendar; method=REPLY\r\n\r\n"
                ."BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//P//EN\r\nMETHOD:REPLY\r\nBEGIN:VEVENT\r\nUID:{$uid}\r\nDTSTAMP:20270101T120000Z\r\nDTSTART:20270201T100000Z\r\nDTEND:20270201T110000Z\r\nSUMMARY:Kick-off\r\nATTENDEE;PARTSTAT=ACCEPTED:mailto:alan@partner.example\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
            $this->call('POST', '/internal/mail/inbound?to[]='.$to, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], $raw)->assertOk();

            return CalendarAttendee::where('email', 'alan@partner.example')->value('response');
        };

        $this->assertSame('needs_action', $answer('eve@evil.example', 'dmarc=pass header.from=evil.example'));
        $this->assertSame('needs_action', $answer('alan@partner.example', 'spf=pass smtp.mailfrom=evil.example; dkim=none'));
        $this->assertSame('accepted', $answer('alan@partner.example', 'dkim=pass header.d=partner.example'));
    }

    public function test_a_sender_is_only_verified_by_checks_on_their_own_domain(): void
    {
        $this->assertFalse(Authentication::verifiesSender(['spf' => 'pass', 'mailfrom' => 'attacker.example'], 'ceo@partner.example'));
        $this->assertTrue(Authentication::verifiesSender(['spf' => 'pass', 'mailfrom' => 'bounce@mail.partner.example'], 'ceo@partner.example'));
        $this->assertTrue(Authentication::verifiesSender(['spf' => 'fail', 'dmarc' => 'pass'], 'ceo@partner.example'));
        $this->assertFalse(Authentication::verifiesSender(['spf' => 'pass', 'mailfrom' => 'evilpartner.example'], 'ceo@partner.example'));
    }

    public function test_a_2_step_code_works_once(): void
    {
        $secret = Totp::secret();
        $code = Totp::code($secret);

        $this->assertTrue(Totp::accept($secret, $code));
        $this->assertFalse(Totp::accept($secret, substr($code, 0, 3).' '.substr($code, 3)));
    }

    public function test_pages_carry_browser_protections_and_only_what_they_show_of_a_person(): void
    {
        $page = $this->actingAs($this->grace->fresh())->get('/drive')->assertOk()
            ->assertHeader('X-Frame-Options', 'SAMEORIGIN')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString("frame-ancestors 'self'", $page->headers->get('Content-Security-Policy'));
        $this->assertStringContainsString("script-src 'self' 'nonce-", $page->headers->get('Content-Security-Policy'));
        $user = $page->inertiaProps('auth.user');
        $this->assertSame(['id', 'name', 'email', 'email_verified_at', 'created_at', 'updated_at'], array_keys($user));
    }

    public function test_nobody_signs_up_with_someone_elses_mailbox_address(): void
    {
        config(['megawerk.edition' => 'cloud', 'megawerk.mail.cloud_domain' => 'cloud.test']);
        auth()->logout();
        $form = ['organization' => 'Eve Ltd', 'name' => 'Eve', 'password' => 'a-long-password-1', 'password_confirmation' => 'a-long-password-1'];
        $address = Mailboxes::for($this->grace->fresh())->address;

        $this->post('/register', [...$form, 'email' => $address])->assertSessionHasErrors('email');
        $this->post('/register', [...$form, 'email' => 'boss@acme.cloud.test'])->assertSessionHasErrors('email');
        $this->post('/register', [...$form, 'email' => 'eve@elsewhere.example', 'team' => 'xn--cme-5cd'])->assertSessionHasErrors('team');
        $this->assertGuest();
    }
}
