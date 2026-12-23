<?php

namespace App\Support\Calendar;

use App\Models\Calendar;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Models\Mailbox;
use App\Models\MailMessage;
use App\Models\User;
use App\Notifications\Notice;
use App\Support\Mail\Postman;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

/**
 * Invitations by email, as every calendar app understands them: each guest gets a message from the
 * organizer with the event as an .ics file and Yes / No / Maybe links. Answers, invitations and
 * cancellations from elsewhere come back the same way and update the calendar.
 */
class Invitations
{
    public function __construct(private Postman $postman) {}

    /**
     * Send the guests a REQUEST (new or changed) or CANCEL.
     *
     * @param  array<int, string>|null  $only  just these guests (newly added ones, say)
     */
    public function send(CalendarEvent $event, string $method = 'REQUEST', ?array $only = null, bool $update = false): int
    {
        $series = ($event->series ?? $event)->loadMissing('attendees', 'overrides.attendees');
        $organizer = $series->organizer_id ? User::find($series->organizer_id) : null;
        $calendar = $series->calendar;
        // Colleagues also hear about it in MegaWerk itself.
        if ($organizer) {
            $this->notifyColleagues($series, $organizer, $method, $only, $update);
        }
        $mailbox = $organizer ? Mailbox::where('organization_id', $calendar->organization_id)->where('user_id', $organizer->id)->first() : null;
        if (! $mailbox) {
            return 0;
        }
        $ics = ICalendar::build($series, $method, $mailbox->address, $organizer->name);
        $sent = 0;
        foreach ($series->attendees->where('organizer', false) as $attendee) {
            if ($only !== null && ! in_array($attendee->email, $only, true)) {
                continue;
            }
            $subject = match (true) {
                $method === 'CANCEL' => 'Cancelled event: ',
                $update => 'Updated invitation: ',
                default => 'Invitation: ',
            }.$series->title.' @ '.self::when($series);
            $this->mail($mailbox, $attendee->email, $attendee->name, $subject, self::html($series, $attendee, $method, $organizer->name), $ics, $method);
            $sent++;
        }

        return $sent;
    }

    /** @param  array<int, string>|null  $only */
    private function notifyColleagues(CalendarEvent $series, User $organizer, string $method, ?array $only, bool $update): void
    {
        $title = $series->title ?: '(No title)';
        $url = route('calendar.index', ['date' => $series->starts_at->setTimezone($series->timezone ?: 'UTC')->toDateString()]);
        $series->attendees->where('organizer', false)->whereNotNull('user_id')
            ->filter(fn ($attendee) => $only === null || in_array($attendee->email, $only, true))
            ->each(fn ($attendee) => User::find($attendee->user_id)?->notify(new Notice(
                $method === 'CANCEL' ? 'cancelled' : ($update ? 'updated' : 'invited'),
                match (true) {
                    $method === 'CANCEL' => "{$organizer->name} cancelled “{$title}”",
                    $update => "{$organizer->name} changed “{$title}”",
                    default => "{$organizer->name} invited you to “{$title}”",
                },
                $url,
                'calendar',
                self::when($series),
                $organizer->name,
            )));
    }

    /** A guest answered in MegaWerk an invitation from elsewhere: the organizer gets a REPLY. */
    public function reply(CalendarEvent $event, User $guest): void
    {
        $series = $event->series ?? $event;
        $organizer = $series->attendees()->where('organizer', true)->first();
        $attendee = $series->attendees()->where('user_id', $guest->id)->where('organizer', false)->first();
        $mailbox = Mailbox::where('organization_id', $series->calendar->organization_id)->where('user_id', $guest->id)->first();
        if ($series->organizer_id || ! $organizer || ! $attendee || ! $mailbox) {
            return;
        }
        $answer = ['accepted' => 'Accepted', 'declined' => 'Declined', 'tentative' => 'Tentatively accepted'][$attendee->response] ?? 'Replied';
        $this->mail(
            $mailbox,
            $organizer->email,
            $organizer->name,
            "{$answer}: {$series->title} @ ".self::when($series),
            '<p>'.e($guest->name).' has '.strtolower($answer).' this invitation.</p>',
            ICalendar::reply($series, $attendee, $organizer->email),
            'REPLY',
        );
    }

    /** An iTIP message arrived in a mailbox (as an .ics part): add, update, answer or cancel the event. */
    /** @param  ?string  $sender  who it's from, when the message's checks show it really is; null when they don't */
    public function received(Mailbox $mailbox, string $ics, ?string $sender = null): void
    {
        $message = ICalendar::parse($ics);
        if (! $message || ! $message['events']) {
            return;
        }
        $owner = $mailbox->owner;
        $mine = Calendar::where('organization_id', $mailbox->organization_id)->where('user_id', $owner->id)->pluck('id');
        $addresses = array_map('strtolower', [$owner->email, $mailbox->address, ...$mailbox->aliases()->pluck('address')]);

        foreach ($message['events'] as $data) {
            // Invitations between MegaWerk users are already in everyone's calendar.
            if ($message['method'] !== 'REPLY' && CalendarEvent::where('uid', $data['uid'])->whereNotNull('organizer_id')->exists()) {
                continue;
            }
            match ($message['method']) {
                'REQUEST' => $this->invited($mailbox, $owner, $data, $addresses),
                // Only the organizer calls it off.
                'CANCEL' => CalendarEvent::whereIn('calendar_id', $mine)->where('uid', $data['uid'])->whereNull('organizer_id')
                    ->whereHas('attendees', fn ($query) => $query->where('organizer', true)->where('email', (string) $sender))
                    ->when($data['recurrence_id'], fn ($query) => $query->where('original_start', $data['recurrence_id']), fn ($query) => $query->whereNull('series_id'))
                    ->get()->each->delete(),
                'REPLY' => $this->answered($owner, $data, $sender),
                default => null,
            };
        }
    }

    /** Where and when, as an invitation says it. */
    public static function when(CalendarEvent $event): string
    {
        if ($event->all_day) {
            return $event->starts_at->format('D j M Y');
        }
        $start = $event->starts_at->setTimezone($event->timezone);

        return $start->format('D j M Y H:i').' – '.$event->ends_at->setTimezone($event->timezone)->format('H:i').' ('.$start->format('T').')';
    }

    private function invited(Mailbox $mailbox, User $owner, array $data, array $addresses): void
    {
        $primary = Calendars::primary($owner->setRelation('currentOrganization', $mailbox->organization)->forceFill(['current_organization_id' => $mailbox->organization_id]));
        $existing = CalendarEvent::where('calendar_id', $primary->id)->where('uid', $data['uid'])->whereNull('series_id')->first();
        if ($data['recurrence_id']) {
            if (! $existing) {
                return;
            }
            $event = $existing->overrides()->where('original_start', $data['recurrence_id'])->first()
                ?? new CalendarEvent(['calendar_id' => $primary->id, 'uid' => $data['uid'], 'series_id' => $existing->id, 'original_start' => $data['recurrence_id']]);
        } else {
            $event = $existing ?? new CalendarEvent(['calendar_id' => $primary->id, 'uid' => $data['uid']]);
        }
        if ($event->exists && $data['sequence'] < $event->sequence) {
            return;
        }
        $event->fill([
            'title' => $data['title'],
            'description' => $data['description'],
            'location' => $data['location'],
            'all_day' => $data['all_day'],
            'starts_at' => $data['start'],
            'ends_at' => $data['end'],
            'timezone' => $data['timezone'],
            'rrule' => $data['recurrence_id'] ? null : $data['rrule'],
            'exdates' => $data['exdates'],
            'sequence' => $data['sequence'],
            'status' => $data['status'] === 'cancelled' ? 'cancelled' : 'confirmed',
            'organizer_id' => null,
        ]);
        $event->until_at = $event->rrule ? Occurrences::seriesEnd($event) : null;
        $event->save();

        $answers = $event->attendees()->pluck('response', 'email');
        $event->attendees()->delete();
        if ($data['organizer']) {
            $event->attendees()->create([...$data['organizer'], 'organizer' => true, 'response' => 'accepted']);
        }
        foreach ($data['attendees'] as $attendee) {
            if ($attendee['email'] === ($data['organizer']['email'] ?? null)) {
                continue;
            }
            $you = in_array($attendee['email'], $addresses, true);
            // Your answer is yours: an updated invitation doesn't reset it. Out of office, it's no.
            $declines = $you && ! isset($answers[$attendee['email']]) && ! $data['recurrence_id'] && CalendarSettings::declines($owner, $data['start'], $data['end']);
            $event->attendees()->create([
                ...$attendee,
                'user_id' => $you ? $owner->id : null,
                'response' => $you ? ($declines ? 'declined' : ($answers[$attendee['email']] ?? 'needs_action')) : $attendee['response'],
            ]);
            if ($declines) {
                $this->reply($event, $owner);
            }
        }
    }

    /** Guests answer for themselves only. */
    private function answered(User $organizer, array $data, ?string $sender): void
    {
        $series = CalendarEvent::where('uid', $data['uid'])->where('organizer_id', $organizer->id)->whereNull('series_id')->first();
        if (! $series) {
            return;
        }
        foreach (array_filter($data['attendees'], fn ($attendee) => $attendee['email'] === $sender) as $attendee) {
            CalendarAttendee::whereIn('event_id', [$series->id, ...$series->overrides()->pluck('id')])
                ->where('email', $attendee['email'])->where('organizer', false)->update(['response' => $attendee['response']]);
        }
    }

    /** One message from a mailbox with an .ics file; the sender's own copy isn't kept. */
    private function mail(Mailbox $from, string $to, ?string $name, string $subject, string $html, string $ics, string $method): void
    {
        $disk = config('drive.disk');
        $path = 'mail/'.$from->id.'/'.Str::ulid();
        Storage::disk($disk)->put($path, $ics);
        $draft = new MailMessage;
        $draft->forceFill(['mailbox_id' => $from->id])->fill([
            'thread_id' => (string) Str::ulid(), 'message_id' => '<'.Str::ulid().'@invite>', 'from_email' => $from->address,
            'to' => [], 'cc' => [], 'bcc' => [], 'subject' => $subject, 'labels' => [MailMessage::DRAFT], 'read' => true, 'sent_at' => now(),
        ])->save();
        $draft->attachments()->create(['name' => strtolower($method) === 'reply' ? 'reply.ics' : 'invite.ics', 'mime_type' => 'text/calendar', 'size' => strlen($ics), 'disk' => $disk, 'path' => $path]);
        $sent = $this->postman->send($from, ['to' => [['email' => $to, 'name' => $name]], 'subject' => $subject, 'html' => $html], $draft->fresh());
        $sent->load('attachments')->purge();
    }

    private static function html(CalendarEvent $event, CalendarAttendee $attendee, string $method, string $organizer): string
    {
        $link = fn (string $response) => URL::signedRoute('calendar.invitations.show', ['attendee' => $attendee->id, 'response' => $response]);
        $guests = $event->attendees->map(fn ($guest) => e($guest->name ?: $guest->email).($guest->organizer ? ' (organizer)' : ''))->implode('<br>');
        $buttons = $method === 'CANCEL' ? '<p><b>This event has been cancelled.</b></p>' : '<p>Going? '
            .'<a href="'.e($link('accepted')).'">Yes</a> · <a href="'.e($link('declined')).'">No</a> · <a href="'.e($link('tentative')).'">Maybe</a></p>';

        return '<h2>'.e($event->title ?: '(No title)').'</h2>'
            .'<p><b>When</b><br>'.e(self::when($event)).($event->rrule ? '<br>'.e(self::repeats($event->rrule)) : '').'</p>'
            .($event->location ? '<p><b>Where</b><br>'.e($event->location).'</p>' : '')
            .($event->meeting_code ? '<p><b>Video call</b><br><a href="'.e(route('meet.show', $event->meeting_code)).'">Join with '.e(config('app.name')).' Meet</a><br>'.e(route('meet.show', $event->meeting_code)).'</p>' : '')
            .'<p><b>Guests</b><br>'.$guests.'</p>'
            .($event->description ? '<p>'.nl2br(e($event->description)).'</p>' : '')
            .$buttons
            .'<p style="color:#5f6368">Invitation from '.e($organizer).' with '.e(config('app.name')).' Calendar.</p>';
    }

    private static function repeats(string $rule): string
    {
        $parts = collect(explode(';', $rule))->mapWithKeys(fn ($part) => [Str::before($part, '=') => Str::after($part, '=')]);

        return 'Repeats '.strtolower(['DAILY' => 'daily', 'WEEKLY' => 'weekly', 'MONTHLY' => 'monthly', 'YEARLY' => 'yearly'][$parts['FREQ'] ?? ''] ?? '');
    }
}
