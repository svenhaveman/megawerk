<?php

use App\Http\Controllers\Mail\ComposeController;
use App\Http\Controllers\Mail\ImageProxyController;
use App\Http\Controllers\Mail\MailAppsController;
use App\Http\Controllers\Mail\MailController;
use App\Http\Controllers\Mail\MailSettingsController;
use App\Http\Controllers\Mail\WritingController;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->prefix('mail')->name('mail.')->group(function () {
    Route::get('/', [MailController::class, 'index'])->name('index');
    Route::get('new', [MailController::class, 'arrivals'])->name('new');
    Route::post('nudges/{thread}/dismiss', [MailController::class, 'dismissNudge'])->name('nudges.dismiss');
    Route::get('threads/{thread}', [MailController::class, 'show'])->name('threads.show');
    Route::get('threads/{thread}/print', [MailController::class, 'print'])->name('threads.print');
    Route::get('messages/{message}/download', [MailController::class, 'download'])->name('messages.download');
    Route::post('messages/{message}/unsubscribe', [MailController::class, 'unsubscribe'])->middleware('throttle:20,1')->name('messages.unsubscribe');
    Route::patch('threads', [MailController::class, 'update'])->name('threads.update');
    Route::delete('threads', [MailController::class, 'destroy'])->name('threads.destroy');
    Route::get('contacts', [MailController::class, 'contacts'])->name('contacts');
    Route::get('person', [MailController::class, 'person'])->name('person');
    Route::get('image', ImageProxyController::class)->middleware('throttle:300,1')->name('image');

    Route::post('recipients/outside', [ComposeController::class, 'outside'])->middleware('throttle:120,1')->name('recipients.outside');
    Route::post('drafts', [ComposeController::class, 'saveDraft'])->name('drafts.store');
    Route::put('drafts/{draft}', [ComposeController::class, 'saveDraft'])->name('drafts.update');
    Route::delete('drafts/{draft}', [ComposeController::class, 'discard'])->name('drafts.destroy');
    Route::post('drafts/{draft}/attachments', [ComposeController::class, 'attach'])->name('attachments.store');
    Route::post('drafts/{draft}/attachments/drive', [ComposeController::class, 'attachFromDrive'])->name('attachments.drive');
    Route::post('drafts/{draft}/attachments/forward', [ComposeController::class, 'attachForwarded'])->name('attachments.forward');
    Route::get('drive', [ComposeController::class, 'driveFiles'])->name('drive');
    Route::delete('attachments/{attachment}', [ComposeController::class, 'detach'])->name('attachments.destroy');
    Route::get('attachments/{attachment}', [ComposeController::class, 'download'])->name('attachments.show');
    Route::post('attachments/{attachment}/drive', [ComposeController::class, 'saveToDrive'])->middleware('throttle:30,1')->name('attachments.save');
    Route::post('send', [ComposeController::class, 'send'])->middleware('throttle:60,1,mail-send')->name('send');
    Route::post('outbox/{message}/send', [ComposeController::class, 'release'])->name('outbox.send');
    Route::post('outbox/{message}/cancel', [ComposeController::class, 'cancel'])->name('outbox.cancel');

    Route::put('settings', [MailSettingsController::class, 'update'])->name('settings.update');
    Route::post('labels', [MailSettingsController::class, 'storeLabel'])->name('labels.store');
    Route::patch('labels/{label}', [MailSettingsController::class, 'updateLabel'])->name('labels.update');
    Route::delete('labels/{label}', [MailSettingsController::class, 'destroyLabel'])->name('labels.destroy');
    Route::post('forwarding', [MailSettingsController::class, 'addForwarding'])->middleware('throttle:10,60,mail-forwarding')->name('forwarding.store');
    Route::post('signatures', [WritingController::class, 'storeSignature'])->name('signatures.store');
    Route::put('signatures/{signature}', [WritingController::class, 'updateSignature'])->name('signatures.update');
    Route::delete('signatures/{signature}', [WritingController::class, 'destroySignature'])->name('signatures.destroy');
    Route::put('signature-defaults', [WritingController::class, 'defaults'])->name('signatures.defaults');
    Route::post('templates', [WritingController::class, 'storeTemplate'])->name('templates.store');
    Route::delete('templates/{template}', [WritingController::class, 'destroyTemplate'])->name('templates.destroy');
    Route::delete('forwarding/{forwarding}', [MailSettingsController::class, 'removeForwarding'])->name('forwarding.destroy');
    Route::post('blocked', [MailSettingsController::class, 'block'])->name('blocked.store');
    Route::delete('blocked', [MailSettingsController::class, 'unblock'])->name('blocked.destroy');
    Route::post('filters', [MailSettingsController::class, 'storeFilter'])->name('filters.store');
    Route::put('filters/{filter}', [MailSettingsController::class, 'updateFilter'])->name('filters.update');
    Route::delete('filters/{filter}', [MailSettingsController::class, 'destroyFilter'])->name('filters.destroy');
});

// Settings → Mail apps: IMAP and SMTP settings, and app passwords.
Route::middleware('auth')->group(function () {
    Route::get('settings/mail-apps', [MailAppsController::class, 'index'])->name('mail-apps.index');
    Route::post('settings/mail-apps', [MailAppsController::class, 'store'])->name('mail-apps.store');
    Route::delete('settings/mail-apps/{password}', [MailAppsController::class, 'destroy'])->name('mail-apps.destroy');
});

// The owner of a forwarding address confirms it from the link they were sent; they needn't have an account.
Route::get('mail/forwarding/confirm/{token}', [MailSettingsController::class, 'showConfirmation'])->middleware('throttle:30,1')->name('mail.forwarding.confirm');
Route::post('mail/forwarding/confirm/{token}', [MailSettingsController::class, 'confirm'])->middleware('throttle:30,1')->name('mail.forwarding.confirm.store');
