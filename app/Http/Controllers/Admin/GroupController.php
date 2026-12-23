<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Group;
use App\Models\Organization;
use App\Support\Audit;
use App\Support\Groups;
use App\Support\Mail\Mailboxes;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/** Settings → Groups: groups of people with a mail address and a way to share with them all. */
class GroupController extends Controller
{
    public function index(Request $request): Response
    {
        $organization = $this->managed($request);

        return Inertia::render('settings/groups', [
            'groups' => Group::where('organization_id', $organization->id)->orderBy('name')->with('members:users.id')->get()
                ->map(fn (Group $group) => [...$group->only('id', 'name', 'address', 'description'), 'members' => $group->members->pluck('id')]),
            'people' => $organization->members()->orderBy('name')->get(['users.id', 'name', 'email']),
            'domain' => Mailboxes::defaultDomain($organization)->domain,
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $organization = $this->managed($request);
        $group = Group::create(['organization_id' => $organization->id, ...$this->validated($request, $organization)]);
        Audit::record($organization, 'group.created', ['name' => $group->name, 'address' => $group->address]);

        return back()->with('notice', "Group “{$group->name}” made.");
    }

    public function update(Request $request, Group $group): RedirectResponse
    {
        $organization = $this->managed($request);
        abort_unless($group->organization_id === $organization->id, 404);
        $group->update($this->validated($request, $organization, $group));

        return back()->with('notice', 'Group saved.');
    }

    /** Who's in it; joining gives what the group was shared, leaving takes it away. */
    public function members(Request $request, Group $group): RedirectResponse
    {
        $organization = $this->managed($request);
        abort_unless($group->organization_id === $organization->id, 404);
        $ids = collect($request->validate(['members' => ['present', 'array'], 'members.*' => ['integer']])['members']);
        $ids = $organization->members()->whereIn('users.id', $ids)->pluck('users.id');
        $before = $group->members()->pluck('users.id');
        $group->members()->sync($ids);
        $ids->diff($before)->each(fn ($id) => Groups::joined($group, $id));
        $before->diff($ids)->each(fn ($id) => Groups::left($group, $id));
        Audit::record($organization, 'group.members_changed', ['name' => $group->name, 'members' => $ids->count()]);

        return back()->with('notice', 'Members saved.');
    }

    public function destroy(Request $request, Group $group): RedirectResponse
    {
        $organization = $this->managed($request);
        abort_unless($group->organization_id === $organization->id, 404);
        // Shares that came through the group go with it.
        $group->delete();
        Audit::record($organization, 'group.deleted', ['name' => $group->name]);

        return back()->with('notice', 'Group deleted.');
    }

    private function validated(Request $request, Organization $organization, ?Group $group = null): array
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:1000'],
            'address' => ['nullable', 'string', 'max:64', 'regex:/^[a-z0-9][a-z0-9._-]*$/i'],
        ]);
        $address = $data['address'] ? strtolower($data['address']).'@'.Mailboxes::defaultDomain($organization)->domain : null;
        if ($address && $address !== $group?->address && Mailboxes::taken($address)) {
            throw ValidationException::withMessages(['address' => 'That address is taken.']);
        }

        return [...$data, 'address' => $address];
    }

    private function managed(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user())?->canManageMembers(), 403);

        return $organization;
    }
}
