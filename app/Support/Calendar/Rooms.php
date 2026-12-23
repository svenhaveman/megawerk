<?php

namespace App\Support\Calendar;

use App\Models\CalendarEvent;
use App\Models\CalendarResource;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Booking rooms: a room added to an event accepts when it's free at every time the event happens
 * (the next year of a repeating event), and declines when someone booked it first.
 */
class Rooms
{
    /** How far ahead a repeating event's occurrences are checked against a room's other bookings. */
    private const HORIZON_DAYS = 366;

    /**
     * When rooms are taken in a range: [room id => [{start, end, title, private, event_id}]], declined bookings left out.
     *
     * @param  list<string>  $rooms
     * @param  list<string>  $except  events (and their changed occurrences) not to count, e.g. the one being edited
     */
    public static function busy(array $rooms, CarbonImmutable $from, CarbonImmutable $to, array $except = []): array
    {
        $events = CalendarEvent::whereHas('resources', fn ($room) => $room->whereIn('calendar_resources.id', $rooms)->where('calendar_event_resource.response', 'accepted'))
            ->whereNotIn('id', $except)->where(fn ($other) => $other->whereNull('series_id')->orWhereNotIn('series_id', $except))
            ->where('status', '!=', 'cancelled')->where('starts_at', '<', $to)
            ->where(fn ($range) => $range->where(fn ($single) => $single->whereNull('rrule')->where('ends_at', '>', $from))
                ->orWhere(fn ($series) => $series->whereNotNull('rrule')->where(fn ($ends) => $ends->whereNull('until_at')->orWhere('until_at', '>', $from))))
            ->with(['resources' => fn ($room) => $room->whereIn('calendar_resources.id', $rooms)])->get();
        $replaced = CalendarEvent::whereIn('series_id', $events->whereNotNull('rrule')->pluck('id'))->get(['series_id', 'original_start'])
            ->groupBy('series_id')->map(fn (Collection $overrides) => $overrides->map(fn ($override) => $override->original_start->getTimestamp())->flip());

        $busy = array_fill_keys($rooms, []);
        foreach ($events as $event) {
            $times = $event->rrule === null ? [[$event->starts_at, $event->ends_at]] : self::times($event, $from, $to, $replaced[$event->id] ?? collect());
            foreach ($event->resources->where('pivot.response', 'accepted') as $room) {
                foreach ($times as [$start, $end]) {
                    $busy[$room->id][] = ['start' => $start->toIso8601ZuluString(), 'end' => $end->toIso8601ZuluString(), 'title' => $event->title, 'private' => $event->visibility === 'private', 'event_id' => $event->series_id ?? $event->id];
                }
            }
        }
        foreach ($busy as &$slots) {
            usort($slots, fn ($a, $b) => $a['start'] <=> $b['start']);
        }

        return $busy;
    }

    /** Books rooms for an event: kept ones keep their answer, new ones accept when free and decline when taken. */
    public static function sync(CalendarEvent $event, array $rooms): void
    {
        $event->loadMissing('calendar');
        $valid = CalendarResource::where('organization_id', $event->calendar->organization_id)->whereIn('id', $rooms)->pluck('id')->all();
        $current = $event->resources()->pluck('response', 'calendar_resources.id')->all();
        $event->resources()->detach(array_diff(array_keys($current), $valid));
        $added = array_values(array_diff($valid, array_keys($current)));
        if ($added) {
            $taken = self::conflicts($event, $added);
            $event->resources()->attach(collect($added)->mapWithKeys(fn ($room) => [$room => ['response' => in_array($room, $taken, true) ? 'declined' : 'accepted']])->all());
        }
    }

    /** After an event moves: its rooms check again, and decline when the new time is taken. */
    public static function recheck(CalendarEvent $event): void
    {
        $rooms = $event->resources()->pluck('calendar_resources.id')->all();
        if (! $rooms) {
            return;
        }
        $taken = self::conflicts($event, $rooms);
        foreach ($rooms as $room) {
            $event->resources()->updateExistingPivot($room, ['response' => in_array($room, $taken, true) ? 'declined' : 'accepted']);
        }
    }

    /** @return list<string> the rooms already booked at some time this event happens */
    private static function conflicts(CalendarEvent $event, array $rooms): array
    {
        if ($event->status === 'cancelled') {
            return [];
        }
        $series = $event->series ?? $event;
        $horizon = $event->starts_at->toImmutable()->addDays(self::HORIZON_DAYS);
        $times = $event->rrule ? self::times($event, $event->starts_at->toImmutable(), $horizon, collect()) : [[$event->starts_at->toImmutable(), $event->ends_at->toImmutable()]];
        if (! $times) {
            return [];
        }
        $busy = self::busy($rooms, $times[0][0], end($times)[1], [$series->id, $event->id]);
        $taken = [];
        foreach ($busy as $room => $slots) {
            foreach ($slots as $slot) {
                foreach ($times as [$start, $end]) {
                    if ($slot['start'] < $end->toIso8601ZuluString() && $slot['end'] > $start->toIso8601ZuluString()) {
                        $taken[] = $room;

                        continue 3;
                    }
                }
            }
        }

        return $taken;
    }

    /** @return list<array{0: CarbonImmutable, 1: CarbonImmutable}> */
    private static function times(CalendarEvent $event, CarbonImmutable $from, CarbonImmutable $to, Collection $skip): array
    {
        $excluded = collect($event->exdates ?? [])->map(fn ($date) => CarbonImmutable::parse($date)->getTimestamp())->flip();
        $length = $event->starts_at->diff($event->ends_at);
        $times = [];
        foreach (Occurrences::starts($event, $from, $to) as $start) {
            if (! $skip->has($start->getTimestamp()) && ! $excluded->has($start->getTimestamp())) {
                $times[] = [$start, $start->add($length)];
            }
        }

        return $times;
    }
}
