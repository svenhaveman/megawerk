<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_events', function (Blueprint $table) {
            // The name a CalDAV app gave the event's file; it expects to find it there again.
            $table->string('dav_uri')->nullable()->index();
        });
        Schema::table('calendars', function (Blueprint $table) {
            // The secret iCal address of a calendar, and calendars that are a feed from elsewhere.
            $table->string('feed_token', 64)->nullable()->unique();
            $table->string('source_url', 2048)->nullable();
            $table->timestamp('source_synced_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('calendars', fn (Blueprint $table) => $table->dropColumn(['feed_token', 'source_url', 'source_synced_at']));
        Schema::table('calendar_events', fn (Blueprint $table) => $table->dropColumn('dav_uri'));
    }
};
