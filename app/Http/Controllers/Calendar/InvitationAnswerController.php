<?php

namespace App\Http\Controllers\Calendar;

use App\Http\Controllers\Controller;
use App\Models\CalendarAttendee;
use App\Models\CalendarEvent;
use App\Support\Calendar\Invitations;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\URL;
use Illuminate\Validation\Rule;

/**
 * Yes / No / Maybe from an invitation email, for guests with or without an account. The links are
 * signed for one guest; the page they open asks for a click, since link scanners open links.
 */
class InvitationAnswerController extends Controller
{
    public function show(CalendarAttendee $attendee, string $response): Response
    {
        abort_unless(in_array($response, ['accepted', 'declined', 'tentative'], true), 404);

        return $this->page($attendee, $response, false);
    }

    public function answer(Request $request, CalendarAttendee $attendee): Response
    {
        $response = $request->validate(['response' => ['required', Rule::in(['accepted', 'declined', 'tentative'])]])['response'];
        $event = CalendarEvent::findOrFail($attendee->event_id);
        $series = $event->series ?? $event;
        CalendarAttendee::whereIn('event_id', [$series->id, ...$series->overrides()->pluck('id')])
            ->where('email', $attendee->email)->where('organizer', false)->update(['response' => $response]);

        return $this->page($attendee->fresh(), $response, true);
    }

    private function page(CalendarAttendee $attendee, string $response, bool $saved): Response
    {
        $event = CalendarEvent::findOrFail($attendee->event_id);

        return response()->view('calendar-answer', [
            'event' => $event,
            'when' => Invitations::when($event),
            'attendee' => $attendee,
            'response' => $response,
            'saved' => $saved,
            'action' => URL::signedRoute('calendar.invitations.answer', ['attendee' => $attendee->id]),
        ]);
    }
}
