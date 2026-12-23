<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Contacts: each person's own address book in an organization, with labels. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('contacts', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('prefix')->nullable();
            $table->string('given_name')->nullable();
            $table->string('middle_name')->nullable();
            $table->string('family_name')->nullable();
            $table->string('suffix')->nullable();
            $table->string('nickname')->nullable();
            $table->string('company')->nullable();
            $table->string('job_title')->nullable();
            $table->string('department')->nullable();
            // "1990-05-17", or "--05-17" when the year isn't known (as vCard writes it).
            $table->string('birthday', 10)->nullable();
            $table->text('notes')->nullable();
            // Lists of {value, label}; addresses are {street, city, region, postcode, country, label}.
            $table->json('emails')->nullable();
            $table->json('phones')->nullable();
            $table->json('addresses')->nullable();
            $table->json('websites')->nullable();
            $table->boolean('starred')->default(false);
            // For phones and computers syncing over CardDAV.
            $table->string('uid')->nullable();
            $table->string('dav_uri')->nullable();
            $table->timestamp('trashed_at')->nullable();
            $table->timestamps();

            $table->index(['organization_id', 'user_id', 'trashed_at']);
            $table->index(['user_id', 'dav_uri']);
        });

        Schema::create('contact_labels', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->timestamps();

            $table->unique(['organization_id', 'user_id', 'name']);
        });

        Schema::create('contact_contact_label', function (Blueprint $table) {
            $table->foreignUlid('contact_id')->constrained()->cascadeOnDelete();
            $table->foreignUlid('contact_label_id')->constrained()->cascadeOnDelete();
            $table->primary(['contact_id', 'contact_label_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('contact_contact_label');
        Schema::dropIfExists('contact_labels');
        Schema::dropIfExists('contacts');
    }
};
