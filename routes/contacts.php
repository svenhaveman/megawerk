<?php

use App\Http\Controllers\Contacts\ContactController;
use App\Http\Controllers\Contacts\LabelController;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->prefix('contacts')->name('contacts.')->group(function () {
    Route::get('/', [ContactController::class, 'index'])->name('index');
    Route::get('labels/{label}', [ContactController::class, 'label'])->name('label');
    Route::get('export', [ContactController::class, 'export'])->name('export');
    Route::get('birthdays', [ContactController::class, 'birthdays'])->name('birthdays');
    Route::get('{contact}/photo', [ContactController::class, 'photo'])->name('photo');
    Route::post('/', [ContactController::class, 'store'])->name('store');
    Route::post('batch', [ContactController::class, 'batch'])->name('batch');
    Route::post('merge', [ContactController::class, 'merge'])->name('merge');
    Route::post('import', [ContactController::class, 'import'])->name('import');
    Route::post('add', [ContactController::class, 'add'])->name('add');
    Route::patch('{contact}', [ContactController::class, 'update'])->name('update');
    Route::post('labels', [LabelController::class, 'store'])->name('labels.store');
    Route::patch('labels/{label}', [LabelController::class, 'update'])->name('labels.update');
    Route::delete('labels/{label}', [LabelController::class, 'destroy'])->name('labels.destroy');
    Route::get('{view}', [ContactController::class, 'index'])->whereIn('view', ['frequent', 'other', 'directory', 'merge', 'trash'])->name('view');
});
