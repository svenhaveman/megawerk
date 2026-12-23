<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Addresses a mailbox may forward to, each confirmed by its owner first.
        Schema::create('mail_forwarding_addresses', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('address');
            $table->string('token_hash', 64)->unique();
            $table->timestamp('verified_at')->nullable();
            $table->timestamps();
            $table->unique(['mailbox_id', 'address']);
        });

        Schema::table('mail_settings', function (Blueprint $table) {
            // Forward a copy of incoming mail here, and what to do with MegaWerk's copy: keep, read, archive or trash.
            $table->string('forward_to')->nullable();
            $table->string('forward_keep', 8)->default('keep');
        });
    }

    public function down(): void
    {
        Schema::table('mail_settings', fn (Blueprint $table) => $table->dropColumn(['forward_to', 'forward_keep']));
        Schema::dropIfExists('mail_forwarding_addresses');
    }
};
