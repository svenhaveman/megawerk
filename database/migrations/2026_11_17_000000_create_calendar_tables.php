<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A person's calendars in one organization: their primary one, and any they add.
        Schema::create('calendars', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('color', 7)->default('#039be5');
            $table->text('description')->nullable();
            $table->string('timezone', 64)->default('Europe/Amsterdam');
            $table->boolean('is_primary')->default(false);
            $table->timestamps();
            $table->index(['organization_id', 'user_id']);
        });

        // Who else sees or edits a calendar (step 2: sharing), and whether it shows in their list.
        Schema::create('calendar_members', function (Blueprint $table) {
            $table->foreignUlid('calendar_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('role', 16)->default('reader'); // free_busy, reader, writer
            $table->boolean('hidden')->default(false);
            $table->string('color', 7)->nullable();
            $table->timestamps();
            $table->primary(['calendar_id', 'user_id']);
        });

        Schema::create('calendar_events', function (Blueprint $table) {
            // The key comes first: PostgreSQL only accepts the self-reference below once id is unique.
            $table->ulid('id');
            $table->primary('id');
            $table->foreignUlid('calendar_id')->constrained()->cascadeOnDelete();
            $table->string('uid')->index(); // iCalendar UID, shared by a series and its changed occurrences
            $table->string('title')->default('');
            $table->text('description')->nullable();
            $table->string('location')->nullable();
            $table->boolean('all_day')->default(false);
            // UTC; an all-day event runs from midnight to midnight (end exclusive) as dates.
            $table->timestamp('starts_at');
            $table->timestamp('ends_at');
            $table->string('timezone', 64);
            // Repeats: an RRULE, occurrences taken out, and when the series ends (null: never), for finding events in a range.
            $table->string('rrule')->nullable();
            $table->json('exdates')->nullable();
            $table->timestamp('until_at')->nullable();
            // A changed occurrence of a series: which series, and which occurrence (its original start, UTC).
            $table->foreignUlid('series_id')->nullable()->constrained('calendar_events')->cascadeOnDelete();
            $table->timestamp('original_start')->nullable();
            $table->string('color', 7)->nullable();
            $table->string('status', 16)->default('confirmed'); // confirmed, tentative, cancelled
            $table->boolean('busy')->default(true);
            $table->string('visibility', 16)->default('default'); // default, public, private
            $table->json('reminders')->nullable(); // [{"minutes": 10, "method": "popup"}]
            $table->foreignId('organizer_id')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedInteger('sequence')->default(0);
            $table->timestamps();
            $table->index(['calendar_id', 'starts_at']);
            $table->index(['calendar_id', 'until_at']);
        });

        Schema::create('calendar_attendees', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('event_id')->constrained('calendar_events')->cascadeOnDelete();
            $table->string('email');
            $table->string('name')->nullable();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('response', 16)->default('needs_action'); // needs_action, accepted, declined, tentative
            $table->boolean('optional')->default(false);
            $table->boolean('organizer')->default(false);
            $table->timestamps();
            $table->unique(['event_id', 'email']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('calendar_attendees');
        Schema::dropIfExists('calendar_events');
        Schema::dropIfExists('calendar_members');
        Schema::dropIfExists('calendars');
    }
};
