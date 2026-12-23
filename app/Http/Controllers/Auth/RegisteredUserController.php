<?php

namespace App\Http\Controllers\Auth;

use App\Enums\OrganizationRole;
use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\User;
use App\Support\Auth\Security;
use App\Support\Demo;
use App\Support\Edition;
use App\Support\Mail\Mailboxes;
use Closure;
use Illuminate\Auth\Events\Registered;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class RegisteredUserController extends Controller
{
    /**
     * Show the registration page.
     */
    public function create(): Response|RedirectResponse
    {
        if (! Edition::registrationOpen()) {
            // The operators paused sign-ups for now (platform console), or the demo is full.
            if (Edition::isCloud()) {
                return Inertia::render('auth/sign-ups-paused', ['full' => Demo::full()]);
            }

            return to_route('login')->with('status', 'Sign-up is by invitation. Ask your administrator to invite you.');
        }

        return Inertia::render('auth/register', [
            // With several organizations: each team picks its own {team} address. Self-hosted: everyone's on the configured domain.
            'cloudDomain' => Edition::isCloud() ? config('megawerk.mail.cloud_domain') : null,
            'demo' => Demo::summary(),
            'mailDomain' => Edition::isCloud() ? null : strtolower(config('megawerk.mail.domain') ?: (parse_url((string) config('app.url'), PHP_URL_HOST) ?: 'localhost')),
        ]);
    }

    /** Whether a team address is still free, as it's typed at sign-up (not self-hosted), with a free one to suggest if not. */
    public function address(Request $request): JsonResponse
    {
        abort_unless(Edition::isCloud(), 404);
        abort_unless(Edition::registrationOpen(), 403, 'Sign-ups are paused.');
        $team = strtolower(trim((string) $request->query('team')));
        $valid = (bool) preg_match(Mailboxes::TEAM_PATTERN, $team);
        $available = $valid && Mailboxes::teamAvailable($team);

        return response()->json([
            'team' => $team,
            'valid' => $valid,
            'available' => $available,
            'suggestion' => $valid && ! $available ? Mailboxes::freeTeam($team) : null,
        ]);
    }

    /**
     * Handle an incoming registration request.
     *
     * @throws ValidationException
     */
    public function store(Request $request): RedirectResponse
    {
        abort_unless(Edition::registrationOpen(), 403, 'Sign-ups are paused.');

        $request->validate([
            'organization' => 'required|string|max:255',
            'name' => 'required|string|max:255',
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', 'unique:'.User::class, function (string $attribute, string $value, Closure $fail) {
                // Someone's mailbox here signs in with its address too: it can't be anyone else's account.
                if (Mailboxes::byAddress([$value])->isNotEmpty() || (Edition::isCloud() && Str::endsWith(Str::after($value, '@'), '.'.config('megawerk.mail.cloud_domain')))) {
                    $fail('Use an address you have outside MegaWerk.');
                }
            }],
            'password' => ['required', 'confirmed', Security::password(null)],
            // Both optional: left out, they're made from the team's name and the sign-in address.
            'team' => Edition::isCloud() ? ['nullable', 'string', 'lowercase', 'regex:'.Mailboxes::TEAM_PATTERN, function (string $attribute, string $value, Closure $fail) {
                if (! Mailboxes::teamAvailable($value)) {
                    $fail("{$value}.".config('megawerk.mail.cloud_domain').' is taken. Try '.Mailboxes::freeTeam($value).'.');
                }
            }] : ['prohibited'],
            'mailbox' => ['nullable', 'string', 'lowercase', 'regex:'.Mailboxes::LOCAL_PATTERN, function (string $attribute, string $value, Closure $fail) {
                if (in_array($value, Mailboxes::RESERVED_LOCALS, true)) {
                    $fail('That address is for mail servers. Choose another.');
                }
            }],
        ], [
            'team.regex' => 'Use letters, numbers and hyphens (not at the start or end), up to 40 characters.',
            'mailbox.regex' => 'Use letters, numbers, dots, hyphens and underscores.',
        ]);

        $user = DB::transaction(function () use ($request) {
            $user = User::create([
                'name' => $request->name,
                'email' => $request->email,
                'password' => Hash::make($request->password),
            ]);

            $organization = Organization::create(['name' => $request->organization]);
            // The addresses chosen at sign-up, before membership would make them up.
            Mailboxes::in($organization, $user, Mailboxes::defaultDomain($organization, $request->input('team')), $request->input('mailbox'));
            $organization->addMember($user, OrganizationRole::Owner);

            return $user;
        });

        event(new Registered($user));
        if (Edition::isDemo()) {
            $user->sendEmailVerificationNotification();
        }

        Auth::login($user);

        return to_route('dashboard');
    }
}
