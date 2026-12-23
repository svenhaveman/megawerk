<?php

namespace App\Support\Calendar;

use App\Models\Calendar;
use App\Models\CalendarEvent;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/** A person's Calendar settings (working hours, default reminders), and what follows from them. */
class CalendarSettings
{
    /** @return array{timezone: string|null, working_hours: array|null, working_locations: array, default_reminders: array} */
    public static function for(User $user, ?int $organization = null): array
    {
        $row = DB::table('calendar_settings')->where('user_id', $user->id)->where('organization_id', $organization ?? $user->current_organization_id)->first();

        return [
            'timezone' => $row?->timezone,
            'working_hours' => $row?->working_hours ? json_decode($row->working_hours, true) : null,
            // Per weekday (1 = Monday): ['type' => 'home'|'office'|'other', 'label' => ?string].
            'working_locations' => $row?->working_locations ? (object) json_decode($row->working_locations, true) : (object) [],
            'default_reminders' => $row?->default_reminders ? json_decode($row->default_reminders, true) : [['minutes' => 10, 'method' => 'popup']],
        ];
    }

    public static function save(User $user, array $settings): void
    {
        DB::table('calendar_settings')->updateOrInsert(
            ['user_id' => $user->id, 'organization_id' => $user->current_organization_id],
            [
                'timezone' => $settings['timezone'] ?? null,
                'working_hours' => isset($settings['working_hours']) ? json_encode($settings['working_hours']) : null,
                'working_locations' => ! empty($settings['working_locations']) ? json_encode($settings['working_locations']) : null,
                'default_reminders' => json_encode($settings['default_reminders'] ?? []),
                'updated_at' => now(),
            ],
        );
    }

    /**
     * Where someone works on each day of a range: the day's own choice, else their usual for that weekday.
     *
     * @return list<array{date: string, type: string, label: ?string, changed: bool}>
     */
    public static function locations(User $user, CarbonImmutable $from, CarbonImmutable $to): array
    {
        $usual = (array) self::for($user)['working_locations'];
        $changed = DB::table('calendar_working_locations')->where('user_id', $user->id)->where('organization_id', $user->current_organization_id)
            ->whereBetween('date', [$from->toDateString(), $to->toDateString()])->get()->keyBy('date');
        $days = [];
        for ($day = $from; $day->lte($to); $day = $day->addDay()) {
            $own = $changed[$day->toDateString()] ?? null;
            $location = $own ? ['type' => $own->type, 'label' => $own->label] : ($usual[(string) $day->isoWeekday()] ?? null);
            if ($location && $location['type'] !== 'none') {
                $days[] = ['date' => $day->toDateString(), 'type' => $location['type'], 'label' => $location['label'] ?? null, 'changed' => $own !== null];
            } elseif ($own) {
                $days[] = ['date' => $day->toDateString(), 'type' => 'none', 'label' => null, 'changed' => true];
            }
        }

        return $days;
    }

    /**
     * An out-of-office or focus-time event of someone's that declines invitations at this time, if any:
     * with its message, for the decline.
     */
    public static function declines(User $user, CarbonImmutable $start, CarbonImmutable $end): ?CalendarEvent
    {
        $calendars = Calendar::where('user_id', $user->id)->get()->each(fn ($calendar) => $calendar->setAttribute('role', 'owner'));
        $busy = collect(Occurrences::between($calendars, $start, $end))
            ->first(fn ($occurrence) => in_array($occurrence['kind'], ['out_of_office', 'focus_time'], true) && $occurrence['auto_decline']);

        return $busy ? CalendarEvent::find($busy['id']) : null;
    }
}
