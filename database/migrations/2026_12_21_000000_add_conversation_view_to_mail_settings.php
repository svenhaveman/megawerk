<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Conversation view off: each message on its own row, opened on its own.
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->boolean('conversation_view')->default(true);
        });
    }

    public function down(): void
    {
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->dropColumn('conversation_view');
        });
    }
};
