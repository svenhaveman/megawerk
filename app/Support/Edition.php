<?php

namespace App\Support;

use App\Models\Organization;
use App\Support\Platform\Settings;

class Edition
{
    /** Several organizations on one install, each made by a sign-up: "cloud", and the demo. */
    public static function isCloud(): bool
    {
        return in_array(config('megawerk.edition'), ['cloud', 'demo'], true);
    }

    /** A public try-out with limits, wiped after a while (App\Support\Demo). */
    public static function isDemo(): bool
    {
        return config('megawerk.edition') === 'demo';
    }

    /**
     * Whether someone may sign up without an invitation: with several organizations, unless the operators paused
     * sign-ups in the platform console or the demo is full; self-hosted, only to set up the one organization.
     */
    public static function registrationOpen(): bool
    {
        return self::isCloud() ? Settings::get('registration_open', true) && ! Demo::full() : ! Organization::exists();
    }
}
