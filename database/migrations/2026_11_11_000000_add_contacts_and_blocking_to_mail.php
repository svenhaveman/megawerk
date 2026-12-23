<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // "Other contacts": everyone a mailbox has written to, for suggestions ranked by use.
        Schema::create('mail_contacts', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('email');
            $table->string('name')->nullable();
            $table->unsignedInteger('uses')->default(0);
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
            $table->unique(['mailbox_id', 'email']);
        });

        Schema::table('mail_settings', function (Blueprint $table) {
            // Blocked senders: their mail goes to Spam.
            $table->json('blocked')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('mail_settings', fn (Blueprint $table) => $table->dropColumn('blocked'));
        Schema::dropIfExists('mail_contacts');
    }
};
