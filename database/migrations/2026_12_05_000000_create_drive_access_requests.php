<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Someone without access asking the owner for it.
        Schema::create('drive_access_requests', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('drive_item_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('role', 16);
            $table->text('message')->nullable();
            $table->string('status', 16)->default('pending');
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['drive_item_id', 'user_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('drive_access_requests');
    }
};
