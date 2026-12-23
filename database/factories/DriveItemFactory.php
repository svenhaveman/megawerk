<?php

namespace Database\Factories;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<DriveItem>
 */
class DriveItemFactory extends Factory
{
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'type' => DriveItemType::File,
            'name' => fake()->word().'.txt',
            'mime_type' => 'text/plain',
            'size' => 1024,
            'disk' => config('drive.disk'),
            'path' => fn (array $attributes) => 'users/'.$attributes['user_id'].'/'.fake()->uuid(),
        ];
    }

    public function folder(): static
    {
        return $this->state([
            'type' => DriveItemType::Folder,
            'name' => fake()->word(),
            'mime_type' => null,
            'size' => 0,
            'disk' => null,
            'path' => null,
        ]);
    }

    public function trashed(): static
    {
        return $this->state(['trashed_at' => now()]);
    }

    public function pending(): static
    {
        return $this->state(['pending' => true]);
    }
}
