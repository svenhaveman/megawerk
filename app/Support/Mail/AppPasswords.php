<?php

namespace App\Support\Mail;

use App\Models\AppPassword;
use App\Models\Mailbox;
use App\Models\User;
use App\Support\Auth\Security;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Mail apps sign in with a mailbox address (or one of its aliases) and an
 * app password: 16 letters, shown once. Wrong guesses are
 * limited per address and per client.
 */
class AppPasswords
{
    private const ATTEMPTS = 10;

    private const DECAY_SECONDS = 600;

    /** @return array{0: AppPassword, 1: string} the record and the password, which is never shown again */
    public static function issue(User $user, string $name): array
    {
        $letters = '';
        for ($i = 0; $i < 16; $i++) {
            $letters .= chr(random_int(ord('a'), ord('z')));
        }
        $password = AppPassword::create(['user_id' => $user->id, 'name' => mb_substr($name, 0, 100), 'password' => $letters]);

        return [$password, implode(' ', str_split($letters, 4))];
    }

    /** The mailbox this address and app password open, or null; too many wrong guesses and every attempt fails for a while. */
    public static function authenticate(string $address, string $password, string $client): ?Mailbox
    {
        $address = strtolower(trim($address));
        $key = 'mail-app-login:'.sha1($client.'|'.$address);
        if (RateLimiter::tooManyAttempts($key, self::ATTEMPTS)) {
            return null;
        }
        $mailbox = Mailboxes::byAddress([$address])->first();
        // Spaces as shown ("abcd efgh …") are fine to type in.
        $typed = str_replace(' ', '', $password);
        // Only someone still in the mailbox's organization, and not suspended there, signs in from mail apps;
        // and not when the organization turned mail apps off.
        $allowed = $mailbox && $mailbox->owner && $mailbox->organization?->hasActiveMember($mailbox->owner) && Security::get($mailbox->organization, 'app_passwords');
        $match = $allowed
            ? AppPassword::where('user_id', $mailbox->user_id)->get()->first(fn (AppPassword $candidate) => Hash::check($typed, $candidate->password))
            : null;
        if (! $match) {
            RateLimiter::hit($key, self::DECAY_SECONDS);

            return null;
        }
        RateLimiter::clear($key);
        $match->forceFill(['last_used_at' => now()])->saveQuietly();

        return $mailbox;
    }
}
