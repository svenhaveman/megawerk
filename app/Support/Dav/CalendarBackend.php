<?php

namespace App\Support\Dav;

use App\Models\Calendar;
use App\Models\CalendarEvent;
use App\Support\Calendar\Calendars;
use App\Support\Calendar\ICalendar;
use App\Support\Calendar\Importer;
use App\Support\Calendar\Invitations;
use Sabre\CalDAV\Backend\AbstractBackend;
use Sabre\CalDAV\Xml\Property\SupportedCalendarComponentSet;
use Sabre\DAV\Exception\BadRequest;
use Sabre\DAV\Exception\Forbidden;
use Sabre\DAV\PropPatch;

/**
 * A person's own calendars over CalDAV, for phones and desktop apps: each event (a series with its
 * changed occurrences) is one .ics file. Changes made in an app are saved as in MegaWerk, and guests
 * added there get their invitations from MegaWerk.
 */
class CalendarBackend extends AbstractBackend
{
    public function __construct(private DavContext $context, private Invitations $invitations) {}

    public function getCalendarsForUser($principalUri): array
    {
        if ($principalUri !== $this->context->principal()) {
            return [];
        }
        // Someone who never opened Calendar still has their primary calendar here.
        Calendars::primary($this->context->user());

        return $this->mine()->map(fn (Calendar $calendar) => [
            'id' => $calendar->id,
            'uri' => $calendar->id,
            'principaluri' => $principalUri,
            '{DAV:}displayname' => $calendar->name,
            '{http://apple.com/ns/ical/}calendar-color' => $calendar->color,
            '{urn:ietf:params:xml:ns:caldav}calendar-description' => (string) $calendar->description,
            // Changes whenever an event in it does, so apps know to look again.
            '{http://calendarserver.org/ns/}getctag' => $calendar->updated_at?->format('U.u').'-'.CalendarEvent::where('calendar_id', $calendar->id)->count(),
            '{urn:ietf:params:xml:ns:caldav}supported-calendar-component-set' => new SupportedCalendarComponentSet(['VEVENT']),
            // A subscribed feed is read-only.
            '{http://sabredav.org/ns}read-only' => $calendar->source_url !== null,
        ])->values()->all();
    }

    public function createCalendar($principalUri, $calendarUri, array $properties): string
    {
        $calendar = Calendar::create([
            'organization_id' => $this->context->mailbox->organization_id,
            'user_id' => $this->context->mailbox->user_id,
            'name' => mb_substr((string) ($properties['{DAV:}displayname'] ?? 'Calendar'), 0, 255),
            'color' => $this->color($properties['{http://apple.com/ns/ical/}calendar-color'] ?? null) ?? Calendars::COLORS[1],
            'timezone' => 'Europe/Amsterdam',
            'org_access' => 'free_busy',
        ]);

        return $calendar->id;
    }

    public function updateCalendar($calendarId, PropPatch $propPatch): void
    {
        $calendar = $this->calendar($calendarId);
        $propPatch->handle(['{DAV:}displayname', '{http://apple.com/ns/ical/}calendar-color'], function (array $changes) use ($calendar) {
            if (isset($changes['{DAV:}displayname'])) {
                $calendar->name = mb_substr((string) $changes['{DAV:}displayname'], 0, 255);
            }
            if ($color = $this->color($changes['{http://apple.com/ns/ical/}calendar-color'] ?? null)) {
                $calendar->color = $color;
            }
            $calendar->save();

            return true;
        });
    }

    public function deleteCalendar($calendarId): void
    {
        $calendar = $this->calendar($calendarId);
        if ($calendar->is_primary) {
            throw new Forbidden('Your primary calendar can’t be deleted.');
        }
        $calendar->delete();
    }

    public function getCalendarObjects($calendarId): array
    {
        $calendar = $this->calendar($calendarId);

        return CalendarEvent::where('calendar_id', $calendar->id)->whereNull('series_id')->get()
            ->map(fn (CalendarEvent $event) => $this->object($event, false))->values()->all();
    }

    public function getCalendarObject($calendarId, $objectUri): ?array
    {
        $event = $this->find($this->calendar($calendarId), $objectUri);

        return $event ? $this->object($event, true) : null;
    }

    public function createCalendarObject($calendarId, $objectUri, $calendarData): ?string
    {
        return $this->store($this->calendar($calendarId), $objectUri, (string) $calendarData);
    }

    public function updateCalendarObject($calendarId, $objectUri, $calendarData): ?string
    {
        return $this->store($this->calendar($calendarId), $objectUri, (string) $calendarData);
    }

    public function deleteCalendarObject($calendarId, $objectUri): void
    {
        $calendar = $this->calendar($calendarId);
        $event = $this->find($calendar, $objectUri);
        if (! $event) {
            return;
        }
        if ($event->organizer_id === $this->context->mailbox->user_id && $event->attendees()->where('organizer', false)->exists()) {
            $this->invitations->send($event, 'CANCEL');
        }
        $event->delete();
    }

    private function store(Calendar $calendar, string $uri, string $data): string
    {
        if ($calendar->source_url) {
            throw new Forbidden('This calendar is a subscription; it can’t be changed.');
        }
        $groups = Importer::grouped($data);
        if (count($groups) !== 1) {
            throw new BadRequest('A calendar object holds exactly one event (and its changed occurrences).');
        }
        $events = array_values($groups)[0];
        $before = $this->find($calendar, $uri);
        $hadGuests = $before?->attendees()->where('organizer', false)->pluck('email')->all() ?? [];
        $sequence = $before?->sequence;
        $series = Importer::save($calendar, $events, $this->context->user(), $uri);

        // Guests added or changed in an app hear about it, from MegaWerk.
        if ($series->organizer_id === $this->context->mailbox->user_id && $series->attendees()->where('organizer', false)->exists()) {
            $added = array_values(array_diff($series->attendees()->where('organizer', false)->pluck('email')->all(), $hadGuests));
            if (! $before) {
                $this->invitations->send($series);
            } elseif ($series->sequence > (int) $sequence) {
                $this->invitations->send($series, 'REQUEST', null, true);
            } elseif ($added) {
                $this->invitations->send($series, 'REQUEST', $added);
            }
        }

        return $this->etag($series->fresh());
    }

    private function object(CalendarEvent $event, bool $withData): array
    {
        $object = [
            'id' => $event->id,
            'calendarid' => $event->calendar_id,
            'uri' => $event->dav_uri ?? $event->uid.'.ics',
            'lastmodified' => $event->updated_at?->getTimestamp(),
            'etag' => $this->etag($event),
            'component' => 'vevent',
        ];
        if ($withData) {
            $object['calendardata'] = ICalendar::build($event->load('attendees', 'overrides.attendees'), null, ...$this->organizer($event));
            $object['size'] = strlen($object['calendardata']);
        }

        return $object;
    }

    /** @return array{0: string|null, 1: string|null} */
    private function organizer(CalendarEvent $event): array
    {
        $organizer = $event->attendees()->where('organizer', true)->first();

        return [$organizer?->email, $organizer?->name];
    }

    private function etag(CalendarEvent $event): string
    {
        return '"'.md5($event->id.'|'.$event->updated_at?->format('U.u').'|'.$event->sequence.'|'.$event->overrides()->max('updated_at')).'"';
    }

    private function find(Calendar $calendar, string $uri): ?CalendarEvent
    {
        return CalendarEvent::where('calendar_id', $calendar->id)->whereNull('series_id')
            ->where(fn ($match) => $match->where('dav_uri', $uri)->orWhere(fn ($byUid) => $byUid->whereNull('dav_uri')->where('uid', preg_replace('/\.ics$/', '', $uri))))
            ->first();
    }

    private function mine()
    {
        $mailbox = $this->context->mailbox;

        return Calendar::where('organization_id', $mailbox->organization_id)->where('user_id', $mailbox->user_id)->orderByDesc('is_primary')->orderBy('name')->get();
    }

    private function calendar(string $id): Calendar
    {
        $calendar = $this->mine()->firstWhere('id', $id);
        if (! $calendar) {
            throw new Forbidden('Not your calendar.');
        }

        return $calendar;
    }

    private function color(mixed $value): ?string
    {
        // Apps send #RRGGBB or #RRGGBBAA.
        return is_string($value) && preg_match('/^#[0-9a-f]{6}/i', $value) ? strtolower(substr($value, 0, 7)) : null;
    }
}
