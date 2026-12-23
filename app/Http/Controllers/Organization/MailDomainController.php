<?php

namespace App\Http\Controllers\Organization;

use App\Http\Controllers\Controller;
use App\Models\MailDomain;
use App\Models\Organization;
use App\Support\Audit;
use App\Support\Edition;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\MailDomains;
use App\Support\Mail\TransactionalEmail;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/** Settings → Mail domains: the organization's own domains for addresses, with the DNS records to publish. */
class MailDomainController extends Controller
{
    public function index(Request $request, MailDomains $domains): Response
    {
        $organization = $this->organization($request);
        Mailboxes::defaultDomain($organization);

        return Inertia::render('settings/mail-domains', [
            'canManage' => $organization->roleOf($request->user())->canManageMembers(),
            'domains' => $organization->mailDomains()->orderByDesc('is_default')->orderBy('domain')->get()->map(fn (MailDomain $domain) => [
                'id' => $domain->id,
                'domain' => $domain->domain,
                'primary' => $domain->is_default,
                'verified' => $domain->verified_at !== null,
                // The platform's own subdomain needs no records.
                'managed' => $domain->verification_token === null,
                'records' => $domain->verification_token ? $domains->records($domain) : [],
                'dns' => $domain->dns ?? [],
                'checked_at' => $domain->dns_checked_at,
                // Sending from the domain through the mail service, where MegaWerk sets that up itself.
                'sending' => $domain->verification_token && TransactionalEmail::enabled()
                    ? ['ready' => $domain->tem_status === 'checked', 'error' => $domain->tem_error] : null,
            ]),
        ]);
    }

    public function store(Request $request, MailDomains $domains): RedirectResponse
    {
        if (Edition::isDemo()) {
            throw ValidationException::withMessages(['domain' => 'The demo has no domains of your own. On your own MegaWerk you can use any domain.']);
        }
        $domain = $domains->add($this->managed($request), (string) $request->validate(['domain' => ['required', 'string', 'max:253']])['domain']);
        $domains->check($domain);
        Audit::record($domain->organization_id, 'mail_domain.added', ['domain' => $domain->domain]);

        return back();
    }

    public function check(Request $request, MailDomain $domain, MailDomains $domains): RedirectResponse
    {
        $domains->check($this->own($request, $domain));

        return back();
    }

    public function primary(Request $request, MailDomain $domain, MailDomains $domains): RedirectResponse
    {
        $domains->makePrimary($this->own($request, $domain));
        Audit::record($domain->organization_id, 'mail_domain.default', ['domain' => $domain->domain]);

        return back();
    }

    public function destroy(Request $request, MailDomain $domain, MailDomains $domains): RedirectResponse
    {
        $domains->remove($this->own($request, $domain));
        Audit::record($domain->organization_id, 'mail_domain.removed', ['domain' => $domain->domain]);

        return back();
    }

    private function own(Request $request, MailDomain $domain): MailDomain
    {
        abort_unless($domain->organization_id === $this->managed($request)->id, 404);

        return $domain;
    }

    private function managed(Request $request): Organization
    {
        $organization = $this->organization($request);
        abort_unless($organization->roleOf($request->user())->canManageMembers(), 403);

        return $organization;
    }

    private function organization(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user()), 404);

        return $organization;
    }
}
