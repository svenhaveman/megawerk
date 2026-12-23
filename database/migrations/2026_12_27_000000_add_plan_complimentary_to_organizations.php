<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A plan MegaWerk's operators set by hand in the platform console: no Mollie subscription, nothing charged.
        Schema::table('organizations', function (Blueprint $table) {
            $table->boolean('plan_complimentary')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('organizations', fn (Blueprint $table) => $table->dropColumn('plan_complimentary'));
    }
};
