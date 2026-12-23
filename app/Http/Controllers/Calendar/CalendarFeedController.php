<?php

namespace App\Http\Controllers\Calendar;

use App\Http\Controllers\Controller;
use App\Models\Calendar;
use App\Models\CalendarEvent;
use App\Support\Calendar\Calendars;
use App\Support\Calendar\Feeds;
use App\Support\Calendar\ICalendar;
use App\Support\Calendar\Importer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;

/** Calendars in and out as .ics: export, import, a secret address, and subscribing to feeds. */
class CalendarFeedController extends Controller
{
    public function export(Request $request, Calendar $calendar): Response
    {
        $role = Calendars::role($request->user(), $calendar);
        abort_unless(in_array($role, ['owner', 'writer', 'reader'], true), 404);

        return $this->ics($calendar, Str::slug($calendar->name ?: 'calendar').'.ics', $role !== 'reader');
    }

    public function import(Request $request, Calendar $calendar): JsonResponse
    {
        abort_unless(Calendars::canEdit($request->user(), $calendar), 403);
        $file = $request->validate(['file' => ['required', 'file', 'max:10240']])['file'];
        $groups = Importer::grouped((string) file_get_contents($file->getRealPath()));
        abort_if($groups === [], 422, 'No events found in that file.');
        foreach ($groups as $events) {
            Importer::save($calendar, $events, $request->user(), null, 'names');
        }

        return response()->json(['imported' => count($groups)]);
    }

    /** The secret iCal address: anyone with it sees the calendar, so it can be reset. */
    public function feedAddress(Request $request, Calendar $calendar): JsonResponse
    {
        abort_unless($calendar->user_id === $request->user()->id, 404);
        if ($request->isMethod('delete')) {
            $calendar->forceFill(['feed_token' => null])->save();

            return response()->json(['url' => null]);
        }
        if ($request->isMethod('post') || ! $calendar->feed_token) {
            $calendar->forceFill(['feed_token' => Str::random(48)])->save();
        }

        return response()->json(['url' => route('calendar.feed', $calendar->feed_token.'.ics')]);
    }

    public function feed(string $token): Response
    {
        $calendar = Calendar::where('feed_token', preg_replace('/\.ics$/', '', $token))->first();
        abort_unless($calendar, 404);

        return $this->ics($calendar, null);
    }

    /** Add a calendar from elsewhere by its address (https:// or webcal://). */
    public function subscribe(Request $request, Feeds $feeds): JsonResponse
    {
        $data = $request->validate(['url' => ['required', 'string', 'max:2048', 'regex:#^(https?|webcals?)://#i'], 'name' => ['nullable', 'string', 'max:255']]);
        $calendar = Calendar::create([
            'organization_id' => $request->user()->current_organization_id,
            'user_id' => $request->user()->id,
            'name' => ($data['name'] ?? null) ?: (parse_url($data['url'], PHP_URL_HOST) ?: 'Calendar'),
            'color' => Calendars::COLORS[6],
            'timezone' => 'UTC',
            'org_access' => null,
            'source_url' => $data['url'],
        ]);
        try {
            $count = $feeds->sync($calendar);
        } catch (\Throwable $error) {
            $calendar->delete();
            throw $error;
        }

        return response()->json(['id' => $calendar->id, 'events' => $count], 201);
    }

    /** @param  bool  $private  whether private events come with their details; otherwise they only say "Busy", as on screen */
    private function ics(Calendar $calendar, ?string $download, bool $private = true): Response
    {
        $events = CalendarEvent::where('calendar_id', $calendar->id)->whereNull('series_id')->where('status', '!=', 'cancelled')
            ->with('attendees', 'overrides.attendees')->get();
        if (! $private) {
            $events->concat($events->flatMap->overrides)->where('visibility', 'private')->each(
                fn (CalendarEvent $event) => $event->forceFill(['title' => 'Busy', 'description' => null, 'location' => null, 'meeting_code' => null])->setRelation('attendees', $event->attendees()->getRelated()->newCollection())
            );
        }

        return response(ICalendar::export($events, $calendar->name), 200, array_filter([
            'Content-Type' => 'text/calendar; charset=utf-8',
            'Content-Disposition' => $download ? 'attachment; filename="'.$download.'"' : null,
            'Cache-Control' => 'private, max-age=300',
        ]));
    }
}
