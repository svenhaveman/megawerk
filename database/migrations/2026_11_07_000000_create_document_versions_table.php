<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('document_versions', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('drive_item_id')->constrained()->cascadeOnDelete();
            $table->json('content');
            $table->string('name')->nullable();
            // Everyone whose edits are in this version.
            $table->json('editors');
            // A closed version is never extended by later edits (named, or saved before a restore).
            $table->timestamp('closed_at')->nullable();
            $table->timestamps();

            $table->index(['drive_item_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('document_versions');
    }
};
