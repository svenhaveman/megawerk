<?php

use App\Http\Controllers\Settings\ConnectedAppsController;
use App\Http\Controllers\Settings\PasswordController;
use App\Http\Controllers\Settings\ProfileController;
use App\Http\Controllers\Settings\TwoFactorController;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::middleware('auth')->group(function () {
    Route::redirect('settings', 'settings/profile');

    Route::get('settings/profile', [ProfileController::class, 'edit'])->name('profile.edit');
    Route::patch('settings/profile', [ProfileController::class, 'update'])->name('profile.update');
    Route::delete('settings/profile', [ProfileController::class, 'destroy'])->middleware('throttle:10,1,password-check')->name('profile.destroy');

    Route::get('settings/password', [PasswordController::class, 'edit'])->name('password.edit');
    Route::put('settings/password', [PasswordController::class, 'update'])->middleware('throttle:10,1,password-check')->name('password.update');
    Route::post('settings/devices/sign-out', [PasswordController::class, 'signOutOthers'])->middleware('throttle:10,1,password-check')->name('devices.sign-out');
    Route::post('settings/two-factor', [TwoFactorController::class, 'start'])->name('two-factor.start');
    Route::post('settings/two-factor/confirm', [TwoFactorController::class, 'confirm'])->middleware('throttle:10,1,password-check')->name('two-factor.confirm');
    Route::post('settings/two-factor/recovery-codes', [TwoFactorController::class, 'regenerate'])->middleware('throttle:10,1,password-check')->name('two-factor.recovery-codes');
    Route::delete('settings/two-factor', [TwoFactorController::class, 'destroy'])->middleware('throttle:10,1,password-check')->name('two-factor.destroy');

    Route::get('settings/connected-apps', [ConnectedAppsController::class, 'index'])->name('connected-apps.index');
    Route::delete('settings/connected-apps/{connection}', [ConnectedAppsController::class, 'destroy'])->name('connected-apps.destroy');

    Route::get('settings/appearance', function () {
        return Inertia::render('settings/appearance');
    })->name('appearance');
});
