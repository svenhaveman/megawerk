<?php

namespace Tests\Feature\Organization;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class EditionTest extends TestCase
{
    use RefreshDatabase;

    private function register(string $email): TestResponse
    {
        return $this->post('/register', [
            'organization' => 'Acme', 'name' => 'Ann', 'email' => $email,
            'password' => 'password', 'password_confirmation' => 'password',
        ]);
    }

    public function test_the_first_self_hosted_user_creates_the_organization_and_owns_it(): void
    {
        config(['megawerk.edition' => 'self-hosted']);

        $this->register('ann@example.com');

        $user = User::firstWhere('email', 'ann@example.com');
        $this->assertSame('Acme', $user->currentOrganization->name);
        $this->assertSame(OrganizationRole::Owner, $user->currentOrganization->roleOf($user));
    }

    public function test_self_hosted_registration_closes_once_an_organization_exists(): void
    {
        config(['megawerk.edition' => 'self-hosted']);
        Organization::factory()->create();

        $this->get('/register')->assertRedirect('/login');
        $this->register('bob@example.com')->assertForbidden();
        $this->assertGuest();
    }

    public function test_cloud_signups_each_create_their_own_organization(): void
    {
        config(['megawerk.edition' => 'cloud']);

        $this->register('ann@example.com');
        auth()->logout();
        $this->register('bob@example.com');

        $this->assertSame(2, Organization::count());
        $this->assertNotEquals(
            User::firstWhere('email', 'ann@example.com')->current_organization_id,
            User::firstWhere('email', 'bob@example.com')->current_organization_id,
        );
    }
}
