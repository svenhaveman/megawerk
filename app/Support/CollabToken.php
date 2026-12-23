<?php

namespace App\Support;

use App\Enums\DriveRole;
use App\Models\DriveItem;
use App\Models\User;

/**
 * A short-lived, HMAC-signed claim that lets one person open one document on
 * the collaboration server. The server checks it without calling us back.
 */
class CollabToken
{
    public static function issue(User $user, DriveItem $document, DriveRole $role): string
    {
        $claims = base64_encode(json_encode([
            'doc' => $document->id,
            'uid' => $user->id,
            'name' => $user->name,
            'role' => $role->value,
            'exp' => now()->addSeconds(config('collab.token_ttl'))->getTimestamp(),
        ]));
        $claims = rtrim(strtr($claims, '+/', '-_'), '=');

        return $claims.'.'.self::sign($claims);
    }

    /** With a key made from the shared secret, which itself only the two servers use between them. */
    public static function sign(string $claims): string
    {
        $key = hash_hmac('sha256', 'browser-tokens', config('collab.secret'), true);

        return rtrim(strtr(base64_encode(hash_hmac('sha256', $claims, $key, true)), '+/', '-_'), '=');
    }
}
