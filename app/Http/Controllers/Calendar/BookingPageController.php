<?php

namespace App\Http\Controllers\Calendar;

use App\Http\Controllers\Controller;
use App\Models\BookingPage;
use App\Models\Calendar;
use App\Support\Calendar\Calendars;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Your appointment schedules: make a booking page, set its hours, share its link, see what's booked. */
class BookingPageController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();

        return response()->json(['pages' => BookingPage::where('organization_id', $user->current_organization_id)->where('user_id', $user->id)->latest()->get()->map(fn (BookingPage $page) => $this->present($page))]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        $data = $this->validated($request);
        // Fresh, so the defaults (buffers, open for bookings) come back filled in.
        $page = BookingPage::create([...$data, 'organization_id' => $user->current_organization_id, 'user_id' => $user->id, 'slug' => Str::lower(Str::random(12))])->refresh();

        return response()->json($this->present($page), 201);
    }

    public function update(Request $request, BookingPage $page): JsonResponse
    {
        $this->own($request, $page);
        $page->update($this->validated($request));

        return response()->json($this->present($page));
    }

    public function destroy(Request $request, BookingPage $page): JsonResponse
    {
        $this->own($request, $page);
        $page->delete();

        return response()->json(['ok' => true]);
    }

    private function present(BookingPage $page): array
    {
        return [
            ...$page->only('id', 'calendar_id', 'title', 'description', 'duration', 'buffer_before', 'buffer_after', 'availability', 'timezone', 'min_notice', 'max_days', 'max_per_day', 'location', 'active'),
            'url' => route('booking.show', $page->slug),
            'upcoming' => $page->bookings()->where('starts_at', '>=', now())->where('status', '!=', 'cancelled')->count(),
        ];
    }

    private function own(Request $request, BookingPage $page): void
    {
        abort_unless($page->user_id === $request->user()->id && $page->organization_id === $request->user()->current_organization_id, 404);
    }

    private function validated(Request $request): array
    {
        $data = $request->validate([
            'calendar_id' => ['required', 'string'],
            'title' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:2000'],
            'duration' => ['required', 'integer', Rule::in([15, 20, 30, 45, 60, 90, 120, 180, 240])],
            'buffer_before' => ['sometimes', 'integer', 'min:0', 'max:240'],
            'buffer_after' => ['sometimes', 'integer', 'min:0', 'max:240'],
            'availability' => ['required', 'array'],
            'availability.*' => ['array', 'max:6'],
            'availability.*.*' => ['array', 'size:2'],
            'availability.*.*.*' => ['string', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'timezone' => ['required', 'timezone:all'],
            'min_notice' => ['sometimes', 'integer', 'min:0', 'max:43200'],
            'max_days' => ['sometimes', 'integer', 'min:1', 'max:365'],
            'max_per_day' => ['nullable', 'integer', 'min:1', 'max:100'],
            'location' => ['nullable', 'string', 'max:255'],
            'active' => ['sometimes', 'boolean'],
        ]);
        $calendar = Calendar::findOrFail($data['calendar_id']);
        abort_unless($calendar->user_id === $request->user()->id && $calendar->organization_id === $request->user()->current_organization_id && ! $calendar->source_url && Calendars::canEdit($request->user(), $calendar), 403);
        foreach ($data['availability'] as $weekday => $windows) {
            if (! in_array((string) $weekday, ['1', '2', '3', '4', '5', '6', '7'], true)) {
                throw ValidationException::withMessages(['availability' => 'Hours are per weekday, 1 (Monday) to 7 (Sunday).']);
            }
            foreach ($windows as [$open, $close]) {
                if ($open >= $close) {
                    throw ValidationException::withMessages(['availability' => 'Each time range has to end after it starts.']);
                }
            }
        }

        return $data;
    }
}
