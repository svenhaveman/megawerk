<?php

namespace App\Support\Mcp;

use App\Models\Organization;
use App\Models\User;
use App\Support\Auth\Security;

/**
 * Who may connect AI assistants (MCP): people in an organization whose admin allowed it (Admin console → Security),
 * while not suspended there.
 */
class Access
{
    /** The one scope an assistant gets: searching and reading what the person can open, nothing else. */
    public const SCOPE = 'documents:read';

    /** Why the organization's people can't use AI assistants, or null when they can. */
    public static function refusal(?Organization $organization): ?string
    {
        if (! $organization) {
            return 'Join an organization first.';
        }
        if (! Security::get($organization, 'ai_assistants')) {
            return "An admin of {$organization->name} hasn't allowed AI assistants. They can switch them on under Admin console → Security.";
        }

        return null;
    }

    public static function allows(?Organization $organization, User $user): bool
    {
        return self::refusal($organization) === null && $organization->hasActiveMember($user);
    }

    /** The canonical address of the MCP server (RFC 8707): what tokens are issued for. */
    public static function resource(): string
    {
        return self::issuer().'/mcp';
    }

    /** The authorization server's identifier (RFC 8414): MegaWerk's own address, whatever host a request used. */
    public static function issuer(): string
    {
        return rtrim((string) config('app.url'), '/');
    }

    /** MegaWerk's own host (and port), the only one the MCP server and its sign-in answer on. */
    public static function host(): string
    {
        $url = parse_url(self::issuer());

        return strtolower(($url['host'] ?? '').(isset($url['port']) ? ':'.$url['port'] : ''));
    }
}
