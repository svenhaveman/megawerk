<?php

namespace App\Http\Controllers\Mail;

use App\Http\Controllers\Controller;
use App\Models\AppPassword;
use App\Support\Audit;
use App\Support\Auth\Security;
use App\Support\Edition;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Mailboxes;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** Settings → Mail apps: server settings for desktop and phone mail apps, and the app passwords they sign in with. */
class MailAppsController extends Controller
{
    public function index(Request $request): Response
    {
        $mailbox = Mailboxes::for($request->user());
        $host = (string) (config('megawerk.mail.imap_host') ?: config('megawerk.mail.mx_host'));

        return Inertia::render('settings/mail-apps', [
            'address' => $mailbox?->address,
            'aliases' => $mailbox?->aliases()->pluck('address') ?? [],
            'servers' => $host === '' ? null : [
                'imap' => ['host' => $host, 'port' => (int) config('megawerk.mail.imap_port', 993)],
                'smtp' => ['host' => $host, 'port' => (int) config('megawerk.mail.smtp_port', 465)],
            ],
            'passwords' => AppPassword::where('user_id', $request->user()->id)->latest()->get(['id', 'name', 'last_used_at', 'created_at']),
            'created' => session('appPassword'),
            // On the demo, mail to addresses outside it is held, from mail apps too.
            'outsideHeld' => Edition::isDemo(),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        abort_unless(Security::get($request->user()->currentOrganization, 'app_passwords'), 403, 'Your organization doesn’t allow mail apps.');
        $name = $request->validate(['name' => ['required', 'string', 'max:100']])['name'];
        [, $password] = AppPasswords::issue($request->user(), $name);
        Audit::record($request->user()->current_organization_id, 'app_password.created', ['name' => $name]);

        // Shown once, right after it's made.
        return back()->with('appPassword', ['name' => $name, 'password' => $password]);
    }

    public function destroy(Request $request, AppPassword $password): RedirectResponse
    {
        abort_unless($password->user_id === $request->user()->id, 404);
        $password->delete();
        Audit::record($request->user()->current_organization_id, 'app_password.revoked', ['name' => $password->name]);

        return back();
    }
}
