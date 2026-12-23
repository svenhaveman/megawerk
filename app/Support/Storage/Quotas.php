<?php

namespace App\Support\Storage;

use App\Models\DriveFileVersion;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use App\Support\Demo;

/**
 * Storage: each person has an allowance (DRIVE_DEFAULT_QUOTA, or the demo's), an admin can
 * give the organization as a whole a limit, and one person less.
 */
class Quotas
{
    /** A person's own limit: the allowance everyone gets (or theirs alone), lowered by their organization's admin if they did. */
    public static function personal(User $user): int
    {
        $quota = Demo::storagePerPerson() ?? (int) ($user->storage_quota ?? config('drive.default_quota'));
        $limit = $user->currentOrganization?->members()->whereKey($user->id)->value('organization_user.storage_limit');

        return $limit !== null ? min($quota, (int) $limit) : $quota;
    }

    /** The organization's pool, or null when there's no limit. */
    public static function pool(Organization $organization): ?int
    {
        return $organization->storage_limit !== null ? (int) $organization->storage_limit : null;
    }

    /** What the organization's people store, earlier versions and the trash included. */
    public static function used(Organization $organization): int
    {
        $people = $organization->members()->select('users.id');
        $items = DriveItem::whereIn('user_id', $people)->where('pending', false);

        return (int) (clone $items)->sum('size') + (int) DriveFileVersion::whereIn('drive_item_id', (clone $items)->select('id'))->sum('size');
    }

    /** For bytes that arrived straight in storage, where only now their real size is known. */
    public static function uploadRefusal(User $user, int $bytes): ?string
    {
        return $bytes > config('drive.max_upload_size') ? 'This file is larger than MegaWerk takes.' : self::refusal($user, $bytes);
    }

    /** Why these bytes can't be stored, or null when they can. */
    public static function refusal(User $user, int $bytes): ?string
    {
        if ($user->storageUsed() + $bytes > self::personal($user)) {
            return 'There is not enough storage left for this file.';
        }
        if (Demo::storageFull($bytes)) {
            return 'The demo’s storage is full right now. Try again later, or install MegaWerk yourself.';
        }
        $organization = $user->currentOrganization;
        $pool = $organization ? self::pool($organization) : null;
        if ($pool !== null && self::used($organization) + $bytes > $pool) {
            return 'Your organization’s storage is full. Ask an admin to free up space or add storage.';
        }

        return null;
    }
}
