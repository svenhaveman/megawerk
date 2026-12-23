<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Artisan;

/**
 * Serverless containers have no cron daemon, so Scaleway calls this every
 * minute and we run Laravel's scheduler inside the request.
 */
class ScheduleController extends Controller
{
    public function __invoke(Request $request): Response
    {
        $token = config('services.cron.token');

        abort_unless($token && hash_equals($token, (string) $request->bearerToken()), 403);

        Artisan::call('schedule:run');

        return response()->noContent();
    }
}
