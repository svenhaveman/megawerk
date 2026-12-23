<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mail_messages', function (Blueprint $table) {
            // SPF, DKIM and DMARC as our mail server found them, why it went to Spam, and what it taught the spam filter.
            $table->json('auth')->nullable();
        });

        Schema::table('mail_settings', function (Blueprint $table) {
            $table->boolean('ask_images')->default(false);
            $table->unsignedInteger('spam_trained')->default(0);
            $table->unsignedInteger('ham_trained')->default(0);
        });

        // Each mailbox's own spam filter: how often a word turned up in spam and in good mail.
        Schema::create('mail_spam_tokens', function (Blueprint $table) {
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('token', 64);
            $table->unsignedInteger('spam')->default(0);
            $table->unsignedInteger('ham')->default(0);
            $table->primary(['mailbox_id', 'token']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mail_spam_tokens');
        Schema::table('mail_settings', fn (Blueprint $table) => $table->dropColumn(['ask_images', 'spam_trained', 'ham_trained']));
        Schema::table('mail_messages', fn (Blueprint $table) => $table->dropColumn('auth'));
    }
};
