<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Inbox categories shown as tabs beside Primary (social, promotions, updates, forums); none: one inbox.
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->json('categories')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->dropColumn('categories');
        });
    }
};
