<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mail_messages', function (Blueprint $table) {
            // The message exactly as mail apps get it: the original for mail from elsewhere, rendered once otherwise.
            $table->string('raw_path')->nullable();
            $table->unsignedBigInteger('raw_size')->nullable();
        });

        // Passwords for mail apps (IMAP and SMTP), separate from the account password, each revocable.
        Schema::create('app_passwords', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('password');
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
        });

        // IMAP sees each label as a folder, where every message needs a UID that only ever grows.
        Schema::create('mail_imap_folders', function (Blueprint $table) {
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('name', 191);
            $table->unsignedBigInteger('uidvalidity');
            $table->unsignedBigInteger('uidnext')->default(1);
            $table->primary(['mailbox_id', 'name']);
        });
        Schema::create('mail_imap_uids', function (Blueprint $table) {
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('folder', 191);
            $table->unsignedBigInteger('uid');
            $table->foreignUlid('mail_message_id')->constrained()->cascadeOnDelete();
            $table->boolean('deleted')->default(false);
            $table->boolean('answered')->default(false);
            $table->primary(['mailbox_id', 'folder', 'uid']);
            $table->unique(['mailbox_id', 'folder', 'mail_message_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mail_imap_uids');
        Schema::dropIfExists('mail_imap_folders');
        Schema::dropIfExists('app_passwords');
        Schema::table('mail_messages', fn (Blueprint $table) => $table->dropColumn(['raw_path', 'raw_size']));
    }
};
