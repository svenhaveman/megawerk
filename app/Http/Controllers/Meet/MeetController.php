<?php

namespace App\Http\Controllers\Meet;

use App\Http\Controllers\Controller;
use App\Models\Meeting;
use App\Models\MeetingKnock;
use App\Models\User;
use App\Support\Audit;
use App\Support\Calendar\Calendars;
use App\Support\Calendar\Occurrences;
use App\Support\Demo;
use App\Support\Meet\LiveKit;
use App\Support\Meet\Meetings;
use App\Support\Meet\Recordings;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;

/** Meet: the home page, joining (or knocking), and what hosts do with a meeting. */
class MeetController extends Controller
{
    /** Meet home: start a meeting, join one by code, and what's coming up in Calendar. */
    public function index(Request $request): Response
    {
        $user = $request->user();
        $from = CarbonImmutable::now()->startOfDay();
        $upcoming = $user->current_organization_id
            ? collect(Occurrences::between(Calendars::visibleTo($user)->values(), $from->utc(), $from->addDays(7)->utc(), $user, Calendars::primary($user)))
                ->filter(fn (array $occurrence) => ! empty($occurrence['meeting_code']) && CarbonImmutable::parse($occurrence['end'])->isFuture())
                ->sortBy('start')->take(8)->values()
                ->map(fn (array $occurrence) => ['title' => $occurrence['title'], 'start' => $occurrence['start'], 'end' => $occurrence['end'], 'code' => $occurrence['meeting_code']])
            : collect();

        return Inertia::render('meet/index', [
            'upcoming' => $upcoming,
            'recent' => Meeting::where('created_by', $user->id)->whereNotNull('last_used_at')->latest('last_used_at')->limit(5)->get(['code', 'title', 'last_used_at']),
            'configured' => LiveKit::configured(),
            'limitMinutes' => Demo::meetingMinutes(),
        ]);
    }

    /** A new meeting: start it now (to the meeting), or a link to share for later (JSON). */
    public function store(Request $request): RedirectResponse|JsonResponse
    {
        abort_unless($request->user()->current_organization_id, 409, 'Join or create an organization to start meetings.');
        $data = $request->validate(['title' => ['nullable', 'string', 'max:255'], 'later' => ['boolean']]);
        $meeting = Meetings::create($request->user(), $data['title'] ?? null);
        Audit::record($meeting->organization_id, 'meet.created', ['code' => $meeting->code]);

        return $request->boolean('later') || $request->wantsJson()
            ? response()->json(['code' => $meeting->code, 'url' => route('meet.show', $meeting)], 201)
            : to_route('meet.show', $meeting);
    }

    /** "Enter a code or link". */
    public function find(Request $request): RedirectResponse
    {
        $code = Meetings::codeFrom((string) $request->validate(['code' => ['required', 'string', 'max:255']])['code']);
        if (! $code || ! Meeting::where('code', $code)->exists()) {
            return back()->withErrors(['code' => 'Check the meeting code: there is no meeting with it.']);
        }

        return to_route('meet.show', $code);
    }

    /** The meeting page: a preview to check camera and microphone, then join or ask to. Open to anyone with the link. */
    public function show(Request $request, Meeting $meeting): Response
    {
        $user = $request->user();
        [$decision, $reason] = Meetings::decide($meeting, $user);

        return Inertia::render('meet/room', [
            'meeting' => [
                'code' => $meeting->code,
                'title' => $meeting->title,
                'organization' => $meeting->organization->name,
                'quick_access' => $meeting->quick_access,
                'locked' => $meeting->locked,
                'co_hosts' => $meeting->co_hosts ?? [],
                'creator' => $meeting->created_by,
                'breakouts' => $meeting->isHost($user) ? $meeting->breakouts : null,
                'can_record' => $meeting->isHost($user) && Recordings::allowed($meeting),
                // The demo: how long a meeting may last.
                'limit_minutes' => Demo::meetingMinutes(),
            ],
            'decision' => $decision,
            'reason' => $reason,
            'host' => $meeting->isHost($user) && $decision === Meetings::JOIN,
            'me' => $user ? ['id' => $user->id, 'name' => $user->name, 'email' => $user->email] : null,
            'configured' => LiveKit::configured(),
        ]);
    }

    /** Join: a token for those who may come straight in; for everyone else, a knock the hosts answer. */
    public function join(Request $request, Meeting $meeting): JsonResponse
    {
        abort_unless(LiveKit::configured(), 503, 'Meetings aren’t set up on this server yet.');
        $user = $request->user();
        [$decision, $reason] = Meetings::decide($meeting, $user);
        abort_if($decision === Meetings::REFUSED, 403, (string) $reason);
        if ($decision === Meetings::JOIN) {
            $token = Meetings::token($meeting, "user-{$user->id}", $user->name, $meeting->isHost($user), $user);

            return response()->json(['token' => $token, 'url' => LiveKit::url(), 'ends_at' => Meetings::endsAt($meeting)?->toIso8601String()]);
        }
        $name = $user?->name ?? trim((string) $request->validate(['name' => ['required', 'string', 'max:100']])['name']);
        abort_if($meeting->knocks()->where('status', 'pending')->count() >= 50, 429, 'Too many people are waiting to join. Try again in a moment.');
        $secret = Str::random(40);
        $knock = $meeting->knocks()->create(['user_id' => $user?->id, 'name' => $name, 'secret' => hash('sha256', $secret), 'status' => 'pending']);

        return response()->json(['knock' => $knock->id, 'secret' => $secret], 202);
    }

    /** Someone waiting to be let in: still waiting, turned away, or in (with their token). */
    public function knock(Request $request, MeetingKnock $knock): JsonResponse
    {
        abort_unless(hash_equals($knock->secret, hash('sha256', (string) $request->query('secret'))), 404);
        if ($knock->status !== 'admitted') {
            return response()->json(['status' => $knock->status]);
        }
        abort_if($knock->updated_at->lt(now()->subMinutes(10)), 410, 'This invitation to join has expired. Ask to join again.');
        $meeting = $knock->meeting;
        abort_if($meeting->locked, 403, 'The hosts have locked this meeting. Nobody new can join.');
        $user = $knock->user_id ? User::find($knock->user_id) : null;
        $identity = $user ? "user-{$user->id}" : "guest-{$knock->id}";

        $token = Meetings::token($meeting, $identity, $knock->name, false, $user);

        return response()->json(['status' => 'admitted', 'token' => $token, 'url' => LiveKit::url(), 'ends_at' => Meetings::endsAt($meeting)?->toIso8601String()]);
    }

    /** For hosts: who's waiting. */
    public function knocks(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);

        return response()->json(['knocks' => $meeting->knocks()->where('status', 'pending')->where('created_at', '>', now()->subHour())->oldest()->get(['id', 'name', 'user_id', 'created_at'])]);
    }

    /** For hosts: let someone in, or not. */
    public function answer(Request $request, Meeting $meeting, MeetingKnock $knock): JsonResponse
    {
        $this->host($request, $meeting);
        abort_unless($knock->meeting_id === $meeting->id && $knock->status === 'pending', 404);
        $admit = (bool) $request->validate(['admit' => ['required', 'boolean']])['admit'];
        $knock->update(['status' => $admit ? 'admitted' : 'denied']);
        $knocker = $knock->user_id ? User::find($knock->user_id) : null;
        if ($admit && (! $knocker || ! Meetings::member($meeting->organization, $knocker))) {
            Audit::record($meeting->organization_id, 'meet.guest_admitted', ['code' => $meeting->code, 'name' => $knock->name]);
        }

        return response()->json(['ok' => true]);
    }

    /** For hosts: quick access, locking, the title and co-hosts. */
    public function update(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);
        $data = $request->validate([
            'title' => ['sometimes', 'nullable', 'string', 'max:255'],
            'quick_access' => ['sometimes', 'boolean'],
            'locked' => ['sometimes', 'boolean'],
            'co_hosts' => ['sometimes', 'array', 'max:20'],
            'co_hosts.*' => ['integer'],
        ]);
        if (isset($data['co_hosts'])) {
            // Only people in the organization can be co-hosts.
            $data['co_hosts'] = $meeting->organization->members()->whereIn('users.id', $data['co_hosts'])->pluck('users.id')->map(fn ($id) => (int) $id)->values()->all();
        }
        $meeting->update($data);
        if (isset($data['co_hosts'])) {
            $this->syncHosts($meeting);
        }

        return response()->json($meeting->only('code', 'title', 'quick_access', 'locked', 'co_hosts'));
    }

    /** For hosts: mute someone's microphone (they can unmute themselves, as in Meet). */
    public function mute(Request $request, Meeting $meeting, string $identity): JsonResponse
    {
        $this->host($request, $meeting);
        $this->muteAudio($meeting, fn (array $participant) => ($participant['identity'] ?? null) === $identity);

        return response()->json(['ok' => true]);
    }

    /** For hosts: mute everyone but the hosts. */
    public function muteAll(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);
        $this->muteAudio($meeting, fn (array $participant) => empty(json_decode($participant['metadata'] ?? '{}', true)['host']));

        return response()->json(['ok' => true]);
    }

    /** Raise or lower your own hand: proven by your join token, so guests can too. */
    public function hand(Request $request, Meeting $meeting): JsonResponse
    {
        $holder = LiveKit::holder($request->bearerToken());
        abort_unless($holder && Str::before($holder['room'], '~') === $meeting->code, 403);
        $this->setHand($meeting, $holder['identity'], $request->validate(['raised' => ['required', 'boolean']])['raised'], $holder['room']);

        return response()->json(['ok' => true]);
    }

    /** For hosts: lower someone's hand. */
    public function lowerHand(Request $request, Meeting $meeting, string $identity): JsonResponse
    {
        $this->host($request, $meeting);
        $this->setHand($meeting, $identity, false);

        return response()->json(['ok' => true]);
    }

    private function setHand(Meeting $meeting, string $identity, bool $raised, ?string $room = null): void
    {
        LiveKit::rooms('UpdateParticipant', ['room' => $room ?? $meeting->code, 'identity' => $identity, 'attributes' => ['hand' => $raised ? (string) now()->getTimestampMs() : '']]);
    }

    /** For hosts: the breakout rooms as they stand (names, who's where, open or not). */
    public function showBreakouts(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);

        return response()->json(['breakouts' => $meeting->breakouts]);
    }

    /** For hosts: start recording (everyone in the call sees it), or stop. */
    public function record(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);
        $recording = Recordings::start($meeting, $request->user());
        Audit::record($meeting->organization_id, 'meet.recording_started', ['code' => $meeting->code]);

        return response()->json(['recording' => $recording->only('id', 'status')], 201);
    }

    public function stopRecording(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);
        $recording = $meeting->recordings()->where('status', 'recording')->latest()->first();
        abort_unless($recording, 404, 'This meeting isn’t being recorded.');
        Recordings::stop($recording);

        return response()->json(['ok' => true]);
    }

    /** For hosts: set up breakout rooms (names and who's in which), and open or close them. */
    public function breakouts(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);
        $data = $request->validate([
            'open' => ['required', 'boolean'],
            'rooms' => ['present', 'array', 'max:20'],
            'rooms.*.name' => ['required', 'string', 'max:60'],
            'rooms.*.members' => ['present', 'array', 'max:200'],
            'rooms.*.members.*' => ['string', 'max:64'],
            // Who the identities are, for hosts looking at the rooms later.
            'names' => ['sometimes', 'array', 'max:200'],
            'names.*' => ['string', 'max:100'],
        ]);
        abort_if($data['open'] && count($data['rooms']) < 1, 422, 'Make at least one breakout room.');
        $meeting->update(['breakouts' => $data]);
        if ($data['open']) {
            Audit::record($meeting->organization_id, 'meet.breakouts_opened', ['code' => $meeting->code, 'rooms' => count($data['rooms'])]);
        }

        return response()->json(['breakouts' => $meeting->breakouts]);
    }

    /**
     * Where someone should be now: their breakout room while the rooms are open, otherwise the main room, with a
     * token for it when that's not where they are. Proven by the token for the room they're in; hosts may visit any
     * breakout room (room = its number) or come back (room = 0).
     */
    public function placement(Request $request, Meeting $meeting): JsonResponse
    {
        $holder = LiveKit::holder($request->bearerToken());
        abort_unless($holder && Str::before($holder['room'], '~') === $meeting->code, 403);
        $identity = $holder['identity'];
        $user = str_starts_with($identity, 'user-') ? User::find((int) substr($identity, 5)) : null;
        $host = $user && $meeting->isHost($user) && Meetings::member($meeting->organization, $user);
        abort_if(Meetings::removed($meeting, $identity) || ($user && $meeting->organization->suspends($user)), 403);
        $rooms = $meeting->breakouts['rooms'] ?? [];
        $open = ! empty($meeting->breakouts['open']);

        $index = $meeting->breakoutOf($identity);
        if ($host && $request->has('room')) {
            $wanted = (int) $request->query('room');
            $index = $wanted >= 1 && $open && isset($rooms[$wanted - 1]) ? $wanted - 1 : null;
        } elseif ($host && $open && str_contains($holder['room'], '~')) {
            // A visiting host stays where they went while the rooms are open.
            $visiting = (int) Str::after($holder['room'], '~') - 1;
            $index = isset($rooms[$visiting]) ? $visiting : null;
        }
        $target = $meeting->roomName($index);
        $response = [
            'open' => $open,
            'room' => $index === null ? null : ['number' => $index + 1, 'name' => $rooms[$index]['name']],
            'rooms' => $host ? collect($rooms)->map(fn ($room, $at) => ['number' => $at + 1, 'name' => $room['name']])->values() : [],
        ];
        if ($target !== $holder['room']) {
            Meetings::makeRoom($target, $identity);
            // The name the server gave them on the way in, never one the browser sends.
            $response['token'] = LiveKit::token($target, $identity, $holder['name'], ['host' => $host, 'user_id' => $user?->id, 'guest' => ! $host && (! $user || ! Meetings::member($meeting->organization, $user))]);
            $response['url'] = LiveKit::url();
        }

        return response()->json($response);
    }

    /** For hosts: take someone out of the meeting. */
    public function remove(Request $request, Meeting $meeting, string $identity): JsonResponse
    {
        $this->host($request, $meeting);
        Meetings::remove($meeting, $identity);
        Audit::record($meeting->organization_id, 'meet.participant_removed', ['code' => $meeting->code, 'identity' => $identity]);

        return response()->json(['ok' => true]);
    }

    /** For hosts: end the meeting for everyone. */
    public function end(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);
        Meetings::close($meeting);

        return response()->json(['ok' => true]);
    }

    /** For hosts: who came, when, and for how long. */
    public function attendance(Request $request, Meeting $meeting): JsonResponse
    {
        $this->host($request, $meeting);

        return response()->json(['attendance' => $meeting->attendances()->orderBy('joined_at')->get(['name', 'identity', 'joined_at', 'left_at'])]);
    }

    /** People in the call learn straight away whether they're now a host (their controls follow their metadata). */
    private function syncHosts(Meeting $meeting): void
    {
        try {
            foreach (LiveKit::rooms('ListParticipants', ['room' => $meeting->code])['participants'] ?? [] as $participant) {
                $metadata = json_decode($participant['metadata'] ?? '{}', true) ?: [];
                $host = isset($metadata['user_id']) && $meeting->isHost(User::find($metadata['user_id']));
                if (($metadata['host'] ?? false) !== $host) {
                    LiveKit::rooms('UpdateParticipant', ['room' => $meeting->code, 'identity' => $participant['identity'], 'metadata' => json_encode([...$metadata, 'host' => $host])]);
                }
            }
        } catch (\Exception) {
            // Nobody in the call, or the media server unreachable: they'll get it when they join.
        }
    }

    private function muteAudio(Meeting $meeting, callable $who): void
    {
        foreach (LiveKit::rooms('ListParticipants', ['room' => $meeting->code])['participants'] ?? [] as $participant) {
            if (! $who($participant)) {
                continue;
            }
            foreach ($participant['tracks'] ?? [] as $track) {
                // Microphones only, not the sound of a shared screen.
                if (($track['type'] ?? null) === 'AUDIO' && ($track['source'] ?? 'MICROPHONE') === 'MICROPHONE' && empty($track['muted'])) {
                    LiveKit::rooms('MutePublishedTrack', ['room' => $meeting->code, 'identity' => $participant['identity'], 'track_sid' => $track['sid'], 'muted' => true]);
                }
            }
        }
    }

    private function host(Request $request, Meeting $meeting): void
    {
        abort_unless($request->user() && $meeting->isHost($request->user()) && Meetings::member($meeting->organization, $request->user()), 403, 'Only the meeting’s hosts can do that.');
    }
}
