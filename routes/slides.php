<?php

use App\Http\Controllers\Docs\CollabController;
use App\Http\Controllers\Docs\CommentController;
use App\Http\Controllers\Docs\VersionController;
use App\Http\Controllers\Slides\PresentationController;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->prefix('slides')->name('slides.')->group(function () {
    Route::get('/', [PresentationController::class, 'index'])->name('index');
    Route::post('/', [PresentationController::class, 'store'])->name('store');
    Route::post('import/{item}', [PresentationController::class, 'import'])->name('import');
    Route::get('{item}', [PresentationController::class, 'show'])->name('show');
    Route::post('{item}/copy', [PresentationController::class, 'copy'])->name('copy');
    Route::put('{item}/content', [PresentationController::class, 'update'])->name('update');
    Route::post('{item}/images', [PresentationController::class, 'storeImage'])->name('images.store');
    Route::post('{item}/collab-token', [CollabController::class, 'token'])->name('collab-token');

    // Shared with Docs and Sheets: the controllers serve every kind of editable item.
    Route::get('{item}/versions', [VersionController::class, 'index'])->name('versions.index');
    Route::post('{item}/versions', [VersionController::class, 'store'])->name('versions.store');
    Route::get('{item}/versions/{version}', [VersionController::class, 'show'])->name('versions.show');
    Route::patch('{item}/versions/{version}', [VersionController::class, 'update'])->name('versions.update');
    Route::post('{item}/versions/{version}/copy', [VersionController::class, 'copy'])->name('versions.copy');

    Route::get('{item}/comments', [CommentController::class, 'index'])->name('comments.index');
    Route::post('{item}/comments', [CommentController::class, 'store'])->name('comments.store');
    Route::post('{item}/comments/{comment}/replies', [CommentController::class, 'reply'])->name('comments.reply');
    Route::patch('{item}/comments/{comment}', [CommentController::class, 'update'])->name('comments.update');
    Route::delete('{item}/comments/{comment}', [CommentController::class, 'destroy'])->name('comments.destroy');
    Route::post('{item}/comments/{comment}/resolve', [CommentController::class, 'resolve'])->name('comments.resolve');
    Route::post('{item}/comments/{comment}/reopen', [CommentController::class, 'reopen'])->name('comments.reopen');
});
