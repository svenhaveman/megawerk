<?php

namespace Database\Seeders;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\User;
// use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        // User::factory(10)->create();

        $user = User::factory()->create([
            'name' => 'Test User',
            'email' => 'test@example.com',
        ]);

        $organization = Organization::factory()->create(['name' => 'Acme']);
        $organization->addMember($user, OrganizationRole::Owner);

        // A colleague to try sharing and real-time editing with (password: "password").
        $organization->addMember(User::factory()->create([
            'name' => 'Ada Lovelace',
            'email' => 'colleague@example.com',
        ]), OrganizationRole::Member);
    }
}
