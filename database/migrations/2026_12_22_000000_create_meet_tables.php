<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A meeting: a code people join by (abc-defg-hij), whose hosts decide who gets in.
        Schema::create('meetings', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('code', 12)->unique();
            $table->string('title')->nullable();
            // Quick access: people in the organization join without knocking.
            $table->boolean('quick_access')->default(true);
            // Locked: nobody new joins or knocks; hosts still can.
            $table->boolean('locked')->default(false);
            $table->json('co_hosts')->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
        });
        // People asking to join (guests from outside, or anyone while quick access is off).
        Schema::create('meeting_knocks', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('meeting_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('name', 100);
            $table->string('secret', 64);
            $table->string('status', 10)->default('pending');
            $table->timestamps();
            $table->index(['meeting_id', 'status']);
        });
        // Who was in a meeting and when (from the media server's webhooks): the attendance report.
        Schema::create('meeting_attendances', function (Blueprint $table) {
            $table->id();
            $table->foreignUlid('meeting_id')->constrained()->cascadeOnDelete();
            $table->string('identity', 64);
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('name', 100);
            $table->timestamp('joined_at');
            $table->timestamp('left_at')->nullable();
            $table->index(['meeting_id', 'identity']);
        });
        Schema::table('calendar_events', function (Blueprint $table) {
            $table->string('meeting_code', 12)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('calendar_events', fn (Blueprint $table) => $table->dropColumn('meeting_code'));
        Schema::dropIfExists('meeting_attendances');
        Schema::dropIfExists('meeting_knocks');
        Schema::dropIfExists('meetings');
    }
};
