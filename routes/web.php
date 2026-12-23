<?php

use App\Http\Controllers\Help\HelpController;
use App\Http\Controllers\Notifications\NotificationController;
use App\Http\Controllers\PublicShare\PublicShareController;
use App\Http\Controllers\Search\SearchController;
use App\Support\Demo;
use App\Support\Edition;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::get('/', function (Request $request) {
    if ($request->user()) {
        return to_route('drive.index');
    }

    // The marketing page is for the hosted service; a self-hosted install opens on sign-in, or first-run set-up.
    if (! Edition::isCloud()) {
        return to_route(Edition::registrationOpen() ? 'register' : 'login');
    }

    return Inertia::render('welcome', ['demo' => Demo::summary()]);
})->name('home');

Route::middleware(['auth'])->group(function () {
    Route::redirect('dashboard', '/drive')->name('dashboard');
});

require __DIR__.'/drive.php';
require __DIR__.'/docs.php';
require __DIR__.'/sheets.php';
require __DIR__.'/slides.php';
require __DIR__.'/contacts.php';
require __DIR__.'/tasks.php';

// How everything works, for everyone (no account needed).
Route::middleware('throttle:120,1')->group(function () {
    Route::get('help', [HelpController::class, 'index'])->name('help.index');
    Route::get('help/{page}', [HelpController::class, 'show'])->where('page', '[a-z0-9-]+')->name('help.show');
});

Route::get('search', SearchController::class)->middleware('auth')->name('search');
Route::middleware('auth')->group(function () {
    Route::get('notifications', [NotificationController::class, 'index'])->name('notifications.index');
    Route::post('notifications/read', [NotificationController::class, 'read'])->name('notifications.read');
});

// Anyone with the link: shared items, read-only, no account needed.
Route::middleware('throttle:120,1')->prefix('s/{token}')->name('public.')->group(function () {
    Route::get('/', [PublicShareController::class, 'show'])->name('show');
    Route::get('items/{item}', [PublicShareController::class, 'show'])->name('item');
    Route::get('raw/{item}', [PublicShareController::class, 'raw'])->name('raw');
    Route::get('export/{item?}', [PublicShareController::class, 'export'])->name('export');
});
require __DIR__.'/mail.php';
require __DIR__.'/calendar.php';
require __DIR__.'/meet.php';
require __DIR__.'/organization.php';
require __DIR__.'/platform.php';
require __DIR__.'/settings.php';
require __DIR__.'/auth.php';
