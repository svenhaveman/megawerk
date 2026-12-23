<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mail_domains', function (Blueprint $table) {
            // Proof of ownership: a TXT record with this token on the domain.
            $table->string('verification_token')->nullable();
            // What the last DNS check found, record by record.
            $table->json('dns')->nullable();
            $table->timestamp('dns_checked_at')->nullable();
        });

        // Other addresses that reach a mailbox: its old address after a domain change, for one.
        Schema::create('mail_aliases', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('address')->unique();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mail_aliases');
        Schema::table('mail_domains', fn (Blueprint $table) => $table->dropColumn(['verification_token', 'dns', 'dns_checked_at']));
    }
};
