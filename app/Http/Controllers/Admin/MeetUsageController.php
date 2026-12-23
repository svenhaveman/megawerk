<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Meeting;
use App\Models\MeetingAttendance;
use App\Models\MeetingRecording;
use App\Models\Organization;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** Admin console → Meet: how the organization used meetings over the last 30 days (from attendance). */
class MeetUsageController extends Controller
{
    public function index(Request $request): Response
    {
        $organization = $this->managed($request);
        $since = now()->subDays(30);
        $meetings = Meeting::where('organization_id', $organization->id)->pluck('title', 'id');
        $codes = Meeting::where('organization_id', $organization->id)->pluck('code', 'id');
        $rows = MeetingAttendance::whereIn('meeting_id', $meetings->keys())->where('joined_at', '>=', $since)->get();
        $recorded = MeetingRecording::whereIn('meeting_id', $meetings->keys())->where('status', 'ready')->pluck('meeting_id')->flip();
        $minutes = fn ($row) => max(1, (int) round($row->joined_at->diffInSeconds($row->left_at ?? now()) / 60));

        $perMeeting = $rows->groupBy('meeting_id')->map(fn ($attendance, $id) => [
            'code' => $codes[$id],
            'title' => $meetings[$id],
            'started_at' => $attendance->min('joined_at'),
            'participants' => $attendance->unique('identity')->count(),
            'guests' => $attendance->unique('identity')->filter(fn ($row) => str_starts_with($row->identity, 'guest-'))->count(),
            'minutes' => $attendance->sum($minutes),
            'recorded' => isset($recorded[$id]),
        ])->sortByDesc('started_at')->values();

        return Inertia::render('settings/meet', [
            'totals' => [
                'meetings' => $perMeeting->count(),
                'minutes' => $rows->sum($minutes),
                'participants' => $rows->unique('identity')->count(),
                'guests' => $rows->unique('identity')->filter(fn ($row) => str_starts_with($row->identity, 'guest-'))->count(),
            ],
            'meetings' => $perMeeting->take(100),
        ]);
    }

    private function managed(Request $request): Organization
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization && $organization->roleOf($request->user())?->canManageMembers(), 403);

        return $organization;
    }
}
