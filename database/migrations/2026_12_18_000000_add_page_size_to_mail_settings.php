<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Conversations per page in the list (25, 50 or 100).
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->unsignedSmallInteger('page_size')->default(50);
        });
    }

    public function down(): void
    {
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->dropColumn('page_size');
        });
    }
};
