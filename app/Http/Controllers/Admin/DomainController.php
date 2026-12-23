<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\OrganizationDomain;
use App\Support\Audit;
use App\Support\Domains\AppDomains;
use App\Support\Edition;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/** Admin console → Web address: the organization's own address for MegaWerk, like workspace.example.com. */
class DomainController extends Controller
{
    public function index(Request $request, AppDomains $domains): Response
    {
        $organization = $this->managed($request);

        return Inertia::render('settings/web-address', [
            'domains' => $organization->domains()->orderBy('host')->get()->map(fn (OrganizationDomain $domain) => [
                'id' => $domain->id,
                'host' => $domain->host,
                'verified' => $domain->verified_at !== null,
                'routed' => $domain->routed,
                // "ready" once the hosting serves it with a certificate.
                'status' => $domain->hosting_status,
                'records' => $domains->records($domain),
                'checked_at' => $domain->checked_at,
            ]),
            'automatic' => $domains->hosting()->automatic(),
        ]);
    }

    public function store(Request $request, AppDomains $domains): RedirectResponse
    {
        if (Edition::isDemo()) {
            throw ValidationException::withMessages(['host' => 'The demo has no domains of your own. On your own MegaWerk you can use any domain.']);
        }
        $organization = $this->managed($request);
        $domain = $domains->add($organization, (string) $request->validate(['host' => ['required', 'string', 'max:253']])['host']);
        $domains->check($domain);
        Audit::record($organization, 'domain.added', ['host' => $domain->host]);

        return back();
    }

    public function check(Request $request, OrganizationDomain $domain, AppDomains $domains): RedirectResponse
    {
        $domains->check($this->own($request, $domain));

        return back();
    }

    public function destroy(Request $request, OrganizationDomain $domain, AppDomains $domains): RedirectResponse
    {
        $domains->remove($this->own($request, $domain));
        Audit::record($domain->organization_id, 'domain.removed', ['host' => $domain->host]);

        return back();
    }

    private function own(Request $request, OrganizationDomain $domain): OrganizationDomain
    {
        abort_unless($domain->organization_id === $this->managed($request)->id, 404);

        return $domain;
    }

    private function managed(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user())?->canManageMembers(), 403);

        return $organization;
    }
}
