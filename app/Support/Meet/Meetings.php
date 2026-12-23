<?php

namespace App\Support\Meet;

use App\Models\Meeting;
use App\Models\Organization;
use App\Models\User;
use App\Support\Auth\Security;
use App\Support\Demo;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/** Meetings: making one, and who may come in straight away, who knocks, and who can't. */
class Meetings
{
    public const JOIN = 'join';

    public const KNOCK = 'knock';

    public const REFUSED = 'refused';

    /** A new meeting with a code to join by (abc-defg-hij). */
    public static function create(User $user, ?string $title = null): Meeting
    {
        do {
            $letters = Str::lower(Str::random(40));
            $letters = preg_replace('/[^a-z]/', '', $letters);
            $code = strlen($letters) >= 10 ? substr($letters, 0, 3).'-'.substr($letters, 3, 4).'-'.substr($letters, 7, 3) : null;
        } while (! $code || Meeting::where('code', $code)->exists());

        return Meeting::create([
            'organization_id' => $user->current_organization_id,
            'created_by' => $user->id,
            'code' => $code,
            'title' => $title,
        ]);
    }

    /** "abc-defg-hij", "abcdefghij" or a link ending in one: the code, if it looks like one. */
    public static function codeFrom(string $text): ?string
    {
        $letters = strtolower((string) preg_replace('/[^a-z]/i', '', (string) Str::afterLast(trim($text), '/')));

        return strlen($letters) === 10 ? substr($letters, 0, 3).'-'.substr($letters, 3, 4).'-'.substr($letters, 7, 3) : null;
    }

    /**
     * What happens when someone opens a meeting: hosts and (with quick access) the organization's members join,
     * anyone else asks to join if the organization lets outsiders in; nobody new gets into a locked meeting.
     *
     * @return array{0: string, 1: ?string} the decision and, when refused, why
     */
    public static function decide(Meeting $meeting, ?User $user): array
    {
        $member = $user && self::member($meeting->organization, $user);
        if ($member && $meeting->isHost($user)) {
            return [self::JOIN, null];
        }
        if ($meeting->locked) {
            return [self::REFUSED, 'The hosts have locked this meeting. Nobody new can join.'];
        }
        if ($member) {
            // Taken out by a host: back in only when a host says so.
            return [$meeting->quick_access && ! self::removed($meeting, "user-{$user->id}") ? self::JOIN : self::KNOCK, null];
        }
        if (! Security::get($meeting->organization, 'meet_external')) {
            return [self::REFUSED, "{$meeting->organization->name} only lets its own people into meetings."];
        }

        return [self::KNOCK, null];
    }

    /** Take someone out, breakout rooms included; they can ask to come back. */
    public static function remove(Meeting $meeting, string $identity): void
    {
        Cache::put(self::removedKey($meeting, $identity), true, now()->addHours(6));
        LiveKit::rooms('RemoveParticipant', ['room' => $meeting->roomName($meeting->breakoutOf($identity)), 'identity' => $identity]);
    }

    public static function removed(Meeting $meeting, string $identity): bool
    {
        return Cache::has(self::removedKey($meeting, $identity));
    }

    private static function removedKey(Meeting $meeting, string $identity): string
    {
        return "meet.removed.{$meeting->id}.{$identity}";
    }

    public static function member(Organization $organization, User $user): bool
    {
        return $organization->hasActiveMember($user);
    }

    /** The join token for someone let in: as themselves, or as a guest by the name they gave. */
    public static function token(Meeting $meeting, string $identity, string $name, bool $host, ?User $user = null): string
    {
        abort_if(Demo::meetingsFull($meeting), 503, 'As many meetings are going on in the demo as it can carry. Try again in a few minutes.');
        self::makeRoom($meeting->code, $identity);
        Cache::forget(self::removedKey($meeting, $identity));
        $meeting->forceFill(['last_used_at' => now()])->save();
        self::startSession($meeting);

        return LiveKit::token($meeting->code, $identity, $name, ['host' => $host, 'user_id' => $user?->id, 'guest' => $user === null || ! self::member($meeting->organization, $user)]);
    }

    /** With a limit on people (the demo), the media server is told before anyone comes in; it turns away whoever is over it. */
    public static function makeRoom(string $room, string $identity): void
    {
        $people = Demo::meetingPeople();
        if ($people !== null) {
            // Someone coming back after a reload may still be listed as in it.
            $others = collect(LiveKit::rooms('ListParticipants', ['room' => $room])['participants'] ?? [])->where('identity', '!=', $identity)->count();
            abort_if($others >= $people, 403, "In the demo, up to {$people} people can be in a meeting, and this one is full.");
            LiveKit::rooms('CreateRoom', ['name' => $room, 'max_participants' => $people]);
        }
    }

    /** With a time limit (the demo), the first one in starts the clock; after the limit, a new session. */
    private static function startSession(Meeting $meeting): void
    {
        $minutes = Demo::meetingMinutes();
        if ($minutes !== null && ($meeting->session_started_at === null || $meeting->session_started_at->addMinutes($minutes)->isPast())) {
            $meeting->forceFill(['session_started_at' => now()])->save();
        }
    }

    /** When the running session ends because of the demo's time limit; null without a limit. */
    public static function endsAt(Meeting $meeting): ?CarbonImmutable
    {
        $minutes = Demo::meetingMinutes();

        return $minutes !== null && $meeting->session_started_at ? $meeting->session_started_at->toImmutable()->addMinutes($minutes) : null;
    }

    /** Everyone out: the meeting and its breakout rooms close, and nobody is left waiting at the door. */
    public static function close(Meeting $meeting): void
    {
        foreach (array_keys($meeting->breakouts['rooms'] ?? []) as $index) {
            LiveKit::rooms('DeleteRoom', ['room' => $meeting->roomName($index)]);
        }
        LiveKit::rooms('DeleteRoom', ['room' => $meeting->code]);
        $meeting->knocks()->where('status', 'pending')->update(['status' => 'denied']);
        $meeting->forceFill([
            'session_started_at' => null,
            'breakouts' => $meeting->breakouts ? [...$meeting->breakouts, 'open' => false] : null,
        ])->save();
    }
}
