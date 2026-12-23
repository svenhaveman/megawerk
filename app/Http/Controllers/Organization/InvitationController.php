<?php

namespace App\Http\Controllers\Organization;

use App\Http\Controllers\Controller;
use App\Models\Invitation;
use App\Models\User;
use App\Support\Auth\Security;
use App\Support\Edition;
use Illuminate\Auth\Events\Registered;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Inertia\Inertia;
use Inertia\Response;

class InvitationController extends Controller
{
    public function show(Request $request, string $token): Response|RedirectResponse
    {
        $invitation = Invitation::findByToken($token);

        if (! $invitation) {
            return to_route('login')->with('status', 'This invitation has expired or was already used.');
        }

        $user = $request->user();

        // Opening the link only shows it; joining takes a click, so a link someone else sends can't join you anywhere.
        return Inertia::render('auth/accept-invitation', [
            'token' => $token,
            'organization' => $invitation->organization->name,
            'email' => $invitation->email,
            'hasAccount' => User::where('email', $invitation->email)->exists(),
            'signedInAs' => $user?->email,
            'canJoin' => $user && strcasecmp($user->email, $invitation->email) === 0,
        ]);
    }

    /** Signed in as the invited address: join. */
    public function join(Request $request, string $token): RedirectResponse
    {
        $invitation = Invitation::findByToken($token);
        abort_unless($invitation, 404);
        abort_unless(strcasecmp($request->user()->email, $invitation->email) === 0, 403);

        $invitation->accept($request->user());

        return to_route('drive.index');
    }

    public function store(Request $request, string $token): RedirectResponse
    {
        $invitation = Invitation::findByToken($token);
        abort_unless($invitation, 404);

        $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'password' => ['required', 'confirmed', Security::password($invitation->organization)],
        ]);

        abort_if(User::where('email', $invitation->email)->exists(), 409, 'An account with this email already exists. Log in to accept.');

        $user = DB::transaction(function () use ($request, $invitation) {
            $user = User::create([
                'name' => $request->name,
                'email' => $invitation->email,
                'password' => Hash::make($request->password),
            ]);
            // Not marked as verified: whoever sent the invitation saw the link too.
            $invitation->accept($user);

            return $user;
        });

        event(new Registered($user));
        if (Edition::isDemo()) {
            $user->sendEmailVerificationNotification();
        }
        Auth::login($user);

        return to_route('drive.index');
    }
}
