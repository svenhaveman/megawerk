<?php

namespace App\Support;

use App\Enums\DriveRole;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Models\User;

/**
 * Works out someone's role on a Drive item. Access flows down the folder tree:
 * owning, being shared, or having link access to any folder above an item
 * applies to the item too. Resolved once per request (bound as scoped).
 */
class DriveAccess
{
    /** @var array<string, ?DriveRole> */
    private array $resolved = [];

    /** @param  bool  $links  whether link access counts; without it, only owning and being shared do (what search finds) */
    public function roleFor(User $user, DriveItem $item, bool $links = true): ?DriveRole
    {
        return $this->resolved["{$user->id}:{$item->id}:".(int) $links] ??= $this->resolve($user, $item, $links);
    }

    private function resolve(User $user, DriveItem $item, bool $links): ?DriveRole
    {
        $chain = $item->ancestors()->push($item);

        if ($chain->contains('user_id', $user->id)) {
            return DriveRole::Owner;
        }

        // Shares and links only count while the person is in the item's organization, and not suspended there.
        if (! $this->colleague($user, $item)) {
            return null;
        }

        $shared = DriveItemShare::where('user_id', $user->id)
            ->whereIn('drive_item_id', $chain->pluck('id'))
            ->pluck('role')
            ->all();

        $linked = ! $links ? [] : $chain->whereNotNull('link_role')
            ->filter(fn (DriveItem $link) => $item->organization_id || $this->sameOrganization($user, $link->owner))
            ->map(fn (DriveItem $link) => DriveRole::from($link->link_role))
            ->all();

        return DriveRole::highest(...$shared, ...$linked);
    }

    /** In the item's organization; for an item from before organizations were recorded, not suspended where its owner is. */
    private function colleague(User $user, DriveItem $item): bool
    {
        $memberships = $user->organizations()->whereIn('organizations.id', $item->organization_id ? [$item->organization_id] : $item->owner->organizations()->select('organizations.id'));

        return $item->organization_id
            ? $memberships->whereNull('organization_user.suspended_at')->exists()
            : ! $memberships->whereNotNull('organization_user.suspended_at')->exists();
    }

    private function sameOrganization(User $user, User $owner): bool
    {
        return $user->organizations()->whereNull('organization_user.suspended_at')->whereIn('organizations.id', $owner->organizations()->select('organizations.id'))->exists();
    }
}
