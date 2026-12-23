<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use App\Support\Audit;
use App\Support\Auth\Security;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\IpUtils;

/** Admin console → Security: 2-step verification, sessions, passwords, sharing, forwarding, mail apps and AI assistants. */
class SecurityController extends Controller
{
    public function edit(Request $request): Response
    {
        $organization = $this->managed($request);

        return Inertia::render('settings/security', [
            'settings' => Security::of($organization),
            // Who still has to set up 2-step verification.
            'withoutTwoFactor' => $organization->members()->orderBy('name')->get(['users.id', 'name', 'email', 'two_factor_confirmed_at'])
                ->reject(fn (User $person) => $person->two_factor_confirmed_at !== null)->map->only('id', 'name', 'email')->values(),
            'iHaveTwoFactor' => $request->user()->hasTwoFactor(),
            'breachCheckAvailable' => (bool) config('megawerk.breached_passwords'),
            'myAddress' => $request->ip(),
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $organization = $this->managed($request);
        $data = $request->validate([
            'require_two_factor' => ['required', 'boolean'],
            'session_hours' => ['required', 'integer', 'min:0', 'max:8760'],
            'public_links' => ['required', 'boolean'],
            'external_forwarding' => ['required', 'boolean'],
            'app_passwords' => ['required', 'boolean'],
            'password_min_length' => ['required', 'integer', 'min:8', 'max:128'],
            'breached_passwords' => ['required', 'boolean'],
            'admin_networks' => ['present', 'array', 'max:50'],
            'admin_networks.*' => ['nullable', 'string', 'max:64'],
            'meet_external' => ['sometimes', 'boolean'],
            'meet_recording' => ['sometimes', 'boolean'],
            'ai_assistants' => ['sometimes', 'boolean'],
        ]);
        $data['admin_networks'] = $this->networks($request, $data['admin_networks']);
        $data['meet_external'] = (bool) ($data['meet_external'] ?? Security::get($organization, 'meet_external'));
        $data['meet_recording'] = (bool) ($data['meet_recording'] ?? Security::get($organization, 'meet_recording'));
        $data['ai_assistants'] = (bool) ($data['ai_assistants'] ?? Security::get($organization, 'ai_assistants'));
        $before = Security::of($organization);
        $organization->update(['security' => $data]);
        // Links made before stop for good, also when the setting is switched on again later.
        if (! $data['public_links']) {
            DriveItem::where('organization_id', $organization->id)->whereNotNull('public_token')->update(['public_token' => null]);
        }
        $flat = fn (array $settings) => array_map(fn ($value) => is_array($value) ? implode(',', $value) : (string) $value, $settings);
        $changed = array_keys(array_diff_assoc($flat($data), $flat($before)));
        if ($changed) {
            Audit::record($organization, 'security.settings_changed', array_intersect_key($data, array_flip($changed)));
        }

        return back()->with('notice', 'Security settings saved.');
    }

    /**
     * The Admin console's networks, one address or range (CIDR) each; never a list that would lock out the admin saving it.
     *
     * @param  list<?string>  $lines
     * @return list<string>
     */
    private function networks(Request $request, array $lines): array
    {
        $networks = array_values(array_unique(array_filter(array_map(fn (?string $line) => trim((string) $line), $lines))));
        foreach ($networks as $network) {
            [$address, $bits] = array_pad(explode('/', $network, 2), 2, null);
            $max = filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) ? 32 : (filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) ? 128 : null);
            if ($max === null || ($bits !== null && (! ctype_digit($bits) || (int) $bits > $max))) {
                throw ValidationException::withMessages(['admin_networks' => "“{$network}” isn't an IP address or range (like 203.0.113.0/24)."]);
            }
        }
        if ($networks && ! IpUtils::checkIp((string) $request->ip(), $networks)) {
            throw ValidationException::withMessages(['admin_networks' => "Your own address ({$request->ip()}) isn't in the list, so you'd lock yourself out."]);
        }

        return $networks;
    }

    private function managed(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user())?->canManageMembers(), 403);

        return $organization;
    }
}
