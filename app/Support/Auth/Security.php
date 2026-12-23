<?php

namespace App\Support\Auth;

use App\Models\Organization;
use Illuminate\Validation\Rules\Password;

/** An organization's security settings (Admin console → Security), with their defaults. */
class Security
{
    public const DEFAULTS = [
        // Everyone must use 2-step verification.
        'require_two_factor' => false,
        // Sign people out after this many hours without using MegaWerk (0: as long as the browser keeps the session).
        'session_hours' => 0,
        // Files may be shared with anyone who has the link.
        'public_links' => true,
        // Mail may be forwarded automatically to addresses outside the organization.
        'external_forwarding' => true,
        // Mail apps may sign in with app passwords (IMAP, SMTP, CalDAV, CardDAV).
        'app_passwords' => true,
        // Minimum password length for new passwords.
        'password_min_length' => 8,
        // Refuse passwords that appear in known data breaches.
        'breached_passwords' => true,
        // The Admin console only from these addresses and ranges (CIDR); empty: from anywhere.
        'admin_networks' => [],
        // People outside the organization may ask to join its meetings (a host admits them).
        'meet_external' => true,
        // Hosts may record meetings (into the Drive of whoever starts it).
        'meet_recording' => true,
        // People may connect AI assistants (MCP) that search and read their documents; off until an admin allows it.
        'ai_assistants' => false,
    ];

    /** The organization's settings, with the defaults for what it hasn't set. */
    public static function of(?Organization $organization): array
    {
        return [...self::DEFAULTS, ...array_intersect_key((array) ($organization?->security ?? []), self::DEFAULTS)];
    }

    /** The rule for a new password in this organization (or a new one's defaults): its length, and not breached. */
    public static function password(?Organization $organization): Password
    {
        $rule = Password::min(self::get($organization, 'password_min_length'));

        return config('megawerk.breached_passwords') && self::get($organization, 'breached_passwords') ? $rule->uncompromised() : $rule;
    }

    public static function get(?Organization $organization, string $key): mixed
    {
        return self::of($organization)[$key];
    }
}
