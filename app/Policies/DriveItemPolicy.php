<?php

namespace App\Policies;

use App\Enums\DriveRole;
use App\Models\DriveItem;
use App\Models\User;
use App\Support\DriveAccess;

class DriveItemPolicy
{
    public function __construct(private DriveAccess $access) {}

    public function view(User $user, DriveItem $item): bool
    {
        return $this->access->roleFor($user, $item) !== null;
    }

    public function comment(User $user, DriveItem $item): bool
    {
        return $this->allows($user, $item, DriveRole::Commenter);
    }

    /** Change contents or rename, and add items to a folder. */
    public function update(User $user, DriveItem $item): bool
    {
        return $this->allows($user, $item, DriveRole::Editor);
    }

    public function share(User $user, DriveItem $item): bool
    {
        return $this->allows($user, $item, DriveRole::Editor);
    }

    /** Move, star, trash, restore and delete: the owner's decisions. */
    public function manage(User $user, DriveItem $item): bool
    {
        return $this->allows($user, $item, DriveRole::Owner);
    }

    public function delete(User $user, DriveItem $item): bool
    {
        return $this->manage($user, $item);
    }

    private function allows(User $user, DriveItem $item, DriveRole $needed): bool
    {
        return $this->access->roleFor($user, $item)?->atLeast($needed) ?? false;
    }
}
