<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A recording of a meeting, made by the media server's Egress straight into Drive's bucket.
        Schema::create('meeting_recordings', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('meeting_id')->constrained()->cascadeOnDelete();
            $table->foreignId('started_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('egress_id')->unique();
            $table->string('path');
            $table->string('status', 12)->default('recording');
            $table->foreignUlid('drive_item_id')->nullable()->constrained('drive_items')->nullOnDelete();
            $table->timestamp('ended_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('meeting_recordings');
    }
};
