<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mail_messages', function (Blueprint $table) {
            // Held to send later: for the undo window or a scheduled send.
            $table->timestamp('scheduled_at')->nullable()->index();
            // Snoozed out of the inbox until then; woken conversations come back on top.
            $table->timestamp('snoozed_until')->nullable()->index();
            $table->timestamp('woke_at')->nullable();
        });

        Schema::table('mail_settings', function (Blueprint $table) {
            $table->unsignedTinyInteger('undo_seconds')->default(5);
        });

        Schema::create('mail_filters', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->json('criteria');
            $table->json('actions');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mail_filters');
        Schema::table('mail_settings', fn (Blueprint $table) => $table->dropColumn('undo_seconds'));
        Schema::table('mail_messages', function (Blueprint $table) {
            $table->dropIndex(['scheduled_at']);
            $table->dropIndex(['snoozed_until']);
            $table->dropColumn(['scheduled_at', 'snoozed_until', 'woke_at']);
        });
    }
};
