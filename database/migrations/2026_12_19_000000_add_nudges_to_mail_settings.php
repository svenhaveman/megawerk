<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Nudges at the top of the inbox: mail to answer, and sent mail to follow up on; and the ones waved away.
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->boolean('nudges')->default(true);
            $table->json('nudges_dismissed')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->dropColumn(['nudges', 'nudges_dismissed']);
        });
    }
};
