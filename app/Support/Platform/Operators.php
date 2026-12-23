<?php

namespace App\Support\Platform;

use App\Models\User;
use App\Support\Edition;

/**
 * The people who run an install with several organizations (MEGAWERK_PLATFORM_ADMINS), as opposed to organizations' own admins.
 * Only they open the platform console, and only on the cloud edition.
 */
class Operators
{
    /** Listed by the address they sign in with. */
    public static function listed(?User $user): bool
    {
        return Edition::isCloud() && $user !== null && in_array(strtolower($user->email), config('megawerk.platform_admins'), true);
    }

    /** Listed, and their address is confirmed as theirs (so nobody else can sign up with it to get in). */
    public static function includes(?User $user): bool
    {
        return self::listed($user) && $user->email_verified_at !== null;
    }
}
