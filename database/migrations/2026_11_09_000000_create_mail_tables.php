<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The domains an organization receives mail on: in MegaWerk Cloud a default slug.megawerk.eu, then its own.
        Schema::create('mail_domains', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->string('domain')->unique();
            $table->boolean('is_default')->default(false);
            $table->timestamp('verified_at')->nullable();
            $table->string('dkim_selector')->nullable();
            $table->text('dkim_public_key')->nullable();
            $table->text('dkim_private_key')->nullable();
            $table->timestamps();
        });

        // A person's mailbox in one organization, with its address on that organization's domain.
        Schema::create('mailboxes', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('address')->unique();
            $table->timestamps();
            $table->unique(['organization_id', 'user_id']);
        });

        // Each mailbox holds its own copy of a message, as with real mail: the sender's Sent copy and each recipient's.
        Schema::create('mail_messages', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('thread_id', 26);
            // The RFC 5322 Message-ID, shared by every copy, and the one it answers.
            $table->string('message_id');
            $table->string('in_reply_to')->nullable();
            $table->string('from_name')->nullable();
            $table->string('from_email');
            $table->json('to');
            $table->json('cc');
            $table->json('bcc');
            $table->string('subject')->default('');
            $table->string('snippet', 200)->default('');
            $table->longText('html')->nullable();
            $table->longText('text')->nullable();
            // System labels (INBOX, SENT, DRAFT, TRASH, SPAM) and the ids of the person's own labels.
            $table->json('labels');
            $table->boolean('read')->default(false);
            $table->boolean('starred')->default(false);
            $table->timestamp('sent_at')->nullable();
            $table->timestamps();

            $table->index(['mailbox_id', 'thread_id']);
            $table->index(['mailbox_id', 'sent_at']);
            $table->index('message_id');
        });

        Schema::create('mail_attachments', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mail_message_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('mime_type')->nullable();
            $table->unsignedBigInteger('size')->default(0);
            // Copies of a message share the stored object; it is deleted with the last attachment pointing at it.
            $table->string('disk');
            $table->string('path');
            $table->timestamps();
        });

        Schema::create('mail_labels', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('name', 100);
            $table->string('color', 7)->nullable();
            $table->timestamps();
            $table->unique(['mailbox_id', 'name']);
        });

        Schema::create('mail_settings', function (Blueprint $table) {
            $table->foreignUlid('mailbox_id')->primary()->constrained()->cascadeOnDelete();
            $table->text('signature')->nullable();
            // enabled, subject, message, starts_at, ends_at, contacts_only
            $table->json('vacation')->nullable();
            // People already answered by the vacation responder, so each gets one reply.
            $table->json('vacation_replied')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mail_settings');
        Schema::dropIfExists('mail_labels');
        Schema::dropIfExists('mail_attachments');
        Schema::dropIfExists('mail_messages');
        Schema::dropIfExists('mailboxes');
        Schema::dropIfExists('mail_domains');
    }
};
