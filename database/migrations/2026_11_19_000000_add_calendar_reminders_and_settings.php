<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_events', function (Blueprint $table) {
            // event, out_of_office or focus_time; the last two may decline invitations that clash, with a message.
            $table->string('kind', 16)->default('event');
            $table->boolean('auto_decline')->default(false);
            $table->string('decline_message', 500)->nullable();
        });

        // A person's Calendar settings in an organization.
        Schema::create('calendar_settings', function (Blueprint $table) {
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->string('timezone', 64)->nullable();
            // {"days": [1,2,3,4,5], "start": "09:00", "end": "17:00"} (Monday is 1), or null: not set
            $table->json('working_hours')->nullable();
            $table->json('default_reminders')->nullable();
            $table->timestamps();
            $table->primary(['user_id', 'organization_id']);
        });

        // Email reminders already sent, so each goes once.
        Schema::create('calendar_reminders_sent', function (Blueprint $table) {
            $table->foreignUlid('event_id')->constrained('calendar_events')->cascadeOnDelete();
            $table->timestamp('occurrence');
            $table->unsignedInteger('minutes');
            $table->primary(['event_id', 'occurrence', 'minutes']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('calendar_reminders_sent');
        Schema::dropIfExists('calendar_settings');
        Schema::table('calendar_events', fn (Blueprint $table) => $table->dropColumn(['kind', 'auto_decline', 'decline_message']));
    }
};
