<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Self-hosted: a limit for the whole organization's storage (null: none). On MegaWerk Cloud the plan sets it.
        Schema::table('organizations', function (Blueprint $table) {
            $table->unsignedBigInteger('storage_limit')->nullable();
        });
        // A limit an admin sets for one person, within what the plan allows.
        Schema::table('organization_user', function (Blueprint $table) {
            $table->unsignedBigInteger('storage_limit')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('organization_user', fn (Blueprint $table) => $table->dropColumn('storage_limit'));
        Schema::table('organizations', fn (Blueprint $table) => $table->dropColumn('storage_limit'));
    }
};
