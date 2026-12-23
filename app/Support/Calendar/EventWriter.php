<?php

namespace App\Support\Calendar;

use App\Models\Calendar;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Models\Mailbox;
use App\Models\User;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Sabre\VObject\Recur\RRuleIterator;
use Throwable;

/**
 * Creating, changing and deleting events. A repeating event is changed or deleted in
 * one of three ways: "This event" (a changed or cancelled occurrence), "This and following events" (the series
 * ends there and a new one starts), or "All events" (the series itself).
 */
class EventWriter
{
    public const FIELDS = ['title', 'description', 'location', 'all_day', 'start', 'end', 'timezone', 'rrule', 'color', 'busy', 'visibility', 'reminders', 'status'];

    /** @param array<string, mixed> $data */
    public function create(Calendar $calendar, User $organizer, array $data): CalendarEvent
    {
        $event = new CalendarEvent(['calendar_id' => $calendar->id, 'uid' => Str::ulid().'@'.parse_url((string) config('app.url'), PHP_URL_HOST), 'organizer_id' => $organizer->id]);
        $this->fill($event, $data);
        $event->save();
        if (array_key_exists('guests', $data)) {
            $this->guests($event, $organizer, $data['guests'] ?? []);
        }

        return $event;
    }

    /**
     * The guest list: the organizer first, then everyone invited. People already on it keep their answer;
     * MegaWerk users are linked, so the event shows in their calendar.
     *
     * @param  array<int, array{email: string, name?: string|null, optional?: bool}>  $guests
     */
    public function guests(CalendarEvent $event, ?User $organizer, array $guests): void
    {
        $organizer ??= $event->organizer_id ? User::find($event->organizer_id) : null;
        $organizerEmail = $organizer ? self::addressOf($organizer) : null;
        $wanted = collect($guests)->map(fn ($guest) => ['email' => strtolower(trim($guest['email'])), 'name' => $guest['name'] ?? null, 'optional' => (bool) ($guest['optional'] ?? false)])
            ->reject(fn ($guest) => $guest['email'] === $organizerEmail)->unique('email')->values();
        if ($wanted->isEmpty()) {
            $event->attendees()->delete();
            if ($event->rrule) {
                CalendarAttendee::whereIn('event_id', $event->overrides()->select('id'))->delete();
            }

            return;
        }
        $event->attendees()->whereNotIn('email', [...$wanted->pluck('email'), $organizerEmail])->delete();
        if ($organizer) {
            $event->attendees()->updateOrCreate(['email' => $organizerEmail], ['name' => $organizer->name, 'user_id' => $organizer->id, 'organizer' => true, 'response' => 'accepted']);
        }
        $existing = $event->attendees()->pluck('email')->all();
        foreach ($wanted as $guest) {
            $user = Importer::user($guest['email']);
            // Someone out of office (or in focus time that declines) at the time says no straight away.
            if ($user && ! in_array($guest['email'], $existing, true) && ! $event->series_id && CalendarSettings::declines($user, $event->starts_at, $event->ends_at)) {
                $event->attendees()->create(['email' => $guest['email'], 'name' => $guest['name'] ?? $user->name, 'user_id' => $user->id, 'optional' => $guest['optional'], 'response' => 'declined']);

                continue;
            }
            $event->attendees()->updateOrCreate(['email' => $guest['email']], [
                'name' => $guest['name'] ?? $user?->name,
                'user_id' => $user?->id,
                'optional' => $guest['optional'],
                'organizer' => false,
            ]);
        }
        // A series' guest list is also its changed occurrences' (each keeps its own answers).
        if ($event->rrule) {
            foreach ($event->overrides as $override) {
                $this->guests($override, $organizer, $guests);
            }
        }
    }

    /** Someone's address for invitations: their mailbox in their current organization, or how they sign in. */
    public static function addressOf(User $user): string
    {
        $mailbox = Mailbox::where('organization_id', $user->current_organization_id)->where('user_id', $user->id)->value('address');

        return strtolower($mailbox ?? $user->email);
    }

    /** @return array<int, string> every address that is this person: their mailboxes (and aliases) and how they sign in */
    public static function addressesOf(User $user): array
    {
        $mailboxes = Mailbox::where('user_id', $user->id)->with('aliases')->get();

        return array_values(array_unique(array_map('strtolower', [$user->email, ...$mailboxes->pluck('address'), ...$mailboxes->flatMap->aliases->pluck('address')])));
    }

    /** A copy of a series' guests (and their answers) and rooms for a changed occurrence or a new series. */
    private function copyGuests(CalendarEvent $from, CalendarEvent $to): void
    {
        foreach ($from->attendees as $attendee) {
            $to->attendees()->updateOrCreate(['email' => $attendee->email], $attendee->only('name', 'user_id', 'response', 'optional', 'organizer'));
        }
        // Rooms come along too, on a changed occurrence as well.
        $to->resources()->syncWithoutDetaching($from->resources->mapWithKeys(fn ($room) => [$room->id => ['response' => $room->pivot->response]])->all());
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  'this'|'following'|'all'  $scope
     */
    public function update(CalendarEvent $event, array $data, string $scope = 'all', ?CarbonImmutable $occurrence = null): CalendarEvent
    {
        return DB::transaction(function () use ($event, $data, $scope, $occurrence) {
            // A changed occurrence is changed as itself, or through its series.
            if ($event->series_id && $scope !== 'this') {
                return $this->update($event->series, $data, $scope, $event->original_start);
            }
            if (! $event->rrule || ($scope === 'all' && ! $occurrence)) {
                $this->fill($event, $data);
                $event->sequence++;
                $event->save();
                if (array_key_exists('guests', $data)) {
                    $this->guests($event, null, $data['guests'] ?? []);
                }

                return $event;
            }
            $occurrence ??= $event->starts_at;

            if ($scope === 'this') {
                $override = $event->overrides()->where('original_start', $occurrence)->first()
                    ?? $event->replicate(['rrule', 'exdates', 'until_at'])->fill(['series_id' => $event->id, 'original_start' => $occurrence, 'rrule' => null]);
                if (! $override->exists) {
                    $override->starts_at = $occurrence;
                    $override->ends_at = $occurrence->add($event->starts_at->diff($event->ends_at));
                }
                $copied = ! $override->exists;
                $this->fill($override, [...$data, 'rrule' => null]);
                $override->save();
                if ($copied) {
                    $this->copyGuests($event, $override);
                }
                if (array_key_exists('guests', $data)) {
                    $this->guests($override, null, $data['guests'] ?? []);
                }

                return $override;
            }

            if ($scope === 'all' || $occurrence->equalTo($event->starts_at)) {
                // The change to this occurrence's time moves the whole series by as much.
                $shift = isset($data['start'])
                    ? self::time($data['start'], (bool) ($data['all_day'] ?? $event->all_day))->getTimestamp() - $occurrence->getTimestamp() : 0;
                $length = isset($data['start'], $data['end'])
                    ? self::time($data['end'], $data['all_day'] ?? $event->all_day)->getTimestamp() - self::time($data['start'], $data['all_day'] ?? $event->all_day)->getTimestamp()
                    : $event->ends_at->getTimestamp() - $event->starts_at->getTimestamp();
                $start = $event->starts_at->addSeconds($shift);
                $this->fill($event, [...$data, 'start' => $start->toIso8601ZuluString(), 'end' => $start->addSeconds($length)->toIso8601ZuluString()]);
                $event->sequence++;
                $event->save();
                if (array_key_exists('guests', $data)) {
                    $this->guests($event, null, $data['guests'] ?? []);
                }

                return $event;
            }

            // This and following: the series ends just before, a new one starts here with the changes.
            $next = $event->replicate(['exdates', 'until_at']);
            $next->uid = Str::ulid().'@'.parse_url((string) config('app.url'), PHP_URL_HOST);
            $next->starts_at = $occurrence;
            $next->ends_at = $occurrence->add($event->starts_at->diff($event->ends_at));
            $next->rrule = self::withoutEnd($event->rrule);
            if (preg_match('/COUNT=(\d+)/i', $event->rrule, $count)) {
                $before = iterator_count(Occurrences::starts($event, $event->starts_at, $occurrence));
                $next->rrule .= ';COUNT='.max(1, (int) $count[1] - $before);
            }
            $this->fill($next, $data);
            $next->save();
            $this->copyGuests($event, $next);
            if (array_key_exists('guests', $data)) {
                $this->guests($next, null, $data['guests'] ?? []);
            }
            $event->overrides()->where('original_start', '>=', $occurrence)->update(['series_id' => $next->id]);
            $this->endBefore($event, $occurrence);

            return $next;
        });
    }

    /** @param 'this'|'following'|'all' $scope */
    public function delete(CalendarEvent $event, string $scope = 'all', ?CarbonImmutable $occurrence = null): void
    {
        DB::transaction(function () use ($event, $scope, $occurrence) {
            if ($event->series_id) {
                if ($scope === 'this') {
                    // A changed occurrence: gone, and its place in the series with it.
                    $series = $event->series;
                    $series->exdates = [...($series->exdates ?? []), $event->original_start->toIso8601ZuluString()];
                    $series->save();
                    $event->delete();

                    return;
                }
                $this->delete($event->series, $scope, $event->original_start);

                return;
            }
            if (! $event->rrule || $scope === 'all' || ($occurrence && $occurrence->lessThanOrEqualTo($event->starts_at))) {
                $event->delete();

                return;
            }
            if ($scope === 'this') {
                $event->exdates = [...($event->exdates ?? []), $occurrence->toIso8601ZuluString()];
                $event->save();

                return;
            }
            $event->overrides()->where('original_start', '>=', $occurrence)->delete();
            $this->endBefore($event, $occurrence);
        });
    }

    /** @param array<string, mixed> $data */
    private function fill(CalendarEvent $event, array $data): void
    {
        $allDay = (bool) ($data['all_day'] ?? $event->all_day);
        foreach (['title', 'description', 'location', 'color', 'visibility', 'reminders', 'status', 'kind', 'auto_decline', 'decline_message', 'meeting_code'] as $field) {
            if (array_key_exists($field, $data)) {
                $event->{$field} = $data[$field];
            }
        }
        $event->title ??= '';
        if (array_key_exists('busy', $data)) {
            $event->busy = (bool) $data['busy'];
        }
        $event->all_day = $allDay;
        $event->timezone = $data['timezone'] ?? $event->timezone ?? 'UTC';
        if (isset($data['start'])) {
            $event->starts_at = self::time($data['start'], $allDay);
        }
        if (isset($data['end'])) {
            $event->ends_at = self::time($data['end'], $allDay);
        }
        if (! $event->ends_at || $event->ends_at->lessThanOrEqualTo($event->starts_at)) {
            $event->ends_at = $allDay ? $event->starts_at->addDay() : $event->starts_at->addHour();
        }
        if (array_key_exists('rrule', $data)) {
            $event->rrule = $data['rrule'] ? self::validRule((string) $data['rrule'], $event) : null;
        }
        $event->until_at = $event->rrule ? Occurrences::seriesEnd($event) : null;
    }

    /** An all-day event's dates are midnight UTC; times are taken as given (with their offset) and kept in UTC. */
    private static function time(string $value, bool $allDay): CarbonImmutable
    {
        return $allDay ? CarbonImmutable::parse(substr($value, 0, 10), 'UTC')->startOfDay() : CarbonImmutable::parse($value)->utc();
    }

    private static function validRule(string $rule, CalendarEvent $event): string
    {
        $rule = strtoupper(trim(preg_replace('/^RRULE:/i', '', $rule)));
        try {
            if (! preg_match('/(^|;)FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;|$)/', $rule)) {
                throw new \InvalidArgumentException('FREQ');
            }
            new RRuleIterator($rule, DateTimeImmutable::createFromInterface($event->starts_at ?? CarbonImmutable::now()));
        } catch (Throwable) {
            throw ValidationException::withMessages(['rrule' => 'That repeat rule isn’t valid.']);
        }

        return $rule;
    }

    private static function withoutEnd(string $rule): string
    {
        return implode(';', array_filter(explode(';', $rule), fn ($part) => ! preg_match('/^(UNTIL|COUNT)=/i', $part)));
    }

    /** The series stops before an occurrence. */
    private function endBefore(CalendarEvent $event, CarbonImmutable $occurrence): void
    {
        $until = $event->all_day ? $occurrence->subDay()->format('Ymd') : $occurrence->subSecond()->utc()->format('Ymd\THis\Z');
        $event->rrule = self::withoutEnd($event->rrule).';UNTIL='.$until;
        $event->until_at = Occurrences::seriesEnd($event);
        $event->sequence++;
        $event->save();
    }
}
