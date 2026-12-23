<?php

use App\Http\Controllers\Meet\MeetController;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->prefix('meet')->name('meet.')->group(function () {
    Route::get('/', [MeetController::class, 'index'])->name('index');
    Route::post('/', [MeetController::class, 'store'])->middleware('throttle:30,1')->name('store');
    Route::post('find', [MeetController::class, 'find'])->name('find');
    // Hosts.
    Route::get('{meeting}/knocks', [MeetController::class, 'knocks'])->name('knocks');
    Route::post('{meeting}/knocks/{knock}', [MeetController::class, 'answer'])->name('knocks.answer');
    Route::patch('{meeting}', [MeetController::class, 'update'])->name('update');
    Route::post('{meeting}/participants/{identity}/mute', [MeetController::class, 'mute'])->name('mute');
    Route::post('{meeting}/participants/{identity}/remove', [MeetController::class, 'remove'])->name('remove');
    Route::post('{meeting}/participants/{identity}/lower-hand', [MeetController::class, 'lowerHand'])->name('lower-hand');
    Route::post('{meeting}/mute-all', [MeetController::class, 'muteAll'])->name('mute-all');
    Route::post('{meeting}/end', [MeetController::class, 'end'])->name('end');
    Route::get('{meeting}/breakouts', [MeetController::class, 'showBreakouts'])->name('breakouts.show');
    Route::post('{meeting}/recording', [MeetController::class, 'record'])->name('recording.start');
    Route::delete('{meeting}/recording', [MeetController::class, 'stopRecording'])->name('recording.stop');
    Route::put('{meeting}/breakouts', [MeetController::class, 'breakouts'])->name('breakouts');
    Route::get('{meeting}/attendance', [MeetController::class, 'attendance'])->name('attendance');
});

// Open to anyone with the link: the meeting page, joining or knocking, and waiting to be let in.
Route::prefix('meet')->name('meet.')->middleware('throttle:60,1')->group(function () {
    Route::get('knocks/{knock}', [MeetController::class, 'knock'])->name('knock');
    Route::get('{meeting}', [MeetController::class, 'show'])->where('meeting', '[a-z]{3}-[a-z]{4}-[a-z]{3}')->name('show');
    Route::post('{meeting}/join', [MeetController::class, 'join'])->middleware('throttle:20,1')->name('join');
    Route::get('{meeting}/placement', [MeetController::class, 'placement'])->where('meeting', '[a-z]{3}-[a-z]{4}-[a-z]{3}')->middleware('throttle:120,1')->name('placement');
    Route::post('{meeting}/hand', [MeetController::class, 'hand'])->where('meeting', '[a-z]{3}-[a-z]{4}-[a-z]{3}')->name('hand');
});
