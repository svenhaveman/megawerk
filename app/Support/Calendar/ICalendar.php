<?php

namespace App\Support\Calendar;

use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use DateTimeZone;
use Sabre\VObject\Component\VCalendar;
use Sabre\VObject\Component\VEvent;
use Sabre\VObject\Reader;
use Throwable;

/**
 * Events as iCalendar (RFC 5545) and iTIP messages (RFC 5546): REQUEST to invite or update, CANCEL to call
 * off, REPLY to answer, read and written with sabre/vobject. A series travels with its changed
 * occurrences (RECURRENCE-ID) and the ones taken out (EXDATE).
 */
class ICalendar
{
    public const PARTSTAT = ['needs_action' => 'NEEDS-ACTION', 'accepted' => 'ACCEPTED', 'declined' => 'DECLINED', 'tentative' => 'TENTATIVE'];

    /** An invitation or cancellation for a whole event (a series with its changed occurrences); no method: the event as stored (CalDAV, export). */
    public static function build(CalendarEvent $event, ?string $method, ?string $organizerEmail, ?string $organizerName): string
    {
        $calendar = new VCalendar(array_filter(['PRODID' => '-//MegaWerk//Calendar//EN', 'METHOD' => $method]));
        $series = $event->series ?? $event;
        self::vevent($calendar, $series, $method, $organizerEmail, $organizerName);
        foreach ($series->overrides as $override) {
            self::vevent($calendar, $override, $method, $organizerEmail, $organizerName, $series);
        }

        return $calendar->serialize();
    }

    /**
     * Many events in one file: an export, or a calendar's secret address.
     *
     * @param  iterable<CalendarEvent>  $series
     */
    public static function export(iterable $series, string $name): string
    {
        $calendar = new VCalendar(['PRODID' => '-//MegaWerk//Calendar//EN', 'X-WR-CALNAME' => $name]);
        foreach ($series as $event) {
            $organizer = $event->attendees->firstWhere('organizer', true);
            self::vevent($calendar, $event, null, $organizer?->email, $organizer?->name);
            foreach ($event->overrides as $override) {
                self::vevent($calendar, $override, null, $organizer?->email, $organizer?->name, $event);
            }
        }

        return $calendar->serialize();
    }

    /** A guest's answer, for the organizer. */
    public static function reply(CalendarEvent $event, CalendarAttendee $attendee, string $organizerEmail): string
    {
        $calendar = new VCalendar(['PRODID' => '-//MegaWerk//Calendar//EN', 'METHOD' => 'REPLY']);
        $vevent = $calendar->add('VEVENT', [
            'UID' => $event->uid,
            'DTSTAMP' => new DateTimeImmutable('now', new DateTimeZone('UTC')),
            'SEQUENCE' => $event->sequence,
            'SUMMARY' => $event->title,
        ]);
        self::times($vevent, $event);
        $vevent->add('ORGANIZER', 'mailto:'.$organizerEmail);
        $vevent->add('ATTENDEE', 'mailto:'.$attendee->email, array_filter(['CN' => $attendee->name, 'PARTSTAT' => self::PARTSTAT[$attendee->response] ?? 'NEEDS-ACTION']));

        return $calendar->serialize();
    }

    /**
     * What an iTIP message says: its method and each VEVENT in plain terms.
     *
     * @return array{method: string, events: array<int, array>}|null
     */
    public static function parse(string $ics): ?array
    {
        try {
            $calendar = Reader::read($ics, Reader::OPTION_FORGIVING);
        } catch (Throwable) {
            return null;
        }
        if (! $calendar instanceof VCalendar) {
            return null;
        }
        $events = [];
        foreach ($calendar->select('VEVENT') as $vevent) {
            /** @var VEvent $vevent */
            $start = $vevent->DTSTART;
            if (! $start || ! isset($vevent->UID)) {
                continue;
            }
            $allDay = ! $start->hasTime();
            $begins = CarbonImmutable::instance($start->getDateTime())->utc();
            $ends = isset($vevent->DTEND) ? CarbonImmutable::instance($vevent->DTEND->getDateTime())->utc()
                : (isset($vevent->DURATION) ? $begins->add($vevent->DURATION->getDateInterval()) : ($allDay ? $begins->addDay() : $begins->addHour()));
            $email = fn ($property) => strtolower(preg_replace('/^mailto:/i', '', trim((string) $property)));
            $events[] = [
                'uid' => (string) $vevent->UID,
                'recurrence_id' => isset($vevent->{'RECURRENCE-ID'}) ? CarbonImmutable::instance($vevent->{'RECURRENCE-ID'}->getDateTime())->utc() : null,
                'sequence' => (int) (string) ($vevent->SEQUENCE ?? 0),
                'status' => strtolower((string) ($vevent->STATUS ?? 'confirmed')),
                'title' => (string) ($vevent->SUMMARY ?? ''),
                'description' => isset($vevent->DESCRIPTION) ? (string) $vevent->DESCRIPTION : null,
                'location' => isset($vevent->LOCATION) ? (string) $vevent->LOCATION : null,
                'meet' => isset($vevent->{'X-MEGAWERK-MEET'}) ? (string) $vevent->{'X-MEGAWERK-MEET'} : null,
                'all_day' => $allDay,
                'start' => $allDay ? CarbonImmutable::parse($start->getDateTime()->format('Y-m-d'), 'UTC') : $begins,
                'end' => $allDay ? CarbonImmutable::parse(($vevent->DTEND?->getDateTime() ?? $start->getDateTime()->modify('+1 day'))->format('Y-m-d'), 'UTC') : $ends,
                'timezone' => $allDay ? 'UTC' : ($start->getDateTime()->getTimezone()->getName() ?: 'UTC'),
                'rrule' => isset($vevent->RRULE) ? (string) $vevent->RRULE : null,
                'exdates' => collect($vevent->select('EXDATE'))->flatMap(fn ($exdate) => $exdate->getDateTimes())
                    ->map(fn ($date) => CarbonImmutable::instance($date)->utc()->toIso8601ZuluString())->values()->all(),
                'organizer' => isset($vevent->ORGANIZER) ? ['email' => $email($vevent->ORGANIZER), 'name' => (string) ($vevent->ORGANIZER['CN'] ?? '') ?: null] : null,
                'attendees' => collect($vevent->select('ATTENDEE'))->map(fn ($attendee) => [
                    'email' => $email($attendee),
                    'name' => (string) ($attendee['CN'] ?? '') ?: null,
                    'response' => array_search(strtoupper((string) ($attendee['PARTSTAT'] ?? 'NEEDS-ACTION')), self::PARTSTAT, true) ?: 'needs_action',
                    'optional' => strtoupper((string) ($attendee['ROLE'] ?? '')) === 'OPT-PARTICIPANT',
                ])->values()->all(),
            ];
        }

        return ['method' => strtoupper((string) ($calendar->METHOD ?? 'PUBLISH')), 'events' => $events];
    }

    private static function vevent(VCalendar $calendar, CalendarEvent $event, ?string $method, ?string $organizerEmail, ?string $organizerName, ?CalendarEvent $series = null): void
    {
        $vevent = $calendar->add('VEVENT', [
            'UID' => ($series ?? $event)->uid,
            'DTSTAMP' => new DateTimeImmutable('now', new DateTimeZone('UTC')),
            'SEQUENCE' => ($series ?? $event)->sequence,
            'SUMMARY' => $event->title,
            'STATUS' => $method === 'CANCEL' || $event->status === 'cancelled' ? 'CANCELLED' : strtoupper($event->status ?: 'confirmed'),
            'TRANSP' => $event->busy ? 'OPAQUE' : 'TRANSPARENT',
        ]);
        if ($series) {
            $original = DateTimeImmutable::createFromInterface($event->original_start)->setTimezone(new DateTimeZone($series->all_day ? 'UTC' : $series->timezone));
            $vevent->add('RECURRENCE-ID', $original, $series->all_day ? ['VALUE' => 'DATE'] : []);
        }
        self::times($vevent, $event);
        if ($event->rrule) {
            $vevent->add('RRULE', $event->rrule);
            foreach ($event->exdates ?? [] as $exdate) {
                $vevent->add('EXDATE', CarbonImmutable::parse($exdate)->setTimezone($event->all_day ? 'UTC' : $event->timezone)->toDateTimeImmutable());
            }
        }
        $meeting = $event->meeting_code ? route('meet.show', $event->meeting_code) : null;
        if ($event->location || $meeting) {
            // The video call is where it happens when there's no place.
            $vevent->add('LOCATION', $event->location ?: $meeting);
        }
        if ($event->description || $meeting) {
            $vevent->add('DESCRIPTION', trim(($event->description ?? '').($meeting ? "\n\nJoin with ".config('app.name')." Meet: {$meeting}" : '')));
        }
        if ($meeting) {
            $vevent->add('URL', $meeting);
            $vevent->add('X-MEGAWERK-MEET', $meeting);
        }
        if ($organizerEmail) {
            $vevent->add('ORGANIZER', 'mailto:'.$organizerEmail, array_filter(['CN' => $organizerName]));
        }
        foreach ($event->attendees as $attendee) {
            $vevent->add('ATTENDEE', 'mailto:'.$attendee->email, array_filter([
                'CN' => $attendee->name,
                'ROLE' => $attendee->organizer ? 'CHAIR' : ($attendee->optional ? 'OPT-PARTICIPANT' : 'REQ-PARTICIPANT'),
                'PARTSTAT' => self::PARTSTAT[$attendee->response] ?? 'NEEDS-ACTION',
                'RSVP' => $attendee->organizer ? null : 'TRUE',
            ]));
        }
    }

    private static function times(VEvent $vevent, CalendarEvent $event): void
    {
        if ($event->all_day) {
            $vevent->add('DTSTART', DateTimeImmutable::createFromInterface($event->starts_at), ['VALUE' => 'DATE']);
            $vevent->add('DTEND', DateTimeImmutable::createFromInterface($event->ends_at), ['VALUE' => 'DATE']);

            return;
        }
        $zone = new DateTimeZone($event->timezone ?: 'UTC');
        $vevent->add('DTSTART', DateTimeImmutable::createFromInterface($event->starts_at)->setTimezone($zone));
        $vevent->add('DTEND', DateTimeImmutable::createFromInterface($event->ends_at)->setTimezone($zone));
    }
}
