<?php

namespace App\Support\Tasks;

use Carbon\CarbonImmutable;

/**
 * Repeating tasks: every N days, weeks (on chosen weekdays), months or years, until a date or for a
 * number of times. Only the next one exists; it's made when the current one is done.
 */
class Repeat
{
    public const FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'];

    /** The next due date after this one, or null when the repeat has run out. */
    public static function next(array $rule, CarbonImmutable $due): ?CarbonImmutable
    {
        $interval = max(1, (int) ($rule['interval'] ?? 1));
        $next = match ($rule['freq'] ?? null) {
            'daily' => $due->addDays($interval),
            'weekly' => self::nextWeekly($due, $interval, array_map('intval', $rule['weekdays'] ?? [$due->isoWeekday()])),
            'monthly' => $due->addMonthsNoOverflow($interval),
            'yearly' => $due->addYearsNoOverflow($interval),
            default => null,
        };
        if (! $next || (isset($rule['until']) && $next->toDateString() > $rule['until'])) {
            return null;
        }
        if (isset($rule['count']) && (int) $rule['count'] <= 1) {
            return null;
        }

        return $next;
    }

    /** The rule for the next task: one fewer to go when it repeats a number of times. */
    public static function after(array $rule): array
    {
        return isset($rule['count']) ? [...$rule, 'count' => (int) $rule['count'] - 1] : $rule;
    }

    /** @param  list<int>  $weekdays  ISO weekdays, 1 = Monday */
    private static function nextWeekly(CarbonImmutable $due, int $interval, array $weekdays): CarbonImmutable
    {
        $weekdays = array_values(array_intersect($weekdays, [1, 2, 3, 4, 5, 6, 7])) ?: [$due->isoWeekday()];
        $week = $due->startOfWeek();
        for ($day = $due->addDay(); ; $day = $day->addDay()) {
            $weeksApart = intdiv((int) $week->diffInDays($day->startOfWeek()), 7);
            if ($weeksApart % $interval === 0 && in_array($day->isoWeekday(), $weekdays, true)) {
                return $day;
            }
        }
    }
}
