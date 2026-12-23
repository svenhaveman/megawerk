<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Mail\NewSignInMail;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use App\Support\Auth\Totp;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** 2-step verification, and the organization's security settings doing what they say. */
class SecurityTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private User $alan;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        config(['megawerk.mail.domain' => 'acme.test']);
        $this->ada = User::factory()->create(['email' => 'ada@example.com']);
        $this->alan = User::factory()->create(['email' => 'alan@example.com']);
        $this->acme = Organization::factory()->create();
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->alan, OrganizationRole::Member);
    }

    private function security(array $settings): void
    {
        $this->actingAs($this->ada->fresh())->put('/admin/security', [
            'require_two_factor' => false, 'session_hours' => 0, 'public_links' => true,
            'external_forwarding' => true, 'app_passwords' => true, 'password_min_length' => 8, 'breached_passwords' => true, 'admin_networks' => [], ...$settings,
        ])->assertRedirect();
    }

    public function test_totp_codes_match_rfc_6238(): void
    {
        // RFC 6238's SHA-1 test key "12345678901234567890" in base32; 59 s gives 94287082 (6 digits: 287082).
        $this->assertSame('287082', Totp::code('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59));
        $this->assertTrue(Totp::verify('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '287 082', 59 + 30));
        $this->assertFalse(Totp::verify('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '287082', 59 + 90));
    }

    public function test_setting_up_2_step_verification_and_signing_in_with_it(): void
    {
        $secret = $this->actingAs($this->alan->fresh())->postJson('/settings/two-factor')->assertOk()->json('secret');
        $this->postJson('/settings/two-factor/confirm', ['code' => '000000'])->assertJsonValidationErrors('code');
        $codes = $this->postJson('/settings/two-factor/confirm', ['code' => Totp::code($secret)])->assertOk()->json('recovery_codes');
        $this->assertCount(8, $codes);
        $this->post('/logout');

        // The password alone isn't enough now.
        $this->post('/login', ['email' => 'alan@example.com', 'password' => 'password'])->assertRedirect('/two-factor-challenge');
        $this->assertGuest();
        $this->post('/two-factor-challenge', ['code' => '000000'])->assertSessionHasErrors('code');
        $this->post('/two-factor-challenge', ['code' => Totp::code($secret)])->assertRedirect();
        $this->assertAuthenticatedAs($this->alan);
        $this->post('/logout');

        // A recovery code works once.
        $this->post('/login', ['email' => 'alan@example.com', 'password' => 'password']);
        $this->post('/two-factor-challenge', ['recovery_code' => strtoupper($codes[0])])->assertRedirect();
        $this->assertAuthenticated();
        $this->post('/logout');
        $this->post('/login', ['email' => 'alan@example.com', 'password' => 'password']);
        $this->post('/two-factor-challenge', ['recovery_code' => $codes[0]])->assertSessionHasErrors('recovery_code');
        $this->assertGuest();
    }

    public function test_the_organization_can_require_2_step_verification(): void
    {
        $this->security(['require_two_factor' => true]);

        $this->actingAs($this->alan->fresh())->get('/drive')->assertRedirect('/settings/password');
        $this->get('/settings/password')->assertOk();
        // Someone who has it can't turn it off.
        $this->alan->forceFill(['two_factor_secret' => Totp::secret(), 'two_factor_confirmed_at' => now()])->save();
        $this->actingAs($this->alan->fresh())->get('/drive')->assertOk();
        $this->delete('/settings/two-factor', ['password' => 'password'])->assertSessionHasErrors('password');
        // Members can't change security settings.
        $this->put('/admin/security', [])->assertForbidden();
    }

    public function test_links_for_anyone_forwarding_outside_and_mail_apps_can_be_turned_off(): void
    {
        $file = DriveItem::factory()->for($this->alan, 'owner')->create();
        [, $password] = AppPasswords::issue($this->alan, 'Phone');
        $address = Mailboxes::for($this->alan->fresh())->address;
        $this->security(['public_links' => false, 'external_forwarding' => false, 'app_passwords' => false]);

        $this->actingAs($this->alan->fresh())->patchJson("/drive/items/{$file->id}/sharing/link", ['public' => true])->assertJsonValidationErrors('public');
        $this->postJson('/mail/forwarding', ['address' => 'me@elsewhere.example'])->assertJsonValidationErrors('address');
        $this->assertNull(AppPasswords::authenticate($address, $password, 'test'));
        $this->post('/settings/mail-apps', ['name' => 'Laptop'])->assertForbidden();
    }

    public function test_sessions_end_after_the_hours_set_and_passwords_get_longer(): void
    {
        $this->security(['session_hours' => 2, 'password_min_length' => 14]);

        $this->actingAs($this->alan->fresh())->get('/drive')->assertOk();
        $this->travel(3)->hours();
        $this->get('/drive')->assertRedirect('/login');
        $this->assertGuest();

        $this->actingAs($this->alan->fresh())->put('/settings/password', ['current_password' => 'password', 'password' => 'short-pass1', 'password_confirmation' => 'short-pass1'])
            ->assertSessionHasErrors('password');
    }

    public function test_known_breached_passwords_are_refused_unless_the_organization_allows_them(): void
    {
        config(['megawerk.breached_passwords' => true]);
        $hash = strtoupper(sha1('correct horse battery'));
        Http::fake(['api.pwnedpasswords.com/range/*' => Http::response("0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n".substr($hash, 5).":3861\r\n")]);
        $change = fn (string $password, string $current = 'password') => $this->actingAs($this->alan->fresh())->put('/settings/password', ['current_password' => $current, 'password' => $password, 'password_confirmation' => $password]);

        $change('correct horse battery')->assertSessionHasErrors('password');
        // Only the first five characters of the hash are sent, padded.
        Http::assertSent(fn ($request) => $request->url() === 'https://api.pwnedpasswords.com/range/'.substr($hash, 0, 5) && $request->hasHeader('Add-Padding', 'true'));
        $change('a long and unbreached one')->assertSessionHasNoErrors();

        $this->security(['breached_passwords' => false]);
        $change('correct horse battery', 'a long and unbreached one')->assertSessionHasNoErrors();
    }

    public function test_the_admin_console_only_from_the_networks_listed(): void
    {
        $from = fn (string $ip) => $this->withServerVariables(['REMOTE_ADDR' => $ip]);
        $save = fn (array $networks) => $this->actingAs($this->ada->fresh())->put('/admin/security', [
            'require_two_factor' => false, 'session_hours' => 0, 'public_links' => true, 'external_forwarding' => true,
            'app_passwords' => true, 'password_min_length' => 8, 'breached_passwords' => true, 'admin_networks' => $networks,
        ]);

        $from('10.1.2.3');
        $save(['not-an-address'])->assertSessionHasErrors('admin_networks');
        $save(['10.0.0.0/33'])->assertSessionHasErrors('admin_networks');
        $save(['192.0.2.0/24'])->assertSessionHasErrors(['admin_networks' => 'Your own address (10.1.2.3) isn\'t in the list, so you\'d lock yourself out.']);
        $save([' 10.0.0.0/8 ', '', '2001:db8::/32'])->assertSessionHasNoErrors();
        $this->assertSame(['10.0.0.0/8', '2001:db8::/32'], $this->acme->fresh()->security['admin_networks']);

        $this->get('/admin/users')->assertOk();
        $from('2001:db8::1')->get('/admin/users')->assertOk();
        $from('203.0.113.5')->get('/admin/users')->assertForbidden();
        $this->put("/admin/users/{$this->alan->id}/suspension", ['suspended' => true])->assertForbidden();
        $this->assertNull($this->alan->fresh()->suspended_at);
        // Everything else works from anywhere.
        $this->get('/drive')->assertOk();
        $this->actingAs($this->alan->fresh())->get('/admin/organization')->assertForbidden();
    }

    public function test_devices_are_listed_signed_out_and_new_ones_mailed(): void
    {
        $agent = ['HTTP_USER_AGENT' => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605 Version/17 Safari/605'];
        $this->post('/login', ['email' => 'alan@example.com', 'password' => 'password'], $agent);
        Mail::assertNothingSent();
        $this->post('/logout');
        $this->post('/login', ['email' => 'alan@example.com', 'password' => 'password'], ['HTTP_USER_AGENT' => 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537']);
        Mail::assertSent(NewSignInMail::class, fn ($mail) => $mail->hasTo('alan@example.com') && $mail->device === 'Chrome on Windows');

        DB::table('sessions')->insert(['id' => 'other-session', 'user_id' => $this->alan->id, 'ip_address' => '10.0.0.1', 'user_agent' => 'Firefox/1', 'payload' => '', 'last_activity' => time()]);
        $this->actingAs($this->alan->fresh())->post('/settings/devices/sign-out', ['password' => 'wrong'])->assertSessionHasErrors('password');
        $this->post('/settings/devices/sign-out', ['password' => 'password'])->assertRedirect();
        $this->assertFalse(DB::table('sessions')->where('id', 'other-session')->exists());

        // An admin can sign someone out everywhere.
        DB::table('sessions')->insert(['id' => 'alan-again', 'user_id' => $this->alan->id, 'ip_address' => null, 'user_agent' => null, 'payload' => '', 'last_activity' => time()]);
        $this->actingAs($this->ada->fresh())->post("/admin/users/{$this->alan->id}/sign-out")->assertRedirect();
        $this->assertSame(0, DB::table('sessions')->where('user_id', $this->alan->id)->count());
    }
}
