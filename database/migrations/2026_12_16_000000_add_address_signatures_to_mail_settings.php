<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Signatures for sending as an alias: {"sales@acme.eu": {"new": id|null, "reply": id|null}}; none listed: the mailbox's own.
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->json('address_signatures')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->dropColumn('address_signatures');
        });
    }
};
