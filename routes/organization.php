<?php

use App\Http\Controllers\Admin\AuditLogController;
use App\Http\Controllers\Admin\DomainController;
use App\Http\Controllers\Admin\GroupController;
use App\Http\Controllers\Admin\MeetUsageController;
use App\Http\Controllers\Admin\SecurityController;
use App\Http\Controllers\Admin\SsoSettingsController;
use App\Http\Controllers\Admin\StorageController;
use App\Http\Controllers\Admin\UserController;
use App\Http\Controllers\Organization\InvitationController;
use App\Http\Controllers\Organization\MailDomainController;
use App\Http\Controllers\Organization\OrganizationController;
use App\Http\Controllers\Organization\RoomController;
use App\Http\Controllers\Settings\ExportController;
use Illuminate\Support\Facades\Route;

Route::get('settings/export', [ExportController::class, 'mine'])->middleware('auth')->name('export.mine');

// The Admin console. The admin middleware group holds its network allowlist (Admin console → Security).
Route::middleware(['auth', 'admin'])->group(function () {
    Route::get('admin/organization', [OrganizationController::class, 'edit'])->name('organization.edit');
    Route::patch('admin/organization', [OrganizationController::class, 'update'])->name('organization.update');
    Route::post('admin/organization/invitations', [OrganizationController::class, 'invite'])->name('organization.invite');
    Route::delete('admin/organization/invitations/{invitation}', [OrganizationController::class, 'revokeInvitation'])->name('organization.invitations.destroy');
    Route::delete('admin/organization/members/{member}', [OrganizationController::class, 'removeMember'])->name('organization.members.destroy');

    Route::get('admin/users', [UserController::class, 'index'])->name('users.index');
    Route::put('admin/users/{person}/role', [UserController::class, 'role'])->name('users.role');
    Route::put('admin/users/{person}/suspension', [UserController::class, 'suspend'])->name('users.suspend');
    Route::delete('admin/users/{person}', [UserController::class, 'destroy'])->name('users.destroy');
    Route::get('admin/users/{person}/export', [UserController::class, 'export'])->name('users.export');
    Route::post('admin/users/{person}/sign-out', [UserController::class, 'signOut'])->name('users.sign-out');
    Route::get('admin/groups', [GroupController::class, 'index'])->name('groups.index');
    Route::post('admin/groups', [GroupController::class, 'store'])->name('groups.store');
    Route::patch('admin/groups/{group}', [GroupController::class, 'update'])->name('groups.update');
    Route::put('admin/groups/{group}/members', [GroupController::class, 'members'])->name('groups.members');
    Route::delete('admin/groups/{group}', [GroupController::class, 'destroy'])->name('groups.destroy');
    Route::get('admin/security', [SecurityController::class, 'edit'])->name('security.edit');
    Route::put('admin/security', [SecurityController::class, 'update'])->name('security.update');
    Route::get('admin/sso', [SsoSettingsController::class, 'edit'])->name('sso.edit');
    Route::put('admin/sso', [SsoSettingsController::class, 'update'])->name('sso.update');
    Route::get('admin/audit-log', [AuditLogController::class, 'index'])->name('audit-log.index');
    Route::get('admin/audit-log/export', [AuditLogController::class, 'export'])->name('audit-log.export');
    Route::get('admin/web-address', [DomainController::class, 'index'])->name('domains.index');
    Route::post('admin/web-address', [DomainController::class, 'store'])->name('domains.store');
    Route::post('admin/web-address/{domain}/check', [DomainController::class, 'check'])->name('domains.check');
    Route::delete('admin/web-address/{domain}', [DomainController::class, 'destroy'])->name('domains.destroy');
    Route::get('admin/storage', [StorageController::class, 'index'])->name('storage.index');
    Route::get('admin/meet', [MeetUsageController::class, 'index'])->name('meet-usage.index');
    Route::put('admin/storage/people/{person}', [StorageController::class, 'person'])->name('storage.person');
    Route::put('admin/storage/organization', [StorageController::class, 'organization'])->name('storage.organization');
    Route::get('admin/rooms', [RoomController::class, 'index'])->name('rooms.index');
    Route::post('admin/rooms', [RoomController::class, 'store'])->name('rooms.store');
    Route::patch('admin/rooms/{room}', [RoomController::class, 'update'])->name('rooms.update');
    Route::delete('admin/rooms/{room}', [RoomController::class, 'destroy'])->name('rooms.destroy');

    Route::get('admin/mail-domains', [MailDomainController::class, 'index'])->name('mail-domains.index');
    Route::post('admin/mail-domains', [MailDomainController::class, 'store'])->name('mail-domains.store');
    Route::post('admin/mail-domains/{domain}/check', [MailDomainController::class, 'check'])->name('mail-domains.check');
    Route::post('admin/mail-domains/{domain}/primary', [MailDomainController::class, 'primary'])->name('mail-domains.primary');
    Route::delete('admin/mail-domains/{domain}', [MailDomainController::class, 'destroy'])->name('mail-domains.destroy');
});

Route::get('invitations/{token}', [InvitationController::class, 'show'])->name('invitations.show');
Route::post('invitations/{token}', [InvitationController::class, 'store'])->middleware('guest')->name('invitations.accept');
Route::post('invitations/{token}/join', [InvitationController::class, 'join'])->middleware('auth')->name('invitations.join');

// The Admin console moved from Settings; old links still work.
Route::middleware('auth')->group(function () {
    Route::redirect('admin', '/admin/organization');
    foreach (['organization', 'users', 'groups', 'storage', 'rooms', 'mail-domains', 'audit-log'] as $page) {
        Route::redirect("settings/{$page}", "/admin/{$page}");
    }
});
