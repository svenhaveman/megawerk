<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** MegaWerk isn't sold: no plans, payments or invoices. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('invoices');
        Schema::table('organizations', fn (Blueprint $table) => $table->dropColumn([
            'plan', 'plan_status', 'plan_seats', 'pending_plan', 'plan_complimentary',
            'mollie_customer_id', 'mollie_subscription_id', 'mollie_first_payment_id',
            'billing_name', 'billing_address', 'billing_postcode', 'billing_city', 'billing_country', 'billing_email', 'vat_number', 'vat_verified_at',
        ]));
    }
};
