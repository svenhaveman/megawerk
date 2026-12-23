<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class PasswordResetTest extends TestCase
{
    use RefreshDatabase;

    public function test_reset_password_link_screen_can_be_rendered()
    {
        $response = $this->get('/forgot-password');

        $response->assertStatus(200);
    }

    public function test_reset_password_link_can_be_requested()
    {
        Notification::fake();

        $user = User::factory()->create();

        $this->post('/forgot-password', ['email' => $user->email]);

        Notification::assertSentTo($user, ResetPassword::class);
    }

    public function test_the_reset_link_points_at_megawerk_whichever_host_the_request_names()
    {
        Notification::fake();
        config(['app.url' => 'https://megawerk.test']);
        [$forged, $foreign] = User::factory()->count(2)->create();

        // A forged proxy header, and an organization's own web address pointed elsewhere later.
        $this->withHeaders(['X-Forwarded-Host' => 'evil.example'])->post('/forgot-password', ['email' => $forged->email]);
        $this->post('https://ws.attacker.example/forgot-password', ['email' => $foreign->email]);

        foreach ([$forged, $foreign] as $user) {
            Notification::assertSentTo($user, ResetPassword::class, function (ResetPassword $notification) use ($user) {
                $this->assertStringStartsWith('https://megawerk.test/reset-password/', $notification->toMail($user)->actionUrl);

                return true;
            });
        }
    }

    public function test_reset_password_screen_can_be_rendered()
    {
        Notification::fake();

        $user = User::factory()->create();

        $this->post('/forgot-password', ['email' => $user->email]);

        Notification::assertSentTo($user, ResetPassword::class, function ($notification) {
            $response = $this->get('/reset-password/'.$notification->token);

            $response->assertStatus(200);

            return true;
        });
    }

    public function test_password_can_be_reset_with_valid_token()
    {
        Notification::fake();

        $user = User::factory()->create();

        $this->post('/forgot-password', ['email' => $user->email]);

        Notification::assertSentTo($user, ResetPassword::class, function ($notification) use ($user) {
            $response = $this->post('/reset-password', [
                'token' => $notification->token,
                'email' => $user->email,
                'password' => 'password',
                'password_confirmation' => 'password',
            ]);

            $response
                ->assertSessionHasNoErrors()
                ->assertRedirect(route('login'));

            return true;
        });
    }

    public function test_a_reset_signs_everyone_else_out_and_proves_the_address()
    {
        Notification::fake();
        $user = User::factory()->unverified()->create();
        // Someone who signed up with the address before its owner did, still signed in.
        DB::table('sessions')->insert(['id' => 'squatter', 'user_id' => $user->id, 'payload' => '', 'last_activity' => time()]);

        $this->post('/forgot-password', ['email' => $user->email]);
        Notification::assertSentTo($user, ResetPassword::class, function ($notification) use ($user) {
            $this->post('/reset-password', ['token' => $notification->token, 'email' => $user->email, 'password' => 'password', 'password_confirmation' => 'password'])
                ->assertSessionHasNoErrors();

            return true;
        });

        $this->assertDatabaseMissing('sessions', ['user_id' => $user->id]);
        $this->assertNotNull($user->fresh()->email_verified_at);
    }
}
