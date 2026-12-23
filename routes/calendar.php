<?php

use App\Http\Controllers\Calendar\BookingPageController;
use App\Http\Controllers\Calendar\CalendarController;
use App\Http\Controllers\Calendar\CalendarFeedController;
use App\Http\Controllers\Calendar\CalendarSharingController;
use App\Http\Controllers\Calendar\InvitationAnswerController;
use App\Http\Controllers\Calendar\PublicBookingController;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->prefix('calendar')->name('calendar.')->group(function () {
    Route::get('/', [CalendarController::class, 'index'])->name('index');
    Route::get('events', [CalendarController::class, 'events'])->name('events');
    Route::post('events', [CalendarController::class, 'store'])->name('events.store');
    Route::get('events/{event}', [CalendarController::class, 'show'])->name('events.show');
    Route::patch('events/{event}', [CalendarController::class, 'update'])->name('events.update');
    Route::delete('events/{event}', [CalendarController::class, 'destroy'])->name('events.destroy');
    Route::post('events/{event}/respond', [CalendarController::class, 'respond'])->name('events.respond');
    Route::put('settings', [CalendarController::class, 'updateSettings'])->name('settings.update');
    Route::get('calendars/{calendar}/export', [CalendarFeedController::class, 'export'])->name('calendars.export');
    Route::post('calendars/{calendar}/import', [CalendarFeedController::class, 'import'])->name('calendars.import');
    Route::match(['get', 'post', 'delete'], 'calendars/{calendar}/feed', [CalendarFeedController::class, 'feedAddress'])->name('calendars.feed-address');
    Route::post('subscriptions/url', [CalendarFeedController::class, 'subscribe'])->name('subscriptions.url');
    Route::get('reminders', [CalendarController::class, 'reminders'])->name('reminders');
    Route::get('working-locations', [CalendarController::class, 'workingLocations'])->name('working-locations');
    Route::put('working-locations/{date}', [CalendarController::class, 'setWorkingLocation'])->name('working-locations.set');
    Route::get('people', [CalendarSharingController::class, 'people'])->name('people');
    Route::get('free-busy', [CalendarSharingController::class, 'freeBusy'])->name('free-busy');
    Route::get('booking-pages', [BookingPageController::class, 'index'])->name('booking-pages.index');
    Route::post('booking-pages', [BookingPageController::class, 'store'])->name('booking-pages.store');
    Route::patch('booking-pages/{page}', [BookingPageController::class, 'update'])->name('booking-pages.update');
    Route::delete('booking-pages/{page}', [BookingPageController::class, 'destroy'])->name('booking-pages.destroy');
    Route::get('rooms', [CalendarSharingController::class, 'rooms'])->name('rooms');
    Route::get('rooms/bookings', [CalendarSharingController::class, 'roomBookings'])->name('rooms.bookings');
    Route::get('rooms/{room}', [CalendarSharingController::class, 'roomSchedule'])->name('rooms.schedule');
    Route::post('subscriptions', [CalendarSharingController::class, 'subscribe'])->name('subscriptions.store');
    Route::delete('subscriptions/{calendar}', [CalendarSharingController::class, 'unsubscribe'])->name('subscriptions.destroy');
    Route::get('calendars/{calendar}/sharing', [CalendarSharingController::class, 'sharing'])->name('calendars.sharing');
    Route::put('calendars/{calendar}/sharing', [CalendarSharingController::class, 'share'])->name('calendars.share');
    Route::post('calendars', [CalendarController::class, 'storeCalendar'])->name('calendars.store');
    Route::patch('calendars/{calendar}', [CalendarController::class, 'updateCalendar'])->name('calendars.update');
    Route::delete('calendars/{calendar}', [CalendarController::class, 'destroyCalendar'])->name('calendars.destroy');
});

// Answering from an invitation email: signed for one guest, no account needed.
Route::middleware(['signed', 'throttle:30,1'])->group(function () {
    Route::get('calendar/invitations/{attendee}/{response}', [InvitationAnswerController::class, 'show'])->name('calendar.invitations.show');
    Route::post('calendar/invitations/{attendee}', [InvitationAnswerController::class, 'answer'])->name('calendar.invitations.answer');
});

// A calendar's secret iCal address, for apps that only read feeds.
Route::get('calendar/feeds/{token}', [CalendarFeedController::class, 'feed'])->middleware('throttle:120,1')->name('calendar.feed');

// Booking pages (appointment schedules): public, no account needed.
Route::get('book/{slug}', [PublicBookingController::class, 'show'])->middleware('throttle:60,1')->name('booking.show');
Route::get('book/{slug}/slots', [PublicBookingController::class, 'slots'])->middleware('throttle:120,1')->name('booking.slots');
Route::post('book/{slug}', [PublicBookingController::class, 'book'])->middleware('throttle:10,1')->name('booking.book');
Route::middleware(['signed', 'throttle:30,1'])->group(function () {
    Route::get('book/{slug}/bookings/{attendee}', [PublicBookingController::class, 'cancelShow'])->name('booking.cancel.show');
    Route::post('book/{slug}/bookings/{attendee}/cancel', [PublicBookingController::class, 'cancel'])->name('booking.cancel');
});
