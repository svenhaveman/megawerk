<?php

namespace App\Http\Controllers\Calendar;

use App\Http\Controllers\Controller;
use App\Models\Calendar;
use App\Models\CalendarResource;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Calendar\CalendarSettings;
use App\Support\Calendar\EventWriter;
use App\Support\Calendar\Occurrences;
use App\Support\Calendar\Rooms;
use App\Support\Contacts\Contacts;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Validation\Rule;

/** Sharing calendars, colleagues' calendars in your list, and when people are busy. */
class CalendarSharingController extends Controller
{
    /** Colleagues, to invite, share with, or add their calendar: name, address and their primary calendar. */
    public function people(Request $request): JsonResponse
    {
        $organization = $request->user()->currentOrganization;
        abort_unless($organization, 409);
        $like = '%'.mb_strtolower(str_replace(['!', '%', '_'], ['!!', '!%', '!_'], trim((string) $request->query('q', '')))).'%';
        $people = $organization->members()->whereKeyNot($request->user()->id)
            ->where(fn ($match) => $match->whereRaw("lower(users.name) like ? escape '!'", [$like])->orWhereRaw("lower(users.email) like ? escape '!'", [$like]))
            ->orderBy('users.name')->limit(20)->get()
            ->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => EventWriter::addressOf($user),
                'calendar_id' => Calendar::where('organization_id', $organization->id)->where('user_id', $user->id)->where('is_primary', true)->value('id'),
            ]);

        // Guests can be anyone: people from your contacts come after colleagues.
        if ($request->boolean('contacts')) {
            $people = $people->concat(collect(Contacts::search($request->user(), (string) $request->query('q', '')))
                ->reject(fn ($person) => $people->contains('email', $person['email']))
                ->map(fn ($person) => [...$person, 'id' => null, 'calendar_id' => null]))->values();
        }

        return response()->json(['people' => $people]);
    }

    /** Add a colleague's calendar to your list, with what the organization (or they) let you see. */
    public function subscribe(Request $request): JsonResponse
    {
        $user = $request->user();
        $id = $request->validate(['user_id' => ['required', 'integer']])['user_id'];
        $colleague = $user->currentOrganization->members()->whereKey($id)->firstOrFail();
        $calendar = Calendars::primary($colleague->setRelation('currentOrganization', $user->currentOrganization)->forceFill(['current_organization_id' => $user->current_organization_id]));
        abort_unless($calendar->org_access || $calendar->members()->whereKey($user->id)->exists(), 403, $colleague->name.' doesn’t share their calendar.');
        $calendar->members()->syncWithoutDetaching([$user->id => ['role' => $calendar->members()->whereKey($user->id)->value('role') ?? 'org']]);

        return response()->json(['ok' => true], 201);
    }

    public function unsubscribe(Request $request, Calendar $calendar): JsonResponse
    {
        $calendar->members()->detach($request->user()->id);

        return response()->json(['ok' => true]);
    }

    public function sharing(Request $request, Calendar $calendar): JsonResponse
    {
        abort_unless($calendar->user_id === $request->user()->id, 404);

        return response()->json([
            'org_access' => $calendar->org_access,
            'people' => $calendar->members()->wherePivot('role', '!=', 'org')->get()->map(fn (User $user) => [
                'id' => $user->id, 'name' => $user->name, 'email' => EventWriter::addressOf($user), 'role' => $user->pivot->role,
            ]),
        ]);
    }

    /** Who may see or change a calendar: the organization as a whole, and people one by one. */
    public function share(Request $request, Calendar $calendar): JsonResponse
    {
        abort_unless($calendar->user_id === $request->user()->id, 404);
        $data = $request->validate([
            'org_access' => ['nullable', Rule::in(['free_busy', 'reader'])],
            'people' => ['array', 'max:200'],
            'people.*.id' => ['required', 'integer'],
            'people.*.role' => ['required', Rule::in(Calendars::ROLES)],
        ]);
        $calendar->update(['org_access' => $data['org_access'] ?? null]);
        $members = $request->user()->currentOrganization->members()->whereKey(collect($data['people'] ?? [])->pluck('id'))->pluck('users.id')->all();
        $roles = collect($data['people'] ?? [])->whereIn('id', $members)->mapWithKeys(fn ($person) => [$person['id'] => ['role' => $person['role']]]);
        // People no longer shared with keep the calendar in their list only as far as the organization allows.
        $calendar->members()->wherePivot('role', '!=', 'org')->whereNotIn('users.id', $roles->keys())->get()
            ->each(fn (User $user) => $calendar->members()->updateExistingPivot($user->id, ['role' => 'org']));
        $calendar->members()->syncWithoutDetaching($roles->all());

        return $this->sharing($request, $calendar);
    }

    /** Rooms to book for a time: each with whether it's free then (the event being edited doesn't count against itself). */
    public function rooms(Request $request): JsonResponse
    {
        $data = $request->validate(['start' => ['required', 'date'], 'end' => ['required', 'date', 'after:start'], 'event' => ['nullable', 'string']]);
        $organization = $request->user()->currentOrganization;
        abort_unless($organization, 409);
        $rooms = CalendarResource::where('organization_id', $organization->id)->orderBy('building')->orderBy('name')->get();
        $busy = Rooms::busy($rooms->pluck('id')->all(), CarbonImmutable::parse($data['start'])->utc(), CarbonImmutable::parse($data['end'])->utc(), array_filter([$data['event'] ?? null]));

        return response()->json(['rooms' => $rooms->map(fn (CalendarResource $room) => [
            ...$room->only('id', 'name', 'kind', 'capacity', 'building', 'floor', 'features'),
            'free' => empty($busy[$room->id]),
        ])]);
    }

    /**
     * Room calendars to browse: the bookings of rooms in the organization over a range, with the event's title
     * (only "Booked" for a private event).
     */
    public function roomBookings(Request $request): JsonResponse
    {
        $data = $request->validate(['rooms' => ['required', 'array', 'max:20'], 'rooms.*' => ['string'], 'start' => ['required', 'date'], 'end' => ['required', 'date', 'after:start']]);
        $from = CarbonImmutable::parse($data['start'])->utc();
        $to = CarbonImmutable::parse($data['end'])->utc();
        abort_if($from->diffInDays($to) > 100, 422);
        $rooms = CalendarResource::where('organization_id', $request->user()->current_organization_id)->whereIn('id', $data['rooms'])->orderBy('name')->get();
        $busy = Rooms::busy($rooms->pluck('id')->all(), $from, $to);

        return response()->json(['rooms' => $rooms->map(fn (CalendarResource $room) => [
            'id' => $room->id,
            'name' => $room->name,
            'bookings' => collect($busy[$room->id])->map(fn (array $booking) => [
                'start' => $booking['start'], 'end' => $booking['end'], 'title' => $booking['private'] ? 'Booked' : $booking['title'],
            ])->values(),
        ])]);
    }

    /** A room's bookings in a range, to see when it's free. */
    public function roomSchedule(Request $request, CalendarResource $room): JsonResponse
    {
        abort_unless($room->organization_id === $request->user()->current_organization_id, 404);
        $data = $request->validate(['start' => ['required', 'date'], 'end' => ['required', 'date', 'after:start']]);
        $from = CarbonImmutable::parse($data['start'])->utc();
        $to = CarbonImmutable::parse($data['end'])->utc();
        abort_if($from->diffInDays($to) > 31, 422);

        return response()->json(['busy' => collect(Rooms::busy([$room->id], $from, $to)[$room->id])
            ->map(fn (array $booking) => [...Arr::except($booking, 'private'), 'title' => $booking['private'] ? 'Booked' : $booking['title']])->values()]);
    }

    /**
     * When people are busy in a range: their own calendars' busy events and those they've said yes or maybe to.
     * Only for colleagues who share at least free/busy with the organization.
     */
    public function freeBusy(Request $request): JsonResponse
    {
        $data = $request->validate([
            'emails' => ['required', 'array', 'max:50'],
            'emails.*' => ['string', 'max:255'],
            'start' => ['required', 'date'],
            'end' => ['required', 'date', 'after:start'],
            'day' => ['nullable', 'date_format:Y-m-d'],
        ]);
        $from = CarbonImmutable::parse($data['start'])->utc();
        $to = CarbonImmutable::parse($data['end'])->utc();
        abort_if($from->diffInDays($to) > 31, 422);
        $organization = $request->user()->currentOrganization;
        $busy = [];
        $locations = [];
        $day = isset($data['day']) ? CarbonImmutable::parse($data['day']) : null;
        $wanted = array_map('strtolower', $data['emails']);
        foreach ($organization->members()->get() as $member) {
            $email = collect(EventWriter::addressesOf($member))->first(fn ($address) => in_array($address, $wanted, true));
            if (! $email) {
                continue;
            }
            // Everyone has a primary calendar (shared free/busy with the organization) from the start.
            Calendars::primary($member->setRelation('currentOrganization', $organization)->forceFill(['current_organization_id' => $organization->id]));
            $calendars = Calendar::where('organization_id', $organization->id)->where('user_id', $member->id)->get();
            if ($member->id !== $request->user()->id && ! $calendars->firstWhere('is_primary', true)?->org_access) {
                $busy[$email] = null;

                continue;
            }
            // Their own calendars, and what they're a guest of (repeating events included), busy time only.
            $occurrences = Occurrences::between($calendars->each(fn ($calendar) => $calendar->setAttribute('role', 'free_busy')), $from, $to, $member, $calendars->firstWhere('is_primary', true));
            $busy[$email] = collect($occurrences)->where('busy', true)->map(fn ($occurrence) => ['start' => $occurrence['start'], 'end' => $occurrence['end']])->values();
            // Where they work that day, shown to those who may see when they're busy.
            if ($day) {
                $location = CalendarSettings::locations($member, $day, $day)[0] ?? null;
                $locations[$email] = $location ? ['type' => $location['type'], 'label' => $location['label']] : null;
            }
        }

        return response()->json(['busy' => $busy, 'locations' => $locations]);
    }
}
