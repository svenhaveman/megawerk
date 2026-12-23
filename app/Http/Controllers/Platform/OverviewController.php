<?php

namespace App\Http\Controllers\Platform;

use App\Http\Controllers\Controller;
use App\Support\Demo;
use App\Support\Edition;
use App\Support\Mail\TransactionalEmail;
use App\Support\Platform\TransactionalEmailUsage;
use App\Support\Platform\Usage;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Platform console → Overview: totals, sign-ups over time, whether sign-ups are open, how full the demo is, and
 * outgoing mail against Scaleway TEM's plan when that sends it.
 */
class OverviewController extends Controller
{
    public function __invoke(): Response
    {
        return Inertia::render('platform/overview', [
            'totals' => Usage::totals(),
            'signUps' => Usage::signUps(),
            'registrationOpen' => Edition::registrationOpen(),
            'demo' => Demo::usage(),
            // Only when Scaleway sends the outgoing mail.
            'mail' => TransactionalEmail::enabled() ? TransactionalEmailUsage::summary() : null,
        ]);
    }
}
