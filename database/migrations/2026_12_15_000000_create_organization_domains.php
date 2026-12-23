<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // An organization's own web address for MegaWerk (workspace.example.com).
        Schema::create('organization_domains', function (Blueprint $table) {
            $table->id();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->string('host')->unique();
            $table->string('verification_token', 64);
            $table->timestamp('verified_at')->nullable();
            // Whether the CNAME points at MegaWerk yet.
            $table->boolean('routed')->default(false);
            // The hosting platform's record for it (Scaleway container domain), and how its certificate is coming along.
            $table->string('hosting_id')->nullable();
            $table->string('hosting_status')->nullable();
            $table->timestamp('checked_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('organization_domains');
    }
};
