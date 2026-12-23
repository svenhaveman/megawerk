<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Earlier versions of uploaded files (Manage versions): the bytes a file had before a newer upload replaced them. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('drive_file_versions', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('drive_item_id')->constrained('drive_items')->cascadeOnDelete();
            // Who uploaded these bytes.
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('name');
            $table->string('mime_type')->nullable();
            $table->unsignedBigInteger('size')->default(0);
            $table->string('disk');
            $table->string('path');
            // When these bytes were uploaded (they were current until the next version).
            $table->timestamp('uploaded_at');
            $table->timestamps();

            $table->index(['drive_item_id', 'uploaded_at']);
        });

        Schema::table('drive_items', function (Blueprint $table) {
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('drive_items', function (Blueprint $table) {
            $table->dropConstrainedForeignId('uploaded_by');
        });
        Schema::dropIfExists('drive_file_versions');
    }
};
