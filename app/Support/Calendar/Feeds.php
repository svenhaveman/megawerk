<?php

namespace App\Support\Calendar;

use App\Models\Calendar;
use App\Models\CalendarEvent;
use App\Support\Mail\SafeFetch;
use Illuminate\Validation\ValidationException;

/** Calendars that are a feed from elsewhere (holidays, a team's schedule): fetched by URL, kept in step every hour. */
class Feeds
{
    public function __construct(private SafeFetch $fetch) {}

    /** @return int how many events the feed holds */
    public function sync(Calendar $calendar): int
    {
        $feed = $this->fetch->calendar((string) $calendar->source_url);
        $groups = $feed ? Importer::grouped($feed['body']) : null;
        if ($groups === null || ($groups === [] && ! str_contains((string) $feed['body'], 'BEGIN:VCALENDAR'))) {
            throw ValidationException::withMessages(['url' => 'That address didn’t give a calendar.']);
        }
        foreach ($groups as $events) {
            Importer::save($calendar, $events, null, null, 'none');
        }
        // What the feed no longer has is gone here too.
        CalendarEvent::where('calendar_id', $calendar->id)->whereNull('series_id')->whereNotIn('uid', array_keys($groups))->get()->each->delete();
        $calendar->forceFill(['source_synced_at' => now()])->save();

        return count($groups);
    }
}
