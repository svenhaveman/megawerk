<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditEvent;
use App\Models\Organization;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Settings → Audit log: what happened in the organization, for its owner and admins. */
class AuditLogController extends Controller
{
    /** Kinds of event to filter by: the part of the action before the dot. */
    public const KINDS = ['auth' => 'Sign-in and passwords', 'member' => 'Members', 'organization' => 'Organization', 'admin' => 'Admin actions', 'mail_domain' => 'Mail domains', 'app_password' => 'App passwords', 'room' => 'Rooms', 'drive' => 'Drive sharing', 'group' => 'Groups', 'security' => 'Security'];

    private const PER_PAGE = 50;

    public function index(Request $request): Response
    {
        $organization = $this->managed($request);
        $events = $this->filtered($request, $organization)->with('actor:id,name,email')->latest('id')->limit(self::PER_PAGE + 1)->get();

        return Inertia::render('settings/audit-log', [
            'events' => $events->take(self::PER_PAGE)->map(fn (AuditEvent $event) => [
                ...$event->only('id', 'action', 'details', 'ip', 'created_at'),
                'actor' => $event->actor?->only('name', 'email'),
            ])->values(),
            'more' => $events->count() > self::PER_PAGE,
            'kinds' => self::KINDS,
            'people' => $organization->members()->orderBy('name')->get(['users.id', 'name', 'email']),
            'filters' => $request->only('kind', 'person', 'before'),
        ]);
    }

    public function export(Request $request): StreamedResponse
    {
        $organization = $this->managed($request);
        $query = $this->filtered($request, $organization)->with('actor:id,name,email')->latest('id');

        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Time (UTC)', 'Event', 'Person', 'Email', 'Details', 'IP address']);
            $query->chunk(500, function ($events) use ($out) {
                foreach ($events as $event) {
                    // Values that look like formulas are defused, so spreadsheets don't run them.
                    $row = [$event->created_at->utc()->toDateTimeString(), $event->action, $event->actor?->name, $event->actor?->email, $event->details ? json_encode($event->details, JSON_UNESCAPED_UNICODE) : '', $event->ip];
                    fputcsv($out, array_map(fn ($value) => is_string($value) && preg_match('/^[=+\-@\t\r]/', $value) ? "'".$value : $value, $row));
                }
            });
            fclose($out);
        }, 'audit-log-'.now()->toDateString().'.csv', ['Content-Type' => 'text/csv']);
    }

    /** @return Builder<AuditEvent> */
    private function filtered(Request $request, Organization $organization): Builder
    {
        $data = $request->validate(['kind' => ['nullable', 'string', 'in:'.implode(',', array_keys(self::KINDS))], 'person' => ['nullable', 'integer'], 'before' => ['nullable', 'string', 'max:26']]);

        return AuditEvent::where('organization_id', $organization->id)
            ->when($data['kind'] ?? null, fn ($query, $kind) => $query->where('action', 'like', $kind.'.%'))
            ->when($data['person'] ?? null, fn ($query, $person) => $query->where('user_id', $person))
            ->when($data['before'] ?? null, fn ($query, $before) => $query->where('id', '<', $before));
    }

    private function managed(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user())?->canManageMembers(), 403);

        return $organization;
    }
}
