<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\Auth\Security;
use App\Support\Auth\Totp;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Settings → Password and security: turning 2-step verification on (scan, confirm with a code) and off. */
class TwoFactorController extends Controller
{
    /** A new secret to scan; it counts once a code from it is confirmed. */
    public function start(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_if($user->hasTwoFactor(), 409, '2-step verification is on already.');
        $secret = Totp::secret();
        $user->forceFill(['two_factor_secret' => $secret, 'two_factor_confirmed_at' => null])->save();

        return response()->json(['secret' => $secret, 'uri' => Totp::uri($secret, $user->email, config('app.name'))]);
    }

    public function confirm(Request $request): JsonResponse
    {
        $user = $request->user();
        $code = $request->validate(['code' => ['required', 'string', 'max:16']])['code'];
        if (! $user->two_factor_secret || $user->hasTwoFactor() || ! Totp::verify($user->two_factor_secret, $code)) {
            throw ValidationException::withMessages(['code' => 'That code isn’t right. Check the time on your phone and try again.']);
        }
        $codes = self::newCodes();
        $user->forceFill(['two_factor_confirmed_at' => now(), 'two_factor_recovery_codes' => $codes])->save();
        Audit::record($user->current_organization_id, 'auth.two_factor_on');

        return response()->json(['recovery_codes' => $codes]);
    }

    /** New recovery codes; the old ones stop working. */
    public function regenerate(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user->hasTwoFactor(), 409);
        $request->validate(['password' => ['required', 'current_password']]);
        $codes = self::newCodes();
        $user->forceFill(['two_factor_recovery_codes' => $codes])->save();

        return response()->json(['recovery_codes' => $codes]);
    }

    public function destroy(Request $request): RedirectResponse
    {
        $user = $request->user();
        $request->validate(['password' => ['required', 'current_password']]);
        if ($user->currentOrganization && Security::get($user->currentOrganization, 'require_two_factor')) {
            throw ValidationException::withMessages(['password' => 'Your organization requires 2-step verification.']);
        }
        $user->forceFill(['two_factor_secret' => null, 'two_factor_recovery_codes' => null, 'two_factor_confirmed_at' => null])->save();
        Audit::record($user->current_organization_id, 'auth.two_factor_off');

        return back()->with('status', '2-step verification is off.');
    }

    /** @return list<string> */
    private static function newCodes(): array
    {
        return collect(range(1, 8))->map(fn () => Str::lower(Str::random(5).'-'.Str::random(5)))->all();
    }
}
