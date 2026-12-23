<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Audit;
use App\Support\Auth\Totp;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/** After the password, someone with 2-step verification types the code from their app (or a recovery code). */
class TwoFactorChallengeController extends Controller
{
    /** The password was checked this long ago at most. */
    private const MINUTES = 10;

    public function show(Request $request): Response|RedirectResponse
    {
        return $this->pending($request) ? Inertia::render('auth/two-factor-challenge') : redirect()->route('login');
    }

    public function store(Request $request): RedirectResponse
    {
        $user = $this->pending($request);
        if (! $user) {
            return redirect()->route('login');
        }
        $data = $request->validate(['code' => ['nullable', 'string', 'max:16'], 'recovery_code' => ['nullable', 'string', 'max:32']]);
        $key = 'two-factor:'.$user->id;
        if (RateLimiter::tooManyAttempts($key, 5)) {
            throw ValidationException::withMessages(['code' => 'Too many tries. Wait a minute and try again.']);
        }

        $recovery = null;
        $ok = ! empty($data['code']) && Totp::accept($user->two_factor_secret, $data['code']);
        if (! $ok && ! empty($data['recovery_code'])) {
            $typed = strtolower(preg_replace('/[^a-z0-9]/i', '', $data['recovery_code']));
            $recovery = collect($user->two_factor_recovery_codes ?? [])->first(fn ($code) => hash_equals(strtolower(str_replace('-', '', $code)), $typed));
            $ok = $recovery !== null;
        }
        if (! $ok) {
            RateLimiter::hit($key);
            Audit::record($user->current_organization_id, 'auth.two_factor_failed', ['email' => $user->email], $user);

            throw ValidationException::withMessages([empty($data['code']) ? 'recovery_code' : 'code' => 'That code isn’t right.']);
        }
        RateLimiter::clear($key);
        if ($recovery) {
            // A recovery code works once.
            $user->forceFill(['two_factor_recovery_codes' => array_values(array_diff($user->two_factor_recovery_codes, [$recovery]))])->save();
            Audit::record($user->current_organization_id, 'auth.recovery_code_used', ['email' => $user->email], $user);
        }
        $remember = (bool) $request->session()->pull('login.two_factor')['remember'];
        Auth::login($user, $remember);
        $request->session()->regenerate();

        return redirect()->intended(route('dashboard', absolute: false));
    }

    private function pending(Request $request): ?User
    {
        $pending = $request->session()->get('login.two_factor');
        if (! $pending || $pending['at'] < now()->subMinutes(self::MINUTES)->getTimestamp()) {
            return null;
        }

        return User::find($pending['id']);
    }
}
