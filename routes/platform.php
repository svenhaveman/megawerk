<?php

use App\Http\Controllers\Platform\OrganizationController;
use App\Http\Controllers\Platform\OverviewController;
use App\Http\Controllers\Platform\SignUpController;
use Illuminate\Support\Facades\Route;

// The platform console of an install with several organizations: for the people who run it, not organizations' admins. 404 to everyone else.
Route::middleware(['auth', 'platform'])->prefix('platform')->name('platform.')->group(function () {
    Route::get('/', OverviewController::class)->name('overview');
    Route::get('organizations', [OrganizationController::class, 'index'])->name('organizations.index');
    Route::get('organizations/{organization}', [OrganizationController::class, 'show'])->name('organizations.show');
    Route::put('sign-ups', SignUpController::class)->name('sign-ups');
});
