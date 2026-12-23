<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** "Anyone with the link": a hard-to-guess token that opens an item read-only without signing in. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('drive_items', function (Blueprint $table) {
            $table->string('public_token', 40)->nullable()->unique();
        });
    }

    public function down(): void
    {
        Schema::table('drive_items', function (Blueprint $table) {
            $table->dropUnique(['public_token']);
            $table->dropColumn('public_token');
        });
    }
};
