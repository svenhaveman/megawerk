<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\DriveFileVersion;
use App\Models\DriveItem;
use App\Models\Organization;
use App\Models\User;
use App\Support\Audit;
use App\Support\Demo;
use App\Support\Edition;
use App\Support\Storage\Quotas;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** Settings → Storage: the organization's pool, who uses what, and limits per person. */
class StorageController extends Controller
{
    public function index(Request $request): Response
    {
        $organization = $this->managed($request);
        $people = $organization->members()->orderBy('name')->get(['users.id', 'name', 'email']);
        $items = DriveItem::whereIn('user_id', $people->pluck('id'))->where('pending', false);
        $files = (clone $items)->groupBy('user_id')->selectRaw('user_id, sum(size) as bytes')->pluck('bytes', 'user_id');
        $versions = DriveFileVersion::join('drive_items', 'drive_items.id', '=', 'drive_file_versions.drive_item_id')
            ->whereIn('drive_items.user_id', $people->pluck('id'))->groupBy('drive_items.user_id')->selectRaw('drive_items.user_id, sum(drive_file_versions.size) as bytes')->pluck('bytes', 'user_id');

        return Inertia::render('settings/storage', [
            'pool' => Quotas::pool($organization),
            'used' => Quotas::used($organization),
            // The demo's limits aren't an admin's to change.
            'demo' => Edition::isDemo(),
            'perPerson' => Demo::storagePerPerson() ?? (int) config('drive.default_quota'),
            'people' => $people->map(fn (User $person) => [
                ...$person->only('id', 'name', 'email'),
                'used' => (int) ($files[$person->id] ?? 0) + (int) ($versions[$person->id] ?? 0),
                'limit' => $person->pivot->storage_limit !== null ? (int) $person->pivot->storage_limit : null,
            ]),
        ]);
    }

    /** A limit for one person, or none (back to the default). */
    public function person(Request $request, User $person): RedirectResponse
    {
        $organization = $this->managed($request);
        abort_unless($organization->members()->whereKey($person->id)->exists(), 404);
        $limit = $request->validate(['limit' => ['nullable', 'integer', 'min:0']])['limit'] ?? null;
        $organization->members()->updateExistingPivot($person->id, ['storage_limit' => $limit]);
        Audit::record($organization, 'admin.storage_limit', ['name' => $person->name, 'limit' => $limit]);

        return back()->with('notice', 'Storage limit saved.');
    }

    /** A limit for the whole organization. */
    public function organization(Request $request): RedirectResponse
    {
        $organization = $this->managed($request);
        abort_if(Edition::isDemo(), 404);
        $limit = $request->validate(['limit' => ['nullable', 'integer', 'min:0']])['limit'] ?? null;
        $organization->update(['storage_limit' => $limit]);
        Audit::record($organization, 'admin.organization_storage_limit', ['limit' => $limit]);

        return back()->with('notice', 'Storage limit saved.');
    }

    private function managed(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user())?->canManageMembers(), 403);

        return $organization;
    }
}
