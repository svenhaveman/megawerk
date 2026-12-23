<?php

namespace App\Http\Controllers\Drive;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Http\Controllers\Controller;
use App\Mail\ItemSharedMail;
use App\Models\DriveActivity;
use App\Models\DriveItem;
use App\Models\Group;
use App\Models\Organization;
use App\Models\User;
use App\Notifications\Notice;
use App\Support\Audit;
use App\Support\Edition;
use App\Support\Groups;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * People and link access for one item. Sharing stays inside the sharer's
 * organization; sharing with outside people comes later, under admin control.
 */
class ShareController extends Controller
{
    public function show(Request $request, DriveItem $item): JsonResponse
    {
        Gate::authorize('view', $item);

        return response()->json($this->state($request, $item));
    }

    public function store(Request $request, DriveItem $item): JsonResponse
    {
        Gate::authorize('share', $item);

        $data = $request->validate([
            'email' => ['required', 'string', 'max:255'],
            'role' => ['required', Rule::in(DriveRole::SHAREABLE)],
            'notify' => ['boolean'],
        ]);

        // A group of the organization, by its address or name: each member gets access.
        if ($group = $this->group($item, $data['email'])) {
            Groups::share($item, $group->load('members'), $data['role'], $request->user()->id);
            DriveActivity::record($item, 'shared', ['name' => $group->name, 'role' => $data['role']]);
            $group->members->reject(fn (User $member) => $member->id === $item->user_id || $member->id === $request->user()->id)
                ->each(fn (User $member) => $member->notify(new Notice('shared', "{$request->user()->name} shared “{$item->name}” with {$group->name}", $this->url($item), Notice::appFor($item), actor: $request->user()->name)));

            return response()->json($this->state($request, $item));
        }
        if (! filter_var($data['email'], FILTER_VALIDATE_EMAIL)) {
            throw ValidationException::withMessages(['email' => 'Enter an email address, or the name or address of a group.']);
        }

        $person = $this->members($item)->firstWhere('email', strtolower($data['email']));

        if (! $person) {
            throw ValidationException::withMessages(['email' => 'You can only share with people in the organization it belongs to.']);
        }

        if ($person->id === $item->user_id) {
            throw ValidationException::withMessages(['email' => "{$person->name} already owns this."]);
        }

        // Shared with them themselves: it's theirs now, even if a group gave it before.
        $share = $item->shares()->updateOrCreate(['user_id' => $person->id], ['role' => $data['role'], 'shared_by' => $request->user()->id, 'group_id' => null]);
        if ($share->wasRecentlyCreated || $share->wasChanged('role')) {
            DriveActivity::record($item, $share->wasRecentlyCreated ? 'shared' : 'role', ['name' => $person->name, 'role' => $data['role']]);
        }

        if ($share->wasRecentlyCreated && ($data['notify'] ?? true)) {
            Mail::to($person)->send(new ItemSharedMail($item, $request->user(), DriveRole::from($data['role']), $this->url($item)));
        }
        if ($share->wasRecentlyCreated) {
            $person->notify(new Notice('shared', "{$request->user()->name} shared “{$item->name}” with you", $this->url($item), Notice::appFor($item), actor: $request->user()->name));
        }

        return response()->json($this->state($request, $item));
    }

    public function update(Request $request, DriveItem $item, User $person): JsonResponse
    {
        Gate::authorize('share', $item);

        $data = $request->validate(['role' => ['required', Rule::in(DriveRole::SHAREABLE)]]);
        $share = $item->shares()->where('user_id', $person->id)->firstOrFail();
        $share->update($data);
        if ($share->wasChanged('role')) {
            DriveActivity::record($item, 'role', ['name' => $person->name, 'role' => $data['role']]);
        }

        return response()->json($this->state($request, $item));
    }

    public function destroy(Request $request, DriveItem $item, User $person): JsonResponse
    {
        // Anyone may remove their own access; removing others needs share rights.
        if ($person->id !== $request->user()->id) {
            Gate::authorize('share', $item);
        }

        if ($item->shares()->where('user_id', $person->id)->delete()) {
            DriveActivity::record($item, $person->id === $request->user()->id ? 'left' : 'unshared', ['name' => $person->name]);
        }

        return response()->json($this->state($request, $item));
    }

    public function updateGroup(Request $request, DriveItem $item, Group $group): JsonResponse
    {
        Gate::authorize('share', $item);
        abort_unless($group->organization_id === $this->organizationId($item), 404);
        $data = $request->validate(['role' => ['required', Rule::in(DriveRole::SHAREABLE)]]);
        Groups::share($item, $group->load('members'), $data['role'], $request->user()->id);

        return response()->json($this->state($request, $item));
    }

    public function destroyGroup(Request $request, DriveItem $item, Group $group): JsonResponse
    {
        Gate::authorize('share', $item);
        Groups::unshare($item, $group);
        DriveActivity::record($item, 'unshared', ['name' => $group->name]);

        return response()->json($this->state($request, $item));
    }

    /** Whose colleagues it can be shared with: the item's own organization's, whichever one the sharer works in now. */
    private function organizationId(DriveItem $item): ?int
    {
        return $item->organization_id ?? $item->owner->current_organization_id;
    }

    private function group(DriveItem $item, string $value): ?Group
    {
        $value = strtolower(trim($value));

        return Group::where('organization_id', $this->organizationId($item))
            ->where(fn ($match) => $match->where('address', $value)->orWhereRaw('lower(name) = ?', [$value]))->first();
    }

    public function link(Request $request, DriveItem $item): JsonResponse
    {
        Gate::authorize('share', $item);

        $data = $request->validate(['link_role' => ['nullable', Rule::in(DriveRole::SHAREABLE)], 'public' => ['sometimes', 'boolean']]);
        if (($data['public'] ?? false) && ! $item->public_token) {
            if (! $item->allowsPublicLink()) {
                throw ValidationException::withMessages(['public' => Edition::isDemo()
                    ? 'The demo doesn’t share with the whole internet. On your own MegaWerk it does.'
                    : 'Your organization doesn’t allow sharing with anyone who has the link.']);
            }
            $data['public_token'] = Str::random(32);
        } elseif (array_key_exists('public', $data) && ! $data['public']) {
            $data['public_token'] = null;
        }
        $item->update(collect($data)->except('public')->all());
        if ($item->wasChanged('public_token')) {
            // Shared with the whole internet, or no longer: worth an admin's eye.
            Audit::record($this->organizationId($item), $item->public_token ? 'drive.public_link_on' : 'drive.public_link_off', ['name' => $item->name]);
        }

        return response()->json($this->state($request, $item->fresh()));
    }

    private function state(Request $request, DriveItem $item): array
    {
        $user = $request->user();
        $owner = $item->owner;

        return [
            'url' => $this->url($item),
            'canShare' => Gate::allows('share', $item),
            'organization' => Organization::find($this->organizationId($item))?->name,
            'owner' => ['id' => $owner->id, 'name' => $owner->name, 'email' => $owner->email],
            // People given access themselves; groups are listed on their own.
            'groups' => DB::table('drive_item_group_shares')->join('groups', 'groups.id', '=', 'drive_item_group_shares.group_id')
                ->where('drive_item_id', $item->id)->orderBy('groups.name')->get(['groups.id', 'groups.name', 'groups.address', 'drive_item_group_shares.role'])
                ->map(fn ($group) => [...(array) $group, 'count' => DB::table('group_user')->where('group_id', $group->id)->count()]),
            'people' => $item->shares()->whereNull('group_id')->with('user:id,name,email')->get()->map(fn ($share) => [
                'id' => $share->user->id,
                'name' => $share->user->name,
                'email' => $share->user->email,
                'role' => $share->role,
            ])->sortBy('name')->values(),
            'linkRole' => $item->link_role,
            'publicUrl' => $item->public_token ? route('public.show', $item->public_token) : null,
            'canPublish' => $item->allowsPublicLink(),
            // For the "Add people" suggestions.
            'members' => Gate::allows('share', $item)
                ? $this->members($item)->reject(fn (User $member) => $member->id === $user->id)->map->only('name', 'email')->values()
                    ->concat(Group::where('organization_id', $this->organizationId($item))->orderBy('name')->get()->map(fn (Group $group) => ['name' => $group->name.' (group)', 'email' => $group->address ?? $group->name]))
                : [],
        ];
    }

    /** @return Collection<int, User> */
    private function members(DriveItem $item)
    {
        return Organization::find($this->organizationId($item))?->members()->orderBy('name')->get(['users.id', 'name', 'email']) ?? collect();
    }

    private function url(DriveItem $item): string
    {
        return match ($item->type) {
            DriveItemType::Folder => route('drive.folder', $item),
            DriveItemType::File => route('drive.items.download', $item),
            default => route($item->type->showRoute(), $item),
        };
    }
}
