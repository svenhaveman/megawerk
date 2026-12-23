<?php

namespace App\Console\Commands;

use App\Models\Calendar;
use App\Support\Calendar\Feeds;
use Illuminate\Console\Command;
use Throwable;

/** Every hour: subscribed calendar feeds fetched again. */
class CalendarSyncFeeds extends Command
{
    protected $signature = 'calendar:sync-feeds';

    protected $description = 'Refresh subscribed calendar feeds';

    public function handle(Feeds $feeds): int
    {
        Calendar::whereNotNull('source_url')
            ->where(fn ($due) => $due->whereNull('source_synced_at')->orWhere('source_synced_at', '<', now()->subMinutes(55)))
            ->limit(500)->get()
            ->each(function (Calendar $calendar) use ($feeds) {
                try {
                    $feeds->sync($calendar);
                } catch (Throwable $error) {
                    // An unreachable feed keeps its events and is tried again next hour.
                    report($error);
                    $calendar->forceFill(['source_synced_at' => now()])->save();
                }
            });

        return self::SUCCESS;
    }
}
