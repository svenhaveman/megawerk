<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendars', function (Blueprint $table) {
            // What everyone in the organization may see: nothing, free/busy (Workspace's default), or all details.
            $table->string('org_access', 16)->nullable()->default('free_busy');
        });
    }

    public function down(): void
    {
        Schema::table('calendars', fn (Blueprint $table) => $table->dropColumn('org_access'));
    }
};
