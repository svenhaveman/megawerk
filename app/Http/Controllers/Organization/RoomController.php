<?php

namespace App\Http\Controllers\Organization;

use App\Http\Controllers\Controller;
use App\Models\CalendarResource;
use App\Models\Organization;
use App\Support\Audit;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** Settings → Rooms and resources: what people can book in Calendar, managed by the organization's admins. */
class RoomController extends Controller
{
    public function index(Request $request): Response
    {
        $organization = $this->organization($request);

        return Inertia::render('settings/rooms', [
            'canManage' => $organization->roleOf($request->user())->canManageMembers(),
            'rooms' => CalendarResource::where('organization_id', $organization->id)->orderBy('building')->orderBy('name')->get()
                ->map->only('id', 'name', 'kind', 'capacity', 'building', 'floor', 'features', 'description'),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $organization = $this->managed($request);
        $room = CalendarResource::create([...$this->validated($request), 'organization_id' => $organization->id]);
        Audit::record($organization, 'room.created', ['name' => $room->name]);

        return back();
    }

    public function update(Request $request, CalendarResource $room): RedirectResponse
    {
        abort_unless($room->organization_id === $this->managed($request)->id, 404);
        $room->update($this->validated($request));

        return back();
    }

    public function destroy(Request $request, CalendarResource $room): RedirectResponse
    {
        abort_unless($room->organization_id === $this->managed($request)->id, 404);
        $room->delete();
        Audit::record($room->organization_id, 'room.removed', ['name' => $room->name]);

        return back();
    }

    private function validated(Request $request): array
    {
        return $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'kind' => ['required', Rule::in(['room', 'equipment', 'other'])],
            'capacity' => ['nullable', 'integer', 'min:1', 'max:10000'],
            'building' => ['nullable', 'string', 'max:255'],
            'floor' => ['nullable', 'string', 'max:64'],
            'features' => ['nullable', 'array', 'max:20'],
            'features.*' => ['string', 'max:100'],
            'description' => ['nullable', 'string', 'max:2000'],
        ]);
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
