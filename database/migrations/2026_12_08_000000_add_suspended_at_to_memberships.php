<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // An admin suspended this person in this organization: no signing in to it, no mail apps.
        Schema::table('organization_user', function (Blueprint $table) {
            $table->timestamp('suspended_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('organization_user', fn (Blueprint $table) => $table->dropColumn('suspended_at'));
    }
};
