<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // What happened to files and folders, for Drive's activity panel.
        Schema::create('drive_activities', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('drive_item_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('action', 32);
            $table->json('details')->nullable();
            $table->timestamp('created_at')->index();
            $table->index(['drive_item_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('drive_activities');
    }
};
