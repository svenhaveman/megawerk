<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** On MegaWerk Cloud you choose your team's address and your own at sign-up, and can sign in with either address. */
class SignUpAddressesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.edition' => 'cloud', 'megawerk.mail.cloud_domain' => 'megawerk.eu']);
    }

    private function signUp(array $fields = []): TestResponse
    {
        return $this->post('/register', [
            'organization' => 'Acme B.V.',
            'name' => 'Sven Smit',
            'email' => 'sven@gmail.com',
            'password' => 'a long enough password',
            'password_confirmation' => 'a long enough password',
            ...$fields,
        ]);
    }

    public function test_the_chosen_addresses_are_the_ones_you_get_and_you_can_sign_in_with_either(): void
    {
        $this->signUp(['team' => 'acme', 'mailbox' => 'sven'])->assertRedirect(route('dashboard', absolute: false));

        $user = User::where('email', 'sven@gmail.com')->sole();
        $this->assertSame('sven@acme.megawerk.eu', Mailboxes::for($user)->address);

        $this->post('/logout');
        $this->post('/login', ['email' => 'sven@acme.megawerk.eu', 'password' => 'a long enough password']);
        $this->assertAuthenticatedAs($user);
    }

    public function test_a_taken_or_reserved_team_address_is_refused_with_a_free_one_to_use(): void
    {
        $taken = Organization::factory()->create(['name' => 'Acme']);
        Mailboxes::defaultDomain($taken, 'acme');

        $this->getJson('/register/address?team=acme')->assertJson(['valid' => true, 'available' => false, 'suggestion' => 'acme-2']);
        $this->getJson('/register/address?team=www')->assertJson(['available' => false, 'suggestion' => 'www-2']);
        $this->getJson('/register/address?team=-acme')->assertJson(['valid' => false]);
        $this->getJson('/register/address?team=acme-nl')->assertJson(['available' => true]);

        $this->signUp(['team' => 'acme'])->assertSessionHasErrors(['team' => 'acme.megawerk.eu is taken. Try acme-2.']);
        $this->signUp(['team' => 'acme-2', 'mailbox' => 'postmaster'])->assertSessionHasErrors('mailbox');
        $this->assertGuest();
    }

    public function test_left_out_the_addresses_come_from_the_team_name_and_sign_in_address(): void
    {
        $this->signUp();

        $this->assertSame('sven@acme-bv.megawerk.eu', Mailboxes::for(User::where('email', 'sven@gmail.com')->sole())->address);
    }

    public function test_the_composer_learns_which_recipients_the_demo_wont_reach(): void
    {
        $acme = Organization::factory()->create(['name' => 'Acme']);
        $ada = User::factory()->create(['email' => 'ada@gmail.com']);
        $grace = User::factory()->create(['email' => 'grace@gmail.com']);
        $acme->addMember($ada, OrganizationRole::Owner);
        $acme->addMember($grace, OrganizationRole::Member);
        $colleague = Mailboxes::for($grace)->address;

        $check = fn () => $this->actingAs($ada)->postJson('/mail/recipients/outside', ['addresses' => [$colleague, 'alan@example.org']]);
        $check()->assertExactJson(['outside' => []]);

        config(['megawerk.edition' => 'demo']);
        $check()->assertExactJson(['outside' => ['alan@example.org']]);
    }
}
