<?php

namespace App\Support\Auth;

use App\Mail\NewSignInMail;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

/** Signed-in browsers (the database sessions), signing them out, and noticing new ones. */
class Devices
{
    /** "Chrome on macOS", from a user agent. */
    public static function label(?string $agent): string
    {
        $agent = (string) $agent;
        $browser = match (true) {
            str_contains($agent, 'Edg/') => 'Edge',
            str_contains($agent, 'OPR/') => 'Opera',
            str_contains($agent, 'Firefox/') => 'Firefox',
            str_contains($agent, 'Chrome/') => 'Chrome',
            str_contains($agent, 'Safari/') => 'Safari',
            default => 'A browser',
        };
        $system = match (true) {
            str_contains($agent, 'iPhone') || str_contains($agent, 'iPad') => 'iOS',
            str_contains($agent, 'Android') => 'Android',
            str_contains($agent, 'Mac OS X') => 'macOS',
            str_contains($agent, 'Windows') => 'Windows',
            str_contains($agent, 'Linux') => 'Linux',
            default => null,
        };

        return $system ? "{$browser} on {$system}" : $browser;
    }

    /** @return list<array{id: string, label: string, ip: ?string, last_active: string, current: bool}> */
    public static function sessions(User $user, ?string $current): array
    {
        return DB::table('sessions')->where('user_id', $user->id)->orderByDesc('last_activity')->get()
            ->map(fn ($session) => [
                'id' => hash('sha256', $session->id),
                'label' => self::label($session->user_agent),
                'ip' => $session->ip_address,
                'last_active' => date(DATE_ATOM, $session->last_activity),
                'current' => $session->id === $current,
            ])->all();
    }

    /** Sign someone out everywhere but here (or everywhere), "remember me" included. */
    public static function signOut(User $user, ?string $keep = null): int
    {
        $user->forceFill(['remember_token' => null])->save();

        return DB::table('sessions')->where('user_id', $user->id)->when($keep, fn ($query) => $query->where('id', '!=', $keep))->delete();
    }

    /** After a sign-in: mail the person when it's from a browser they haven't used before (not on their very first). */
    public static function seen(User $user, ?string $agent, ?string $ip): void
    {
        $label = self::label($agent);
        $fingerprint = hash('sha256', $label);
        $first = ! DB::table('user_devices')->where('user_id', $user->id)->exists();
        $known = DB::table('user_devices')->where('user_id', $user->id)->where('fingerprint', $fingerprint)->exists();
        DB::table('user_devices')->updateOrInsert(['user_id' => $user->id, 'fingerprint' => $fingerprint], ['label' => $label, 'last_seen_at' => now()]);
        if (! $first && ! $known) {
            Mail::to($user)->send(new NewSignInMail($user, $label, $ip));
        }
    }
}
