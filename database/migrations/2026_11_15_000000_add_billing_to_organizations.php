<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('organizations', function (Blueprint $table) {
            $table->string('plan', 32)->default('free');
            // pending (checkout started), active, past_due (a renewal failed), canceled
            $table->string('plan_status', 16)->default('active');
            $table->unsignedInteger('plan_seats')->nullable();
            $table->string('mollie_customer_id')->nullable();
            $table->string('mollie_subscription_id')->nullable();
            $table->string('pending_plan', 32)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('organizations', fn (Blueprint $table) => $table->dropColumn(['plan', 'plan_status', 'plan_seats', 'mollie_customer_id', 'mollie_subscription_id', 'pending_plan']));
    }
};
