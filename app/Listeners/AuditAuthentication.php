<?php

namespace App\Listeners;

use App\Models\User;
use App\Support\Audit;
use App\Support\Auth\Devices;
use Illuminate\Auth\Events\Failed;
use Illuminate\Auth\Events\Login;
use Illuminate\Auth\Events\Logout;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Events\Dispatcher;

/** Sign-ins, failed sign-ins (for a known address), sign-outs and password resets, in the person's organization. */
class AuditAuthentication
{
    public function subscribe(Dispatcher $events): array
    {
        return [
            Login::class => 'login',
            Failed::class => 'failed',
            Logout::class => 'logout',
            PasswordReset::class => 'passwordReset',
        ];
    }

    public function login(Login $event): void
    {
        $this->note($event->user, 'auth.login');
        if ($event->user instanceof User) {
            Devices::seen($event->user, request()->userAgent(), request()->ip());
        }
    }

    public function failed(Failed $event): void
    {
        $this->note($event->user, 'auth.login_failed');
    }

    public function logout(Logout $event): void
    {
        $this->note($event->user, 'auth.logout');
    }

    public function passwordReset(PasswordReset $event): void
    {
        $this->note($event->user, 'auth.password_reset');
    }

    private function note(mixed $user, string $action): void
    {
        if ($user instanceof User) {
            Audit::record($user->current_organization_id, $action, ['email' => $user->email], $user);
        }
    }
}
