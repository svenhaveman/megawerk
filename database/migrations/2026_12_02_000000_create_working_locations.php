<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Where you usually work on each weekday (Home, Office, or a place you name)…
        Schema::table('calendar_settings', function (Blueprint $table) {
            $table->json('working_locations')->nullable();
        });
        // …and where you work on a particular day, when it's different.
        Schema::create('calendar_working_locations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('date');
            $table->string('type', 16);
            $table->string('label', 100)->nullable();
            $table->timestamps();
            $table->unique(['organization_id', 'user_id', 'date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('calendar_working_locations');
        Schema::table('calendar_settings', function (Blueprint $table) {
            $table->dropColumn('working_locations');
        });
    }
};
