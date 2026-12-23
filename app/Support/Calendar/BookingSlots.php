<?php

namespace App\Support\Calendar;

use App\Models\BookingPage;
use App\Models\Calendar;
use App\Models\CalendarEvent;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * The times a booking page offers: its weekly hours, in steps of the appointment's length, from the
 * minimum notice up to the furthest day ahead, leaving out anything the owner is busy at (with the
 * buffers around it) and days that already have as many bookings as allowed.
 */
class BookingSlots
{
    /** @return list<array{date: string, slots: list<string>}> starts in UTC, per day in the page's time zone */
    public static function between(BookingPage $page, CarbonImmutable $from, CarbonImmutable $to): array
    {
        $zone = $page->timezone;
        $earliest = CarbonImmutable::now()->addMinutes($page->min_notice);
        $latest = CarbonImmutable::now()->setTimezone($zone)->startOfDay()->addDays($page->max_days + 1);
        $from = $from->max($earliest);
        $to = $to->min($latest);
        if ($from >= $to) {
            return [];
        }

        $busy = self::busy($page, $from->subMinutes($page->buffer_before + $page->duration), $to->addMinutes($page->buffer_after + $page->duration));
        $perDay = $page->max_per_day ? self::bookingsPerDay($page, $from, $to) : collect();
        $days = [];
        for ($day = $from->setTimezone($zone)->startOfDay(); $day < $to; $day = $day->addDay()) {
            $date = $day->format('Y-m-d');
            if ($page->max_per_day && ($perDay[$date] ?? 0) >= $page->max_per_day) {
                continue;
            }
            $slots = [];
            foreach ($page->availability[(string) $day->isoWeekday()] ?? [] as [$open, $close]) {
                $start = CarbonImmutable::parse("{$date} {$open}", $zone);
                $end = CarbonImmutable::parse("{$date} {$close}", $zone);
                for ($slot = $start; $slot->addMinutes($page->duration) <= $end; $slot = $slot->addMinutes($page->duration)) {
                    if ($slot < $from || $slot >= $to) {
                        continue;
                    }
                    $blockStart = $slot->subMinutes($page->buffer_before);
                    $blockEnd = $slot->addMinutes($page->duration + $page->buffer_after);
                    if (! $busy->contains(fn ($interval) => $interval[0] < $blockEnd && $interval[1] > $blockStart)) {
                        $slots[] = $slot->utc()->toIso8601ZuluString();
                    }
                }
            }
            if ($slots) {
                $days[] = ['date' => $date, 'slots' => $slots];
            }
        }

        return $days;
    }

    public static function isAvailable(BookingPage $page, CarbonImmutable $start): bool
    {
        $day = $start->setTimezone($page->timezone)->startOfDay();
        $offered = collect(self::between($page, $day->utc(), $day->addDay()->utc()))->flatMap(fn ($entry) => $entry['slots']);

        return $offered->contains($start->utc()->toIso8601ZuluString());
    }

    /** @return Collection<int, array{0: CarbonImmutable, 1: CarbonImmutable}> */
    private static function busy(BookingPage $page, CarbonImmutable $from, CarbonImmutable $to): Collection
    {
        $owner = $page->owner->setRelation('currentOrganization', $page->organization)->forceFill(['current_organization_id' => $page->organization_id]);
        $calendars = Calendar::where('organization_id', $page->organization_id)->where('user_id', $page->user_id)->whereNull('source_url')->get()
            ->each(fn (Calendar $calendar) => $calendar->setAttribute('role', 'owner'));

        return collect(Occurrences::between($calendars, $from, $to, $owner, $calendars->firstWhere('is_primary', true)))
            ->filter(fn ($occurrence) => $occurrence['busy'] && $occurrence['response'] !== 'declined')
            ->map(fn ($occurrence) => [CarbonImmutable::parse($occurrence['start']), CarbonImmutable::parse($occurrence['end'])])->values();
    }

    private static function bookingsPerDay(BookingPage $page, CarbonImmutable $from, CarbonImmutable $to): Collection
    {
        return CalendarEvent::where('booking_page_id', $page->id)->where('status', '!=', 'cancelled')->whereBetween('starts_at', [$from->subDay(), $to->addDay()])->get(['starts_at'])
            ->countBy(fn (CalendarEvent $event) => $event->starts_at->setTimezone($page->timezone)->format('Y-m-d'));
    }
}
