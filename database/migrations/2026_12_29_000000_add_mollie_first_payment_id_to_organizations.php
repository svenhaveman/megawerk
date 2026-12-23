<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The first payment a subscription was started from: Mollie calling about it again starts nothing new.
        Schema::table('organizations', function (Blueprint $table) {
            $table->string('mollie_first_payment_id')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('organizations', fn (Blueprint $table) => $table->dropColumn('mollie_first_payment_id'));
    }
};
