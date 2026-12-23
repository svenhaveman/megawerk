<?php

use App\Http\Controllers\Drive\AccessRequestController;
use App\Http\Controllers\Drive\BatchController;
use App\Http\Controllers\Drive\DriveController;
use App\Http\Controllers\Drive\FileVersionController;
use App\Http\Controllers\Drive\FolderController;
use App\Http\Controllers\Drive\ItemController;
use App\Http\Controllers\Drive\PreviewController;
use App\Http\Controllers\Drive\ShareController;
use App\Http\Controllers\Drive\UploadController;
use App\Http\Controllers\Drive\ZipController;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->prefix('drive')->name('drive.')->group(function () {
    Route::get('/', [DriveController::class, 'index'])->name('index');
    Route::get('folders/{folder}', [DriveController::class, 'folder'])->name('folder');
    Route::get('shared', [DriveController::class, 'shared'])->name('shared');
    Route::get('recent', [DriveController::class, 'recent'])->name('recent');
    Route::get('starred', [DriveController::class, 'starred'])->name('starred');
    Route::get('trash', [DriveController::class, 'trash'])->name('trash');
    Route::get('search', [DriveController::class, 'search'])->name('search');

    Route::post('folders', [FolderController::class, 'store'])->name('folders.store');
    Route::post('folders/tree', [FolderController::class, 'tree'])->name('folders.tree');
    Route::post('items/batch', BatchController::class)->name('items.batch');
    Route::get('download', ZipController::class)->name('zip');

    Route::post('uploads', [UploadController::class, 'store'])->name('uploads.store');
    Route::post('uploads/{item}/complete', [UploadController::class, 'complete'])->name('uploads.complete');

    Route::get('items/{item}/download', [ItemController::class, 'download'])->name('items.download');
    Route::get('items/{item}/thumbnail', [PreviewController::class, 'thumbnail'])->name('items.thumbnail');
    Route::get('items/{item}/preview', [PreviewController::class, 'preview'])->name('items.preview');
    Route::get('items/{item}/details', [DriveController::class, 'details'])->name('items.details');
    Route::get('activity', [DriveController::class, 'activity'])->name('activity');
    Route::get('items/{item}/file-versions', [FileVersionController::class, 'index'])->name('file-versions.index');
    Route::post('items/{item}/file-versions', [FileVersionController::class, 'store'])->name('file-versions.store');
    Route::post('items/{item}/file-versions/{upload}/complete', [FileVersionController::class, 'complete'])->name('file-versions.complete');
    Route::get('items/{item}/file-versions/{version}/download', [FileVersionController::class, 'download'])->name('file-versions.download');
    Route::post('items/{item}/file-versions/{version}/restore', [FileVersionController::class, 'restore'])->name('file-versions.restore');
    Route::delete('items/{item}/file-versions/{version}', [FileVersionController::class, 'destroy'])->name('file-versions.destroy');
    Route::patch('items/{item}', [ItemController::class, 'update'])->name('items.update');
    Route::delete('items/{item}', [ItemController::class, 'destroy'])->name('items.destroy');
    Route::post('items/{item}/restore', [ItemController::class, 'restore'])->name('items.restore');
    Route::delete('items/{item}/force', [ItemController::class, 'forceDestroy'])->name('items.force-destroy');
    Route::delete('trash', [ItemController::class, 'emptyTrash'])->name('trash.empty');

    Route::get('items/{item}/sharing', [ShareController::class, 'show'])->name('sharing.show');
    Route::post('items/{item}/sharing/people', [ShareController::class, 'store'])->name('sharing.store');
    Route::patch('items/{item}/sharing/people/{person}', [ShareController::class, 'update'])->name('sharing.update');
    Route::delete('items/{item}/sharing/people/{person}', [ShareController::class, 'destroy'])->name('sharing.destroy');
    Route::patch('items/{item}/sharing/link', [ShareController::class, 'link'])->name('sharing.link');
    Route::patch('items/{item}/sharing/groups/{group}', [ShareController::class, 'updateGroup'])->name('sharing.groups.update');
    Route::delete('items/{item}/sharing/groups/{group}', [ShareController::class, 'destroyGroup'])->name('sharing.groups.destroy');
    Route::post('items/{item}/access-requests', [AccessRequestController::class, 'store'])->middleware('throttle:10,1')->name('access-requests.store');
    Route::get('access-requests/{accessRequest}', [AccessRequestController::class, 'show'])->name('access-requests.show');
    Route::post('access-requests/{accessRequest}', [AccessRequestController::class, 'respond'])->name('access-requests.respond');
});

// Authorised by its signature alone, exactly like a pre-signed bucket URL.
Route::put('drive/uploads/{item}/content', [UploadController::class, 'content'])
    ->middleware('signed')
    ->withoutMiddleware(PreventRequestForgery::class)
    ->name('drive.uploads.content');
