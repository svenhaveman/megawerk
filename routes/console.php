<?php

use App\Models\McpConnection;
use App\Models\Meeting;
use App\Models\OrganizationDomain;
use App\Support\Domains\AppDomains;
use App\Support\Edition;
use App\Support\Meet\Meetings;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;
use Laravel\Passport\Passport;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('model:prune')->daily();
Schedule::command('mail:tick')->everyMinute()->withoutOverlapping();
Schedule::command('calendar:remind')->everyMinute()->withoutOverlapping();
// On the demo, meetings end when their time is up.
Schedule::call(function () {
    Meeting::whereNotNull('session_started_at')->with('organization')->each(function (Meeting $meeting) {
        $ends = Meetings::endsAt($meeting);
        if ($ends === null) {
            $meeting->forceFill(['session_started_at' => null])->save();
        } elseif ($ends->isPast()) {
            Meetings::close($meeting);
        }
    });
})->everyMinute()->name('meet:time-limits')->withoutOverlapping();
if (Edition::isDemo()) {
    Schedule::command('demo:wipe')->dailyAt('04:00')->withoutOverlapping();
}
Schedule::command('calendar:sync-feeds')->hourly()->withoutOverlapping();
// Organizations' web addresses waiting for DNS or a certificate.
Schedule::call(function (AppDomains $domains) {
    OrganizationDomain::where(fn ($pending) => $pending->whereNull('verified_at')->orWhere('routed', false)->orWhereNull('hosting_status')->orWhere('hosting_status', '!=', 'ready'))
        ->where('created_at', '>', now()->subDays(14))->each(fn (OrganizationDomain $domain) => $domains->check($domain));
})->name('domains:check')->everyFifteenMinutes()->withoutOverlapping();

// AI assistants (MCP): apps that signed up but nobody connected within a month, and expired or revoked tokens.
Artisan::command('mcp:prune-clients', function () {
    $count = Passport::client()->newQuery()->where('created_at', '<', now()->subDays(30))
        ->whereNotIn('id', McpConnection::select('oauth_client_id'))
        ->whereNotIn('id', Passport::token()->newQuery()->where('expires_at', '>', now()->subDays(config('mcp.refresh_token_days')))->select('client_id'))
        ->delete();
    $this->info("Removed {$count} unused apps.");
})->purpose('Remove AI assistant apps (OAuth clients) nobody connected');
Schedule::command('mcp:prune-clients')->daily();
Schedule::command('passport:purge')->daily();
