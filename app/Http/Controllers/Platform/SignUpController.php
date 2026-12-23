<?php

namespace App\Http\Controllers\Platform;

use App\Http\Controllers\Controller;
use App\Support\Platform\Settings;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

/** Platform console: open or pause sign-ups for new organizations. People with an invitation can still join. */
class SignUpController extends Controller
{
    public function __invoke(Request $request): RedirectResponse
    {
        $open = $request->validate(['open' => ['required', 'boolean']])['open'];
        Settings::put('registration_open', (bool) $open);
        Log::info($open ? 'Sign-ups opened' : 'Sign-ups paused', ['by' => $request->user()->email]);

        return back()->with('notice', $open ? 'Sign-ups are open.' : 'Sign-ups are paused.');
    }
}
