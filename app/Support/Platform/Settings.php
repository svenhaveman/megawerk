<?php

namespace App\Support\Platform;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/** The platform's own switches, kept in the database and cached, changed from the platform console. */
class Settings
{
    private const CACHE_KEY = 'platform_settings';

    public static function get(string $key, mixed $default = null): mixed
    {
        $settings = Cache::rememberForever(self::CACHE_KEY, fn () => DB::table('platform_settings')->pluck('value', 'key')
            ->map(fn (string $value) => json_decode($value, true))->all());

        return array_key_exists($key, $settings) ? $settings[$key] : $default;
    }

    public static function put(string $key, mixed $value): void
    {
        DB::table('platform_settings')->updateOrInsert(['key' => $key], ['value' => json_encode($value), 'updated_at' => now(), 'created_at' => now()]);
        Cache::forget(self::CACHE_KEY);
    }
}
