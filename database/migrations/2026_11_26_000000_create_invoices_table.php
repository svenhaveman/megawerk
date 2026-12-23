<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** MegaWerk Cloud invoices, one per paid payment, with the organization's billing details as they were then. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('organizations', function (Blueprint $table) {
            $table->string('billing_name')->nullable();
            $table->string('billing_address')->nullable();
            $table->string('billing_postcode', 32)->nullable();
            $table->string('billing_city')->nullable();
            $table->string('billing_country', 2)->nullable();
            $table->string('billing_email')->nullable();
            $table->string('vat_number', 32)->nullable();
            $table->timestamp('vat_verified_at')->nullable();
        });

        Schema::create('invoices', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            // MW-2026-00001: numbered without gaps per year, as invoices must be.
            $table->string('number', 32)->unique();
            $table->string('mollie_payment_id')->unique();
            $table->timestamp('issued_at');
            $table->string('description');
            $table->unsignedInteger('net');
            $table->decimal('vat_rate', 5, 2);
            $table->unsignedInteger('vat');
            $table->unsignedInteger('total');
            $table->string('currency', 3)->default('EUR');
            $table->boolean('reverse_charge')->default(false);
            // The buyer as they were when invoiced.
            $table->json('buyer');
            $table->timestamps();

            $table->index(['organization_id', 'issued_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('invoices');
        Schema::table('organizations', function (Blueprint $table) {
            $table->dropColumn(['billing_name', 'billing_address', 'billing_postcode', 'billing_city', 'billing_country', 'billing_email', 'vat_number', 'vat_verified_at']);
        });
    }
};
