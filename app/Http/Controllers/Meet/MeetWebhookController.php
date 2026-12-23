<?php

namespace App\Http\Controllers\Meet;

use App\Http\Controllers\Controller;
use App\Models\Meeting;
use App\Models\MeetingAttendance;
use App\Support\Audit;
use App\Support\Meet\LiveKit;
use App\Support\Meet\Recordings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/** The media server's webhooks (signed with the shared secret): who joined and left, for the attendance report. */
class MeetWebhookController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $event = LiveKit::webhook($request->getContent(), $request->header('Authorization'));
        abort_unless($event, 401);
        // Breakout rooms are "code~2": attendance counts for the meeting.
        // Recordings finish on their own event, which names the egress rather than a participant.
        if (($event['event'] ?? null) === 'egress_ended' && isset($event['egressInfo'])) {
            Recordings::finished($event['egressInfo']);

            return response()->json(['ok' => true]);
        }
        $meeting = Meeting::where('code', Str::before((string) ($event['room']['name'] ?? ''), '~'))->first();
        if (! $meeting) {
            return response()->json(['ok' => true]);
        }
        $participant = $event['participant'] ?? [];
        $identity = (string) ($participant['identity'] ?? '');
        $at = isset($event['createdAt']) ? Carbon::createFromTimestamp((int) $event['createdAt']) : now();

        match ($event['event'] ?? null) {
            'room_started' => str_contains((string) $event['room']['name'], '~') ? null : Audit::record($meeting->organization_id, 'meet.started', ['code' => $meeting->code]),
            'participant_joined' => MeetingAttendance::create([
                'meeting_id' => $meeting->id,
                'identity' => mb_substr($identity, 0, 64),
                'user_id' => json_decode($participant['metadata'] ?? '{}', true)['user_id'] ?? null,
                'name' => mb_substr((string) ($participant['name'] ?? $identity), 0, 100),
                'joined_at' => $at,
            ]),
            'participant_left' => MeetingAttendance::where('meeting_id', $meeting->id)->where('identity', $identity)->whereNull('left_at')->latest('joined_at')->first()?->update(['left_at' => $at]),
            'room_finished' => str_contains((string) $event['room']['name'], '~') ? null : $this->finished($meeting, $at),
            default => null,
        };

        return response()->json(['ok' => true]);
    }

    private function finished(Meeting $meeting, Carbon $at): void
    {
        MeetingAttendance::where('meeting_id', $meeting->id)->whereNull('left_at')->update(['left_at' => $at]);
        // Nobody is in it any more: it no longer counts as going on (the demo's limits).
        $meeting->forceFill(['session_started_at' => null])->save();
    }
}
