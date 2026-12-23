<?php

namespace App\Support;

use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Models\Group;
use App\Support\Mail\Mailboxes;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Groups at work: their members' mailboxes for mail sent to the group, and shares that follow the group.
 * Sharing with a group gives each member a share of their own, marked as coming from the group, so access
 * checks stay as they are; joining or leaving the group adds or removes those shares.
 */
class Groups
{
    /** For each group address among these, its members' mailboxes in the group's organization. */
    public static function mailboxes(iterable $addresses): Collection
    {
        $wanted = collect($addresses)->map(fn ($address) => strtolower(trim((string) $address, '<> ')))->filter()->unique();
        if ($wanted->isEmpty()) {
            return collect();
        }

        return Group::whereIn('address', $wanted)->with('members')->get()->mapWithKeys(fn (Group $group) => [
            $group->address => $group->members->map(fn ($member) => Mailboxes::in($group->organization, $member))->unique('id')->values(),
        ]);
    }

    /** Share an item with a group (or change the role): every member gets access. */
    public static function share(DriveItem $item, Group $group, string $role, int $sharedBy): void
    {
        DB::table('drive_item_group_shares')->updateOrInsert(['drive_item_id' => $item->id, 'group_id' => $group->id], ['role' => $role, 'updated_at' => now(), 'created_at' => now()]);
        foreach ($group->members as $member) {
            if ($member->id === $item->user_id) {
                continue;
            }
            // A share someone was given themselves is theirs; only the group's own shares follow the group.
            $share = $item->shares()->firstOrNew(['user_id' => $member->id]);
            if (! $share->exists || $share->group_id === $group->id) {
                $share->fill(['role' => $role, 'shared_by' => $sharedBy, 'group_id' => $group->id])->save();
            }
        }
    }

    public static function unshare(DriveItem $item, Group $group): void
    {
        DB::table('drive_item_group_shares')->where(['drive_item_id' => $item->id, 'group_id' => $group->id])->delete();
        DriveItemShare::where('drive_item_id', $item->id)->where('group_id', $group->id)->delete();
    }

    /** Someone joined: they get what the group was given. */
    public static function joined(Group $group, int $userId): void
    {
        foreach (DB::table('drive_item_group_shares')->where('group_id', $group->id)->get() as $grant) {
            $item = DriveItem::find($grant->drive_item_id);
            if ($item && $item->user_id !== $userId && ! DriveItemShare::where('drive_item_id', $item->id)->where('user_id', $userId)->exists()) {
                $item->shares()->create(['user_id' => $userId, 'role' => $grant->role, 'group_id' => $group->id]);
            }
        }
    }

    /** Someone left: what they had through the group goes. */
    public static function left(Group $group, int $userId): void
    {
        DriveItemShare::where('group_id', $group->id)->where('user_id', $userId)->delete();
    }
}
