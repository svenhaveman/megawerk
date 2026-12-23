<?php

namespace App\Http\Controllers\Admin;

use App\Enums\OrganizationRole;
use App\Http\Controllers\Controller;
use App\Models\AuditEvent;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Models\Organization;
use App\Models\User;
use App\Support\Audit;
use App\Support\Auth\Devices;
use App\Support\Export\DataExport;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Settings → Users: the organization's people for its admins: role, suspend, delete (handing over their files). */
class UserController extends Controller
{
    public function index(Request $request): Response
    {
        $organization = $this->managed($request);
        $people = $organization->members()->orderBy('name')->get(['users.id', 'name', 'email', 'users.created_at']);
        $lastSignIn = AuditEvent::where('organization_id', $organization->id)->where('action', 'auth.login')
            ->groupBy('user_id')->selectRaw('user_id, max(created_at) as at')->pluck('at', 'user_id');

        return Inertia::render('settings/users', [
            'people' => $people->map(fn (User $person) => [
                ...$person->only('id', 'name', 'email'),
                'role' => $person->pivot->role,
                'suspended' => $person->pivot->suspended_at !== null,
                'last_sign_in' => $lastSignIn[$person->id] ?? null,
                'joined' => $person->pivot->created_at,
            ]),
            'me' => $request->user()->id,
        ]);
    }

    public function role(Request $request, User $person): RedirectResponse
    {
        $organization = $this->managed($request);
        $this->changeable($organization, $request, $person);
        $role = $request->validate(['role' => ['required', Rule::in([OrganizationRole::Admin->value, OrganizationRole::Member->value])]])['role'];
        $organization->members()->updateExistingPivot($person->id, ['role' => $role]);
        Audit::record($organization, 'admin.role_changed', ['name' => $person->name, 'role' => $role]);

        return back()->with('notice', "{$person->name} is now ".($role === 'admin' ? 'an admin' : 'a member').'.');
    }

    public function suspend(Request $request, User $person): RedirectResponse
    {
        $organization = $this->managed($request);
        $this->changeable($organization, $request, $person);
        $suspend = $request->boolean('suspended');
        $organization->members()->updateExistingPivot($person->id, ['suspended_at' => $suspend ? now() : null]);
        Audit::record($organization, $suspend ? 'admin.user_suspended' : 'admin.user_restored', ['name' => $person->name, 'email' => $person->email]);

        return back()->with('notice', $suspend ? "{$person->name} is suspended." : "{$person->name} can sign in again.");
    }

    /**
     * Delete someone from the organization: their files and folders go to another person first. Their account
     * goes too when they belong to no other organization.
     */
    public function destroy(Request $request, User $person): RedirectResponse
    {
        $organization = $this->managed($request);
        $this->changeable($organization, $request, $person);
        $to = User::findOrFail($request->validate(['transfer_to' => ['required', 'integer']])['transfer_to']);
        if ($to->is($person) || ! $organization->members()->whereKey($to->id)->exists()) {
            throw ValidationException::withMessages(['transfer_to' => 'Choose someone else in the organization.']);
        }

        DB::transaction(function () use ($organization, $person, $to) {
            // Only this organization's files, unless it's the only one they're in: the rest belong to their other organizations.
            $elsewhere = $person->organizations()->whereKeyNot($organization->id)->exists();
            $items = DriveItem::where('user_id', $person->id)->when($elsewhere, fn ($items) => $items->where('organization_id', $organization->id));
            $ids = (clone $items)->pluck('id');
            // The new owner doesn't need a share on what's now theirs.
            DriveItemShare::whereIn('drive_item_id', $ids)->where('user_id', $to->id)->delete();
            $items->update(['user_id' => $to->id, 'organization_id' => $organization->id]);
            $organization->removeMember($person);
            Audit::record($organization, 'admin.user_deleted', ['name' => $person->name, 'email' => $person->email, 'files_to' => $to->name, 'files' => $ids->count()]);
            if (! $elsewhere) {
                $person->delete();
            }
        });

        return back()->with('notice', "{$person->name} was deleted; their files now belong to {$to->name}.");
    }

    /** Sign someone out of every device (a lost phone, someone leaving). */
    public function signOut(Request $request, User $person): RedirectResponse
    {
        $organization = $this->managed($request);
        $this->changeable($organization, $request, $person);
        $count = Devices::signOut($person);
        Audit::record($organization, 'admin.signed_out', ['name' => $person->name, 'sessions' => $count]);

        return back()->with('notice', "{$person->name} is signed out everywhere.");
    }

    /** Everything the person has here, as a zip (before deleting them, say). */
    public function export(Request $request, User $person): BinaryFileResponse
    {
        $organization = $this->managed($request);
        $this->changeable($organization, $request, $person);
        Audit::record($organization, 'admin.data_exported', ['name' => $person->name, 'email' => $person->email]);

        // Their files in this organization; what's from before organizations were recorded only if this is their only one.
        $unsorted = ! $person->organizations()->whereKeyNot($organization->id)->exists();

        return response()->download((new DataExport)->build($person, $organization, $unsorted), Str::slug($person->name).'-megawerk-'.now()->format('Ymd').'.zip')->deleteFileAfterSend();
    }

    /** Not the owner, and not yourself. */
    private function changeable(Organization $organization, Request $request, User $person): void
    {
        abort_unless($organization->members()->whereKey($person->id)->exists(), 404);
        abort_if($organization->roleOf($person) === OrganizationRole::Owner, 403, 'The owner can’t be changed here.');
        abort_if($person->is($request->user()), 403, 'Ask another admin to change your own account.');
    }

    private function managed(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user())?->canManageMembers(), 403);

        return $organization;
    }
}
