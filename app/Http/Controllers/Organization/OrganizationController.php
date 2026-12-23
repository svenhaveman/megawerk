<?php

namespace App\Http\Controllers\Organization;

use App\Enums\OrganizationRole;
use App\Http\Controllers\Controller;
use App\Mail\InvitationMail;
use App\Models\Invitation;
use App\Models\Organization;
use App\Models\User;
use App\Support\Audit;
use App\Support\Demo;
use App\Support\Edition;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class OrganizationController extends Controller
{
    public function edit(Request $request): Response
    {
        $organization = $this->organization($request);

        return Inertia::render('settings/organization', [
            'organization' => $organization->only('id', 'name'),
            'canManage' => $organization->roleOf($request->user())->canManageMembers(),
            'members' => $organization->members()->orderBy('name')->get()->map(fn (User $member) => [
                'id' => $member->id,
                'name' => $member->name,
                'email' => $member->email,
                'role' => $member->pivot->role,
            ]),
            'invitations' => $organization->invitations()->where('expires_at', '>', now())->latest()->get(['id', 'email', 'role', 'expires_at']),
            'invitationUrl' => session('invitationUrl'),
            // The demo sends no mail to people who aren't on it: the link is theirs to share.
            'mailsInvitations' => ! Edition::isDemo(),
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $organization = $this->managedOrganization($request);

        $from = $organization->name;
        $organization->update($request->validate(['name' => ['required', 'string', 'max:255']]));
        if ($from !== $organization->name) {
            Audit::record($organization, 'organization.renamed', ['from' => $from, 'to' => $organization->name]);
        }

        return back();
    }

    public function invite(Request $request): RedirectResponse
    {
        $organization = $this->managedOrganization($request);

        $data = $request->validate([
            'email' => [
                'required', 'email', 'max:255',
                fn ($attribute, $email, $fail) => $organization->members()->whereRaw('lower(users.email) = ?', [strtolower(trim($email))])->exists()
                    ? $fail('This person is already a member.') : null,
            ],
            'role' => ['required', Rule::enum(OrganizationRole::class)->except(OrganizationRole::Owner)],
        ]);

        $limit = Demo::memberLimit();
        if ($limit !== null && $organization->members()->count() + $organization->invitations()->where('expires_at', '>', now())->count() >= $limit) {
            throw ValidationException::withMessages(['email' => "In the demo a team has up to {$limit} people. Install MegaWerk yourself for as many as you like."]);
        }

        [$invitation, $token] = Invitation::issue($organization, $request->user(), $data['email'], OrganizationRole::from($data['role']));
        $url = route('invitations.show', $token);

        // Mail may not be configured on a fresh self-hosted install, so the link is also shown once.
        Mail::to($invitation->email)->send(new InvitationMail($invitation, $url));
        Audit::record($organization, 'member.invited', ['email' => $invitation->email, 'role' => $data['role']]);

        return back()->with('invitationUrl', $url);
    }

    public function revokeInvitation(Request $request, Invitation $invitation): RedirectResponse
    {
        abort_unless($invitation->organization_id === $this->managedOrganization($request)->id, 404);

        $invitation->delete();
        Audit::record($invitation->organization_id, 'member.invitation_revoked', ['email' => $invitation->email]);

        return back();
    }

    public function removeMember(Request $request, User $member): RedirectResponse
    {
        $organization = $this->managedOrganization($request);

        abort_unless($organization->members()->whereKey($member->id)->exists(), 404);
        abort_if($organization->roleOf($member) === OrganizationRole::Owner, 403, 'The owner cannot be removed.');

        $organization->removeMember($member);
        Audit::record($organization, 'member.removed', ['name' => $member->name, 'email' => $member->email]);

        return back();
    }

    private function organization(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;

        abort_unless($organization && $organization->roleOf($request->user()), 404);

        return $organization;
    }

    private function managedOrganization(Request $request): Organization
    {
        $organization = $this->organization($request);

        abort_unless($organization->roleOf($request->user())->canManageMembers(), 403);

        return $organization;
    }
}
