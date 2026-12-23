<?php

namespace App\Http\Controllers\Calendar;

use App\Http\Controllers\Controller;
use App\Models\Calendar;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Calendar\CalendarSettings;
use App\Support\Calendar\EventWriter;
use App\Support\Calendar\Invitations;
use App\Support\Calendar\Occurrences;
use App\Support\Calendar\Rooms;
use App\Support\Meet\Meetings;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** Calendar: the page, the events in a range, and creating, changing and deleting events and calendars. */
class CalendarController extends Controller
{
    /** Working locations: at home, at the office, somewhere else, or not working (for a day). */
    private const LOCATIONS = ['home', 'office', 'other', 'none'];

    public function index(Request $request): Response
    {
        abort_unless($request->user()->currentOrganization, 409, 'Join or create an organization to use Calendar.');

        return Inertia::render('calendar/index', [
            'calendars' => Calendars::visibleTo($request->user())->map(fn (Calendar $calendar) => $this->calendar($calendar, $request))->values(),
            'colors' => Calendars::COLORS,
            'settings' => CalendarSettings::for($request->user()),
        ]);
    }

    /** The occurrences in a range (at most about 3 months), across the calendars asked for. */
    public function events(Request $request): JsonResponse
    {
        $data = $request->validate([
            'start' => ['required', 'date'],
            'end' => ['required', 'date', 'after:start'],
            'calendars' => ['sometimes', 'array'],
            'calendars.*' => ['string'],
        ]);
        $from = CarbonImmutable::parse($data['start'])->utc();
        $to = CarbonImmutable::parse($data['end'])->utc();
        abort_if($from->diffInDays($to) > 100, 422, 'Ask for at most 100 days at a time.');
        $calendars = Calendars::visibleTo($request->user());
        if (isset($data['calendars'])) {
            $calendars = $calendars->whereIn('id', $data['calendars']);
        }

        return response()->json(['events' => Occurrences::between($calendars->values(), $from, $to, $request->user(), Calendars::primary($request->user()))]);
    }

    public function show(Request $request, CalendarEvent $event): JsonResponse
    {
        $role = $this->role($request, $event->calendar);
        $guest = $event->attendees()->where('user_id', $request->user()->id)->exists() || $event->series?->attendees()->where('user_id', $request->user()->id)->exists();
        // Being invited shows you the event, whatever the calendar otherwise lets you see.
        if ($guest && ! in_array($role, ['owner', 'writer'], true)) {
            $role = 'guest';
        }
        abort_unless($role, 404);
        $series = $event->series ?? $event;
        // Only "Busy" for free/busy viewers, and for a private event to anyone who can't change the calendar.
        if ($role === 'free_busy' || ($event->visibility === 'private' && $role === 'reader')) {
            return response()->json([
                'id' => $event->id, 'calendar_id' => $event->calendar_id, 'title' => 'Busy', 'description' => null, 'location' => null,
                'all_day' => $event->all_day, 'timezone' => $event->timezone, 'color' => null, 'status' => $event->status, 'busy' => true,
                'visibility' => 'private', 'reminders' => null, 'series_id' => $event->series_id, 'rrule' => null,
                'start' => $event->starts_at->toIso8601ZuluString(), 'end' => $event->ends_at->toIso8601ZuluString(),
                'can_edit' => false, 'hidden' => true, 'attendees' => [], 'my_response' => null,
            ]);
        }

        return response()->json([
            ...$event->only('id', 'calendar_id', 'title', 'description', 'location', 'all_day', 'timezone', 'color', 'status', 'busy', 'visibility', 'reminders', 'series_id', 'kind', 'auto_decline', 'decline_message'),
            'start' => $event->starts_at->toIso8601ZuluString(),
            'end' => $event->ends_at->toIso8601ZuluString(),
            'rrule' => $series->rrule,
            'can_edit' => in_array($role, ['owner', 'writer'], true),
            'hidden' => false,
            'organizer' => $event->organizer_id ? User::find($event->organizer_id)?->only('name', 'email') : null,
            'attendees' => $event->attendees()->orderByDesc('organizer')->orderBy('email')->get(['email', 'name', 'response', 'optional', 'organizer']),
            'my_response' => $event->attendees()->where('user_id', $request->user()->id)->where('organizer', false)->value('response'),
            'rooms' => $event->resources()->orderBy('name')->get()->map(fn ($room) => [...$room->only('id', 'name', 'capacity', 'building'), 'response' => $room->pivot->response]),
            'meeting_code' => $event->meeting_code,
        ]);
    }

    public function store(Request $request, EventWriter $writer, Invitations $invitations): JsonResponse
    {
        $data = $request->validate([...$this->rules(), 'calendar_id' => ['required', 'string'], 'start' => ['required', 'date'], 'end' => ['required', 'date']]);
        $calendar = Calendar::findOrFail($data['calendar_id']);
        abort_unless(Calendars::canEdit($request->user(), $calendar), 403);
        if (! empty($data['meet'])) {
            $data['meeting_code'] = Meetings::create($request->user(), $data['title'] ?? null)->code;
        }
        $event = $writer->create($calendar, $request->user(), $data);
        if (! empty($data['rooms'])) {
            Rooms::sync($event, $data['rooms']);
        }
        if (! empty($data['guests'])) {
            $invitations->send($event);
        }

        return response()->json(['id' => $event->id], 201);
    }

    public function update(Request $request, CalendarEvent $event, EventWriter $writer, Invitations $invitations): JsonResponse
    {
        abort_unless(Calendars::canEdit($request->user(), $event->calendar), 403);
        $data = $request->validate([
            ...$this->rules(),
            'scope' => ['sometimes', Rule::in(['this', 'following', 'all'])],
            'occurrence' => ['nullable', 'date'],
            'calendar_id' => ['sometimes', 'string'],
        ]);
        // Moving to another calendar of yours (only the whole event or series).
        if (isset($data['calendar_id']) && $data['calendar_id'] !== $event->calendar_id) {
            $target = Calendar::findOrFail($data['calendar_id']);
            abort_unless(Calendars::canEdit($request->user(), $target), 403);
            ($event->series ?? $event)->update(['calendar_id' => $target->id]);
            ($event->series ?? $event)->overrides()->update(['calendar_id' => $target->id]);
        }
        $before = ($event->series ?? $event)->attendees()->where('organizer', false)->pluck('email')->all();
        // Video conferencing added (a meeting of its own) or taken off.
        if (array_key_exists('meet', $data)) {
            $existing = ($event->series ?? $event)->meeting_code ?? $event->meeting_code;
            $data['meeting_code'] = $data['meet'] ? ($existing ?? Meetings::create($request->user(), $data['title'] ?? $event->title)->code) : null;
        }
        $saved = $writer->update($event, $data, $data['scope'] ?? 'all', isset($data['occurrence']) ? CarbonImmutable::parse($data['occurrence'])->utc() : null);
        // Rooms chosen again, or the same rooms at a new time: each checks it's still free.
        if (array_key_exists('rooms', $data)) {
            Rooms::sync($saved, $data['rooms'] ?? []);
        }
        if (array_intersect(array_keys($data), ['start', 'end', 'all_day', 'rrule'])) {
            Rooms::recheck($saved->fresh());
        }

        // Guests hear about changes to when, where or what; new guests get an invitation.
        $series = ($saved->series ?? $saved)->fresh();
        if ($series->organizer_id) {
            $changed = array_intersect(array_keys($data), ['title', 'start', 'end', 'all_day', 'rrule', 'location', 'description', 'meet']);
            $added = array_values(array_diff($series->attendees()->where('organizer', false)->pluck('email')->all(), $before));
            if ($changed && $before) {
                $invitations->send($series, 'REQUEST', null, true);
            } elseif ($added) {
                $invitations->send($series, 'REQUEST', $added);
            }
        }

        return response()->json(['id' => $saved->id]);
    }

    public function destroy(Request $request, CalendarEvent $event, EventWriter $writer, Invitations $invitations): JsonResponse
    {
        abort_unless(Calendars::canEdit($request->user(), $event->calendar), 403);
        $data = $request->validate(['scope' => ['sometimes', Rule::in(['this', 'following', 'all'])], 'occurrence' => ['nullable', 'date']]);
        // Calling off a whole event tells its guests.
        $series = $event->series ?? $event;
        if (($data['scope'] ?? 'all') === 'all' && $series->organizer_id && $series->attendees()->where('organizer', false)->exists()) {
            $invitations->send($series, 'CANCEL');
        }
        $writer->delete($event, $data['scope'] ?? 'all', isset($data['occurrence']) ? CarbonImmutable::parse($data['occurrence'])->utc() : null);

        return response()->json(['ok' => true]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $data = $request->validate([
            'timezone' => ['nullable', 'timezone:all'],
            'working_hours' => ['nullable', 'array'],
            'working_hours.days' => ['required_with:working_hours', 'array'],
            'working_hours.days.*' => ['integer', 'between:1,7'],
            'working_hours.start' => ['required_with:working_hours', 'date_format:H:i'],
            'working_hours.end' => ['required_with:working_hours', 'date_format:H:i', 'after:working_hours.start'],
            'working_locations' => ['sometimes', 'array'],
            'working_locations.*' => ['array'],
            'working_locations.*.type' => ['required', Rule::in(self::LOCATIONS)],
            'working_locations.*.label' => ['nullable', 'string', 'max:100'],
            'default_reminders' => ['present', 'array', 'max:5'],
            'default_reminders.*.minutes' => ['required', 'integer', 'min:0', 'max:40320'],
            'default_reminders.*.method' => ['required', Rule::in(['popup', 'email'])],
        ]);
        // Left out, the usual places stay as they were.
        $data['working_locations'] = array_key_exists('working_locations', $data)
            ? collect($data['working_locations'])->only(['1', '2', '3', '4', '5', '6', '7'])->filter(fn ($location) => $location['type'] !== 'none')->all()
            : (array) CalendarSettings::for($request->user())['working_locations'];
        CalendarSettings::save($request->user(), $data);

        return response()->json(CalendarSettings::for($request->user()));
    }

    /** Where you work on the days shown: your usual place per weekday, or what you set for the day. */
    public function workingLocations(Request $request): JsonResponse
    {
        $data = $request->validate(['start' => ['required', 'date_format:Y-m-d'], 'end' => ['required', 'date_format:Y-m-d', 'after_or_equal:start']]);
        $from = CarbonImmutable::parse($data['start']);
        $to = CarbonImmutable::parse($data['end']);
        abort_if($from->diffInDays($to) > 62, 422, 'Ask for at most two months at a time.');

        return response()->json(['locations' => CalendarSettings::locations($request->user(), $from, $to)]);
    }

    /** Work somewhere else on one day; "usual" goes back to the weekday's place. */
    public function setWorkingLocation(Request $request, string $date): JsonResponse
    {
        abort_unless(preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) && checkdate((int) substr($date, 5, 2), (int) substr($date, 8, 2), (int) substr($date, 0, 4)), 404);
        $data = $request->validate(['type' => ['required', Rule::in([...self::LOCATIONS, 'usual'])], 'label' => ['nullable', 'string', 'max:100']]);
        $user = $request->user();
        $key = ['organization_id' => $user->current_organization_id, 'user_id' => $user->id, 'date' => $date];
        if ($data['type'] === 'usual') {
            DB::table('calendar_working_locations')->where($key)->delete();
        } else {
            DB::table('calendar_working_locations')->updateOrInsert($key, ['type' => $data['type'], 'label' => $data['type'] === 'other' ? ($data['label'] ?? null) : null, 'updated_at' => now(), 'created_at' => now()]);
        }
        $day = CarbonImmutable::parse($date);

        return response()->json(['locations' => CalendarSettings::locations($user, $day, $day)]);
    }

    /** Pop-up reminders due in a range, for the browser to show (on any page). */
    public function reminders(Request $request): JsonResponse
    {
        $from = CarbonImmutable::now()->utc();
        $to = $from->addDay();
        $user = $request->user();
        if (! $user->currentOrganization) {
            return response()->json(['reminders' => []]);
        }
        $calendars = Calendars::visibleTo($user)->where('role', 'owner')->values();
        $due = [];
        foreach (Occurrences::between($calendars, $from, $to->addWeek(), $user, Calendars::primary($user)) as $occurrence) {
            if (($occurrence['response'] ?? null) === 'declined') {
                continue;
            }
            foreach ($occurrence['reminders'] as $reminder) {
                $at = CarbonImmutable::parse($occurrence['start'])->subMinutes($reminder['minutes']);
                if ($reminder['method'] === 'popup' && $at->greaterThanOrEqualTo($from->subMinute()) && $at->lessThan($to)) {
                    $due[] = ['key' => $occurrence['key'].':'.$reminder['minutes'], 'title' => $occurrence['title'], 'start' => $occurrence['start'], 'at' => $at->toIso8601ZuluString(), 'location' => $occurrence['location'], 'meeting_code' => $occurrence['meeting_code'] ?? null];
                }
            }
        }

        return response()->json(['reminders' => $due]);
    }

    /** A guest's answer: yes, no or maybe, for the whole series when it repeats. */
    public function respond(Request $request, CalendarEvent $event, Invitations $invitations): JsonResponse
    {
        $response = $request->validate(['response' => ['required', Rule::in(['accepted', 'declined', 'tentative'])]])['response'];
        $series = $event->series ?? $event;
        $updated = CalendarAttendee::whereIn('event_id', [$series->id, ...$series->overrides()->pluck('id')])
            ->where('user_id', $request->user()->id)->where('organizer', false)->update(['response' => $response]);
        abort_if($updated === 0, 404);
        // An invitation from elsewhere: the organizer gets the answer by email.
        $invitations->reply($series, $request->user());

        return response()->json(['response' => $response]);
    }

    public function storeCalendar(Request $request): JsonResponse
    {
        $data = $request->validate($this->calendarRules());
        $calendar = Calendar::create([...$data, 'organization_id' => $request->user()->current_organization_id, 'user_id' => $request->user()->id, 'is_primary' => false]);

        return response()->json($this->calendar($calendar, $request), 201);
    }

    public function updateCalendar(Request $request, Calendar $calendar): JsonResponse
    {
        abort_unless($calendar->user_id === $request->user()->id, 404);
        $calendar->update($request->validate($this->calendarRules(partial: true)));

        return response()->json($this->calendar($calendar, $request));
    }

    public function destroyCalendar(Request $request, Calendar $calendar): JsonResponse
    {
        abort_unless($calendar->user_id === $request->user()->id, 404);
        abort_if($calendar->is_primary, 422, 'Your primary calendar can’t be deleted.');
        $calendar->delete();

        return response()->json(['ok' => true]);
    }

    private function rules(): array
    {
        return [
            'title' => ['nullable', 'string', 'max:1024'],
            'description' => ['nullable', 'string', 'max:20000'],
            'location' => ['nullable', 'string', 'max:1024'],
            'all_day' => ['sometimes', 'boolean'],
            'start' => ['sometimes', 'date'],
            'end' => ['sometimes', 'date'],
            'timezone' => ['sometimes', 'timezone:all'],
            'rrule' => ['nullable', 'string', 'max:500'],
            'color' => ['nullable', 'regex:/^#[0-9a-f]{6}$/i'],
            'busy' => ['sometimes', 'boolean'],
            'visibility' => ['sometimes', Rule::in(['default', 'public', 'private'])],
            'status' => ['sometimes', Rule::in(['confirmed', 'tentative'])],
            'reminders' => ['nullable', 'array', 'max:5'],
            'reminders.*.minutes' => ['required', 'integer', 'min:0', 'max:40320'],
            'reminders.*.method' => ['required', Rule::in(['popup', 'email'])],
            'kind' => ['sometimes', Rule::in(['event', 'out_of_office', 'focus_time'])],
            'auto_decline' => ['sometimes', 'boolean'],
            'decline_message' => ['nullable', 'string', 'max:500'],
            // "Add MegaWerk Meet video conferencing".
            'meet' => ['sometimes', 'boolean'],
            'rooms' => ['sometimes', 'nullable', 'array', 'max:10'],
            'rooms.*' => ['string', 'size:26'],
            'guests' => ['sometimes', 'nullable', 'array', 'max:200'],
            'guests.*.email' => ['required', 'email', 'max:255'],
            'guests.*.name' => ['nullable', 'string', 'max:255'],
            'guests.*.optional' => ['sometimes', 'boolean'],
        ];
    }

    private function calendarRules(bool $partial = false): array
    {
        $required = $partial ? 'sometimes' : 'required';

        return [
            'name' => [$required, 'string', 'max:255'],
            'color' => ['sometimes', 'regex:/^#[0-9a-f]{6}$/i'],
            'description' => ['nullable', 'string', 'max:2000'],
            'timezone' => ['sometimes', 'timezone:all'],
        ];
    }

    private function calendar(Calendar $calendar, Request $request): array
    {
        return [
            ...$calendar->only('id', 'name', 'description', 'timezone', 'is_primary'),
            'source' => $calendar->user_id === $request->user()->id && $calendar->source_url !== null,
            'color' => $calendar->pivot?->color ?? $calendar->color,
            'role' => Calendars::role($request->user(), $calendar),
            'owner' => $calendar->owner?->name,
        ];
    }

    private function role(Request $request, Calendar $calendar): ?string
    {
        return $calendar->organization_id === $request->user()->current_organization_id ? Calendars::role($request->user(), $calendar) : null;
    }
}
