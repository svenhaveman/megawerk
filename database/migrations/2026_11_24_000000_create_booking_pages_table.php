<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Appointment schedules: a public page where anyone picks a free time in your calendar. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('booking_pages', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUlid('calendar_id')->constrained('calendars')->cascadeOnDelete();
            // The page's address (/book/…), hard to guess.
            $table->string('slug', 32)->unique();
            $table->string('title');
            $table->text('description')->nullable();
            $table->unsignedSmallInteger('duration')->default(30);
            $table->unsignedSmallInteger('buffer_before')->default(0);
            $table->unsignedSmallInteger('buffer_after')->default(0);
            // Weekday (1 = Monday) → list of ["09:00", "12:00"] windows, in the page's time zone.
            $table->json('availability');
            $table->string('timezone', 64);
            // Minutes ahead a booking must be made at least, and days ahead at most.
            $table->unsignedInteger('min_notice')->default(240);
            $table->unsignedSmallInteger('max_days')->default(60);
            $table->unsignedSmallInteger('max_per_day')->nullable();
            $table->string('location')->nullable();
            $table->boolean('active')->default(true);
            $table->timestamps();
        });

        Schema::table('calendar_events', function (Blueprint $table) {
            $table->foreignUlid('booking_page_id')->nullable()->constrained('booking_pages')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('calendar_events', function (Blueprint $table) {
            $table->dropConstrainedForeignId('booking_page_id');
        });
        Schema::dropIfExists('booking_pages');
    }
};
