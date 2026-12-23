<?php

use App\Http\Controllers\Calendar\DavController;
use App\Http\Controllers\Docs\CollabController;
use App\Http\Controllers\Mail\InboundMailController;
use App\Http\Controllers\Meet\MeetWebhookController;
use App\Http\Controllers\ScheduleController;
use Illuminate\Routing\Middleware\SubstituteBindings;
use Illuminate\Support\Facades\Route;

Route::post('internal/schedule', ScheduleController::class)->name('internal.schedule');

// For the mail server: incoming mail, authenticated with MAIL_INBOUND_SECRET.
Route::post('internal/mail/inbound', InboundMailController::class)->name('internal.mail.inbound');
Route::get('internal/mail/recipient', [InboundMailController::class, 'recipient'])->name('internal.mail.recipient');

// For the Meet media server: who joins and leaves meetings, signed with MEGAWERK_MEET_SECRET.
Route::post('internal/meet/webhook', MeetWebhookController::class)->middleware('throttle:600,1')->name('internal.meet.webhook');

// For the collaboration server only; authenticated with COLLAB_SECRET.
Route::middleware(SubstituteBindings::class)->group(function () {
    Route::get('internal/collab/documents/{item}', [CollabController::class, 'load'])->name('internal.collab.load');
    Route::put('internal/collab/documents/{item}', [CollabController::class, 'store'])->name('internal.collab.store');
    Route::put('internal/collab/documents/{item}/preview', [CollabController::class, 'preview'])->name('internal.collab.preview');
});

// CalDAV for calendar apps (signed in with an app password), and where they look for it.
Route::match(['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PROPFIND', 'PROPPATCH', 'MKCOL', 'MKCALENDAR', 'REPORT', 'COPY', 'MOVE'], 'dav/{path?}', DavController::class)
    ->where('path', '.*')->middleware('throttle:600,1')->name('dav');
Route::redirect('.well-known/caldav', '/dav/', 301);
Route::redirect('.well-known/carddav', '/dav/', 301);
