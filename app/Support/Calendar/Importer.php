<?php

namespace App\Support\Calendar;

use App\Models\Calendar;
use App\Models\CalendarEvent;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use Illuminate\Support\Facades\DB;

/**
 * Events from iCalendar data into a calendar: one event (a series with its changed occurrences) per UID,
 * created or replaced. CalDAV apps, .ics imports and subscribed feeds all save events this way.
 */
class Importer
{
    /**
     * @param  array<int, array>  $events  ICalendar::parse() events sharing one UID
     */
    /**
     * @param  'link'|'names'|'none'  $guests  link guests to MegaWerk users (CalDAV: your own events), keep them as names only
     *                                         (an imported file: listing someone mustn't put events in their calendar), or none (feeds)
     */
    public static function save(Calendar $calendar, array $events, ?User $organizer = null, ?string $davUri = null, string $guests = 'link'): ?CalendarEvent
    {
        $base = collect($events)->firstWhere('recurrence_id', null) ?? $events[0] ?? null;
        if (! $base) {
            return null;
        }

        return DB::transaction(function () use ($calendar, $events, $base, $organizer, $davUri, $guests) {
            $series = CalendarEvent::where('calendar_id', $calendar->id)->where('uid', $base['uid'])->whereNull('series_id')->first()
                ?? new CalendarEvent(['calendar_id' => $calendar->id, 'uid' => $base['uid']]);
            // Mine unless the data names someone else as organizer.
            $theirs = $base['organizer'] && $organizer && ! in_array($base['organizer']['email'], EventWriter::addressesOf($organizer), true);
            self::fill($series, $base);
            $series->organizer_id = $theirs ? null : ($series->organizer_id ?? $organizer?->id);
            $series->dav_uri = $davUri ?? $series->dav_uri;
            $series->save();
            self::guests($series, $base, $guests, $organizer);

            $changed = collect($events)->whereNotNull('recurrence_id');
            $series->overrides()->get()->reject(fn ($override) => $changed->contains(fn ($data) => $data['recurrence_id']->equalTo($override->original_start)))->each->delete();
            foreach ($changed as $data) {
                $override = $series->overrides()->where('original_start', $data['recurrence_id'])->first()
                    ?? new CalendarEvent(['calendar_id' => $calendar->id, 'uid' => $base['uid'], 'series_id' => $series->id, 'original_start' => $data['recurrence_id']]);
                self::fill($override, [...$data, 'rrule' => null, 'exdates' => []]);
                $override->organizer_id = $series->organizer_id;
                $override->save();
                self::guests($override, $data, $guests, $organizer);
            }

            return $series;
        });
    }

    /**
     * Every event in an .ics file or feed, grouped by UID.
     *
     * @return array<string, array<int, array>>
     */
    public static function grouped(string $ics): array
    {
        return collect(ICalendar::parse($ics)['events'] ?? [])->groupBy('uid')->map->all()->all();
    }

    private static function fill(CalendarEvent $event, array $data): void
    {
        $event->fill([
            'title' => mb_substr($data['title'], 0, 1024),
            'description' => $data['description'] !== null ? mb_substr($data['description'], 0, 20000) : null,
            'location' => $data['location'] !== null ? mb_substr($data['location'], 0, 1024) : null,
            'all_day' => $data['all_day'],
            'starts_at' => $data['start'],
            'ends_at' => $data['end']->greaterThan($data['start']) ? $data['end'] : ($data['all_day'] ? $data['start']->addDay() : $data['start']->addHour()),
            'timezone' => in_array($data['timezone'], timezone_identifiers_list(), true) ? $data['timezone'] : 'UTC',
            'rrule' => $data['rrule'],
            'exdates' => $data['exdates'],
            'status' => $data['status'] === 'cancelled' ? 'cancelled' : ($data['status'] === 'tentative' ? 'tentative' : 'confirmed'),
            'sequence' => max((int) $event->sequence, $data['sequence']),
        ]);
        $event->until_at = $event->rrule ? Occurrences::seriesEnd($event) : null;
    }

    private static function guests(CalendarEvent $event, array $data, string $mode, ?User $organizer): void
    {
        $answers = $event->attendees()->pluck('response', 'email');
        $event->attendees()->delete();
        if (! $data['attendees'] || $mode === 'none') {
            return;
        }
        $link = $mode === 'link';
        // In your own calendar, a calendar app can give your answer, not other people's.
        $own = $link && $organizer ? EventWriter::addressesOf($organizer) : [];
        if ($data['organizer']) {
            $event->attendees()->create([...$data['organizer'], 'organizer' => true, 'response' => 'accepted', 'user_id' => $link ? self::user($data['organizer']['email'])?->id : null]);
        }
        foreach ($data['attendees'] as $attendee) {
            if ($attendee['email'] !== ($data['organizer']['email'] ?? null)) {
                $event->attendees()->create([
                    ...$attendee,
                    'response' => ! $link || in_array($attendee['email'], $own, true) ? $attendee['response'] : ($answers[$attendee['email']] ?? 'needs_action'),
                    'user_id' => $link ? self::user($attendee['email'])?->id : null,
                ]);
            }
        }
    }

    /** The person a guest address is: whose mailbox it is, or whose sign-in address it is once they've proven it's theirs. */
    public static function user(string $email): ?User
    {
        return Mailboxes::byAddress([$email])->first()?->owner ?? User::where('email', $email)->whereNotNull('email_verified_at')->first();
    }
}
