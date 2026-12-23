<?php

namespace App\Http\Requests\Auth;

use App\Models\Mailbox;
use App\Models\User;
use App\Support\Sso\SingleSignOn;
use Illuminate\Auth\Events\Failed;
use Illuminate\Auth\Events\Lockout;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class LoginRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
        ];
    }

    /**
     * Attempt to authenticate the request's credentials.
     *
     * @throws ValidationException
     */
    /**
     * Check the email and password. Someone with 2-step verification isn't signed in yet: they're remembered
     * in the session for the code (true is returned), and signed in once it's right.
     */
    public function authenticate(): bool
    {
        $this->ensureIsNotRateLimited();
        $credentials = ['email' => $this->signInEmail(), 'password' => $this->string('password')->value()];
        $user = Auth::getProvider()->retrieveByCredentials($credentials);

        if (! $user || ! Auth::getProvider()->validateCredentials($user, $credentials)) {
            event(new Failed('web', $user, $credentials));
            RateLimiter::hit($this->throttleKey());

            throw ValidationException::withMessages([
                'email' => __('auth.failed'),
            ]);
        }

        RateLimiter::clear($this->throttleKey());
        // An organization that requires single sign-on: its members don't sign in with a password (owners still can).
        if ($user instanceof User && ($organization = SingleSignOn::required($user))) {
            throw ValidationException::withMessages(['email' => "{$organization->name} signs in with single sign-on. Use “Sign in with SSO” below."]);
        }
        if ($user instanceof User && $user->hasTwoFactor()) {
            $this->session()->put('login.two_factor', ['id' => $user->id, 'remember' => $this->boolean('remember'), 'at' => now()->getTimestamp()]);

            return true;
        }
        Auth::login($user, $this->boolean('remember'));

        return false;
    }

    /** The address someone signs in with: the one they signed up with, or their MegaWerk mail address. */
    private function signInEmail(): string
    {
        $email = $this->string('email')->value();
        if (User::where('email', $email)->exists()) {
            return $email;
        }

        return Mailbox::where('address', Str::lower(trim($email)))->first()?->owner?->email ?? $email;
    }

    /**
     * Ensure the login request is not rate limited.
     *
     * @throws ValidationException
     */
    public function ensureIsNotRateLimited(): void
    {
        if (! RateLimiter::tooManyAttempts($this->throttleKey(), 5)) {
            return;
        }

        event(new Lockout($this));

        $seconds = RateLimiter::availableIn($this->throttleKey());

        throw ValidationException::withMessages([
            'email' => __('auth.throttle', [
                'seconds' => $seconds,
                'minutes' => ceil($seconds / 60),
            ]),
        ]);
    }

    /**
     * Get the rate limiting throttle key for the request.
     */
    public function throttleKey(): string
    {
        return Str::transliterate(Str::lower($this->string('email')).'|'.$this->ip());
    }
}
