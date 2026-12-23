<?php

namespace App\Console\Commands;

use App\Mail\CalendarReminderMail;
use App\Models\CalendarEvent;
use App\Support\Calendar\Occurrences;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

/** Every minute: email reminders that are due, once each, to the calendar's owner. */
class CalendarRemind extends Command
{
    protected $signature = 'calendar:remind';

    protected $description = 'Send email reminders of calendar events';

    /** A reminder a little late (the tick missed a minute) still goes; one much later doesn't. */
    private const GRACE_MINUTES = 15;

    public function handle(): int
    {
        $now = CarbonImmutable::now()->utc();
        $events = CalendarEvent::whereNotNull('reminders')->where('reminders', 'like', '%email%')->where('status', '!=', 'cancelled')
            ->where(fn ($future) => $future->where('ends_at', '>', $now)->orWhereNotNull('rrule'))->with('calendar.owner')->get();

        foreach ($events as $event) {
            $reminders = collect($event->reminders)->where('method', 'email');
            $furthest = (int) $reminders->max('minutes');
            $calendar = $event->calendar->setAttribute('role', 'owner');
            foreach (Occurrences::between(collect([$calendar]), $now->subMinutes(self::GRACE_MINUTES), $now->addMinutes($furthest + 1)) as $occurrence) {
                if ($occurrence['id'] !== $event->id) {
                    continue;
                }
                $start = CarbonImmutable::parse($occurrence['start']);
                foreach ($reminders as $reminder) {
                    $at = $start->subMinutes($reminder['minutes']);
                    if ($at->greaterThan($now) || $at->lessThan($now->subMinutes(self::GRACE_MINUTES))) {
                        continue;
                    }
                    $fresh = DB::table('calendar_reminders_sent')->insertOrIgnore(['event_id' => $event->id, 'occurrence' => $start, 'minutes' => $reminder['minutes']]);
                    if ($fresh) {
                        $when = $event->all_day ? $start->format('D j M Y') : $start->setTimezone($event->timezone)->format('D j M Y H:i T');
                        Mail::to($calendar->owner->email)->send(new CalendarReminderMail($event, $when));
                    }
                }
            }
        }

        return self::SUCCESS;
    }
}
