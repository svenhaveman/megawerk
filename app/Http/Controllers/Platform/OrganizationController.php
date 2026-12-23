<?php

namespace App\Http\Controllers\Platform;

use App\Http\Controllers\Controller;
use App\Models\DriveFileVersion;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use App\Support\Platform\Usage;
use App\Support\Storage\Quotas;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;

/** Platform console → Organizations: everyone who signed up, and one organization in detail. */
class OrganizationController extends Controller
{
    private const PER_PAGE = 50;

    private const SORTS = ['name', 'created_at', 'members', 'storage', 'last_active_at'];

    public function index(Request $request): Response
    {
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            'sort' => ['nullable', 'in:'.implode(',', self::SORTS)],
            'direction' => ['nullable', 'in:asc,desc'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $search = Str::lower(trim($filters['q'] ?? ''));
        $sort = $filters['sort'] ?? 'created_at';
        $direction = $filters['direction'] ?? ($sort === 'name' ? 'asc' : 'desc');

        $organizations = Usage::organizations()
            ->when($search !== '', fn ($rows) => $rows->filter(fn (array $row) => collect([$row['name'], $row['owner']['name'] ?? '', $row['owner']['email'] ?? '', $row['mail_domain'] ?? ''])
                ->contains(fn (string $text) => str_contains(Str::lower($text), $search))))
            ->sortBy(fn (array $row) => match ($sort) {
                'name' => Str::lower($row['name']),
                default => $row[$sort] ?? '',
            }, SORT_REGULAR, $direction === 'desc')
            ->values();
        $pages = max(1, (int) ceil($organizations->count() / self::PER_PAGE));
        $page = min($filters['page'] ?? 1, $pages);

        return Inertia::render('platform/organizations', [
            'organizations' => $organizations->forPage($page, self::PER_PAGE)->values(),
            'total' => $organizations->count(),
            'page' => $page,
            'pages' => $pages,
            'filters' => ['q' => $filters['q'] ?? '', 'sort' => $sort, 'direction' => $direction],
        ]);
    }

    public function show(Organization $organization): Response
    {
        $since = now()->subDays(30);
        $people = $organization->members()->orderBy('name')->get(['users.id', 'users.name', 'users.email', 'users.created_at']);
        $activity = Usage::lastActivityOf($people->pluck('id'));
        $files = DriveItem::whereIn('user_id', $people->pluck('id'))->where('pending', false)->groupBy('user_id')->selectRaw('user_id, sum(size) as bytes')->pluck('bytes', 'user_id');
        $versions = DriveFileVersion::join('drive_items', 'drive_items.id', '=', 'drive_file_versions.drive_item_id')->whereIn('drive_items.user_id', $people->pluck('id'))
            ->where('drive_items.pending', false)->groupBy('drive_items.user_id')->selectRaw('drive_items.user_id, sum(drive_file_versions.size) as bytes')->pluck('bytes', 'user_id');

        return Inertia::render('platform/organization', [
            'organization' => [
                ...$organization->only('id', 'name'),
                'created_at' => $organization->created_at?->toIso8601String(),
            ],
            'storage' => ['used' => Quotas::used($organization), 'pool' => Quotas::pool($organization)],
            'usage' => ['mail' => Usage::mail($since, $organization), 'meetings' => Usage::meetings($since, $organization)],
            'members' => $people->map(fn (User $person) => [
                ...$person->only('id', 'name', 'email'),
                'role' => $person->pivot->role,
                'joined_at' => $person->pivot->created_at?->toIso8601String(),
                'suspended' => $person->pivot->suspended_at !== null,
                'storage' => (int) ($files[$person->id] ?? 0) + (int) ($versions[$person->id] ?? 0),
                'last_active_at' => $activity[$person->id] ?? null,
            ]),
            'mailDomains' => $organization->mailDomains()->orderByDesc('is_default')->orderBy('domain')->get(['domain', 'is_default', 'verified_at']),
            'webAddresses' => $organization->domains()->orderBy('host')->get(['host', 'verified_at']),
            'invitations' => $organization->invitations()->where('expires_at', '>', now())->count(),
        ]);
    }
}
