<?php

use App\Http\Controllers\Docs\CollabController;
use App\Http\Controllers\Docs\CommentController;
use App\Http\Controllers\Docs\DocumentController;
use App\Http\Controllers\Docs\VersionController;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->prefix('docs')->name('docs.')->group(function () {
    Route::get('/', [DocumentController::class, 'index'])->name('index');
    Route::post('/', [DocumentController::class, 'store'])->name('store');
    Route::post('import/{item}', [DocumentController::class, 'import'])->name('import');
    Route::get('{item}', [DocumentController::class, 'show'])->name('show');
    Route::put('{item}/content', [DocumentController::class, 'update'])->name('update');
    Route::post('{item}/copy', [DocumentController::class, 'copy'])->name('copy');
    Route::post('{item}/images', [DocumentController::class, 'storeImage'])->name('images.store');
    Route::post('{item}/collab-token', [CollabController::class, 'token'])->name('collab-token');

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
