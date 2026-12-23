<?php

namespace App\Support\Calendar;

use App\Models\Calendar;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Models\User;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Support\Collection;
use Sabre\VObject\Recur\RRuleIterator;
use Throwable;

/**
 * The occurrences of events in a range of time: single events, every occurrence of repeating ones
 * (in the event's own time zone, so 9:00 stays 9:00 across daylight saving), and changed occurrences
 * in place of the ones they replace.
 */
class Occurrences
{
    /** Never more than this many occurrences of one series in a range: a daily series over a year is 366. */
    private const MAX_PER_SERIES = 1500;

    /**
     * What someone sees in a range: the calendars they have (with what each lets them see), and the events
     * they're a guest of, in their primary calendar's colour.
     *
     * @param  Collection<int, Calendar>  $calendars  with a `role` attribute each
     * @return array<int, array> sorted by start
     */
    public static function between(Collection $calendars, CarbonImmutable $from, CarbonImmutable $to, ?User $viewer = null, ?Calendar $primary = null): array
    {
        $byId = $calendars->keyBy('id');
        $inRange = fn ($query) => $query->where('starts_at', '<', $to)
            ->where(fn ($range) => $range
                ->where(fn ($single) => $single->whereNull('rrule')->where('ends_at', '>', $from))
                ->orWhere(fn ($series) => $series->whereNotNull('rrule')->where(fn ($ends) => $ends->whereNull('until_at')->orWhere('until_at', '>', $from))));

        $events = $inRange(CalendarEvent::whereIn('calendar_id', $byId->keys()))->withCount('attendees')->get();
        $attended = collect();
        if ($viewer && $primary) {
            $attended = $inRange(CalendarEvent::whereNotIn('calendar_id', $byId->keys())->whereHas('attendees', fn ($guest) => $guest->where('user_id', $viewer->id)))
                ->withCount('attendees')->with(['attendees' => fn ($guest) => $guest->where('user_id', $viewer->id)])->get();
        }
        $answers = $viewer
            ? CalendarAttendee::whereIn('event_id', $events->pluck('id'))->where('user_id', $viewer->id)->pluck('response', 'event_id')
            : collect();

        // Occurrences that were changed (they show as their own events) or cancelled.
        $replaced = CalendarEvent::whereIn('series_id', $events->concat($attended)->whereNotNull('rrule')->pluck('id'))->get(['series_id', 'original_start'])
            ->groupBy('series_id')->map(fn ($overrides) => $overrides->map(fn ($override) => $override->original_start->getTimestamp())->flip());

        $occurrences = [];
        $add = function (CalendarEvent $event, Calendar $calendar, string $role, ?string $response) use (&$occurrences, $replaced, $from, $to) {
            if ($event->status === 'cancelled' || $response === 'declined' && $role === 'guest' || ($role === 'free_busy' && ! $event->busy)) {
                return;
            }
            if ($event->rrule === null) {
                $occurrences[] = self::present($event, $calendar, $event->starts_at, $event->ends_at, $event->original_start, $role, $response);

                return;
            }
            $skip = $replaced[$event->id] ?? collect();
            $excluded = collect($event->exdates ?? [])->map(fn ($date) => CarbonImmutable::parse($date)->getTimestamp())->flip();
            foreach (self::starts($event, $from, $to) as $start) {
                if (! $skip->has($start->getTimestamp()) && ! $excluded->has($start->getTimestamp())) {
                    $occurrences[] = self::present($event, $calendar, $start, $start->add($event->starts_at->diff($event->ends_at)), $start, $role, $response);
                }
            }
        };
        foreach ($events as $event) {
            $calendar = $byId[$event->calendar_id];
            $add($event, $calendar, (string) ($calendar->getAttribute('role') ?? 'owner'), $answers[$event->id] ?? null);
        }
        foreach ($attended as $event) {
            $add($event, $primary, 'guest', $event->attendees->first()?->response);
        }
        usort($occurrences, fn ($a, $b) => [$a['start'], $a['end']] <=> [$b['start'], $b['end']]);

        return $occurrences;
    }

    /**
     * The starts (UTC) of a series' occurrences that overlap the range.
     *
     * @return iterable<int, CarbonImmutable>
     */
    public static function starts(CalendarEvent $event, CarbonImmutable $from, CarbonImmutable $to): iterable
    {
        $zone = new DateTimeZone($event->all_day ? 'UTC' : $event->timezone);
        $first = DateTimeImmutable::createFromInterface($event->starts_at)->setTimezone($zone);
        $length = $event->ends_at->getTimestamp() - $event->starts_at->getTimestamp();
        try {
            $iterator = new RRuleIterator($event->rrule, $first);
            $iterator->fastForward($from->subSeconds($length)->addSecond()->setTimezone($zone)->toDateTimeImmutable());
        } catch (Throwable) {
            return;
        }
        for ($n = 0; $iterator->valid() && $n < self::MAX_PER_SERIES; $n++, $iterator->next()) {
            $start = CarbonImmutable::instance($iterator->current())->utc();
            if ($start >= $to) {
                break;
            }
            yield $start;
        }
    }

    /** When a series ends (its last occurrence's end), or null when it goes on for ever. */
    public static function seriesEnd(CalendarEvent $event): ?CarbonImmutable
    {
        if (! preg_match('/(?:^|;)(UNTIL|COUNT)=/i', (string) $event->rrule)) {
            return null;
        }
        $last = null;
        foreach (self::starts($event, $event->starts_at, CarbonImmutable::create(9999)) as $start) {
            $last = $start;
        }

        return $last ? $last->add($event->starts_at->diff($event->ends_at)) : $event->ends_at;
    }

    public static function present(CalendarEvent $event, Calendar $calendar, CarbonImmutable $start, CarbonImmutable $end, ?CarbonImmutable $original, string $role = 'owner', ?string $response = null): array
    {
        // Free/busy viewers, and anyone who can't change the calendar looking at a private event, see only "Busy".
        $hidden = $role === 'free_busy' || ($event->visibility === 'private' && ! in_array($role, ['owner', 'writer'], true) && $role !== 'guest');

        return [
            'id' => $event->id,
            // An occurrence of a series is the series and which occurrence it is.
            'key' => $original ? $event->id.'@'.$original->getTimestamp() : $event->id,
            'calendar_id' => $calendar->id,
            'title' => $hidden ? 'Busy' : $event->title,
            'location' => $hidden ? null : $event->location,
            'meeting_code' => $hidden ? null : $event->meeting_code,
            'hidden' => $hidden,
            // owner, writer, reader, free_busy, or guest (an event of someone else's you're invited to)
            'role' => $role,
            'response' => $response,
            'start' => $start->toIso8601ZuluString(),
            'end' => $end->toIso8601ZuluString(),
            'all_day' => $event->all_day,
            'timezone' => $event->timezone,
            'color' => $event->color ?? $calendar->pivot?->color ?? $calendar->color,
            'status' => $event->status,
            'busy' => $event->busy,
            // A repeating event's occurrence: its series, and which occurrence it is (for "this event" or "all events").
            'recurring' => $event->rrule !== null || $event->series_id !== null,
            'series_id' => $event->series_id ?? ($event->rrule ? $event->id : null),
            'original_start' => $original?->toIso8601ZuluString(),
            'guests' => $event->attendees_count ?? 0,
            'kind' => $event->kind ?? 'event',
            'auto_decline' => (bool) $event->auto_decline,
            'reminders' => $hidden || $role === 'reader' || $role === 'free_busy' ? [] : ($event->reminders ?? []),
        ];
    }
}
