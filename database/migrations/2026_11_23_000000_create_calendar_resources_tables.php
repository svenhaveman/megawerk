<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Rooms and resources an organization books in events. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('calendar_resources', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            // room, equipment or other
            $table->string('kind', 16)->default('room');
            $table->unsignedInteger('capacity')->nullable();
            $table->string('building')->nullable();
            $table->string('floor', 64)->nullable();
            // e.g. ["Video conferencing", "Whiteboard"]
            $table->json('features')->nullable();
            $table->text('description')->nullable();
            $table->timestamps();

            $table->index(['organization_id', 'name']);
        });

        // A room booked for an event (a series, or one changed occurrence): accepted when free, declined when taken.
        Schema::create('calendar_event_resource', function (Blueprint $table) {
            $table->foreignUlid('event_id')->constrained('calendar_events')->cascadeOnDelete();
            $table->foreignUlid('resource_id')->constrained('calendar_resources')->cascadeOnDelete();
            $table->string('response', 16)->default('accepted');
            $table->primary(['event_id', 'resource_id']);
            $table->index('resource_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('calendar_event_resource');
        Schema::dropIfExists('calendar_resources');
    }
};
