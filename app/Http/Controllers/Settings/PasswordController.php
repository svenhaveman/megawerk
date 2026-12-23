<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\Auth\Devices;
use App\Support\Auth\Security;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Inertia\Inertia;
use Inertia\Response;

class PasswordController extends Controller
{
    /**
     * Show the user's password settings page.
     */
    public function edit(Request $request): Response
    {
        return Inertia::render('settings/password', [
            'mustVerifyEmail' => $request->user() instanceof MustVerifyEmail,
            'status' => $request->session()->get('status'),
            'twoFactor' => $request->user()->hasTwoFactor(),
            'recoveryCodesLeft' => count($request->user()->two_factor_recovery_codes ?? []),
            'requiredByOrganization' => (bool) Security::get($request->user()->currentOrganization, 'require_two_factor'),
            'minLength' => Security::get($request->user()->currentOrganization, 'password_min_length'),
            'devices' => Devices::sessions($request->user(), $request->session()->getId()),
        ]);
    }

    /**
     * Update the user's password.
     */
    public function update(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'current_password' => ['required', 'current_password'],
            'password' => ['required', Security::password($request->user()->currentOrganization), 'confirmed'],
        ]);

        $request->user()->update([
            'password' => Hash::make($validated['password']),
        ]);
        Audit::record($request->user()->current_organization_id, 'auth.password_changed');

        return back();
    }

    /** Sign out everywhere else (a lost laptop, a shared computer). */
    public function signOutOthers(Request $request): RedirectResponse
    {
        $request->validate(['password' => ['required', 'current_password']]);
        $count = Devices::signOut($request->user(), $request->session()->getId());
        Audit::record($request->user()->current_organization_id, 'auth.signed_out_others', ['sessions' => $count]);

        return back()->with('status', $count === 1 ? 'Signed out of 1 other device.' : "Signed out of {$count} other devices.");
    }
}
