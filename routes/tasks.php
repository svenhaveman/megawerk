<?php

use App\Http\Controllers\Tasks\TaskController;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->prefix('tasks')->name('tasks.')->group(function () {
    Route::get('/', [TaskController::class, 'index'])->name('index');
    Route::get('due', [TaskController::class, 'due'])->name('due');
    Route::post('lists', [TaskController::class, 'storeList'])->name('lists.store');
    Route::patch('lists/{list}', [TaskController::class, 'updateList'])->name('lists.update');
    Route::delete('lists/{list}', [TaskController::class, 'destroyList'])->name('lists.destroy');
    Route::delete('lists/{list}/completed', [TaskController::class, 'clearCompleted'])->name('lists.clear');
    Route::post('/', [TaskController::class, 'store'])->name('store');
    Route::patch('{task}', [TaskController::class, 'update'])->name('update');
    Route::delete('{task}', [TaskController::class, 'destroy'])->name('destroy');
});
