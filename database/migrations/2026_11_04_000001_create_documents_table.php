<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('documents', function (Blueprint $table) {
            $table->foreignUlid('drive_item_id')->primary()->constrained()->cascadeOnDelete();
            $table->json('content')->nullable();
            // Bumped on every save; a save based on an older version is refused.
            $table->unsignedInteger('version')->default(0);
            $table->timestamps();
        });

        Schema::table('drive_items', function (Blueprint $table) {
            // Files that belong to another item (e.g. images inside a document) and never show in Drive on their own.
            $table->boolean('attachment')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('drive_items', function (Blueprint $table) {
            $table->dropColumn('attachment');
        });

        Schema::dropIfExists('documents');
    }
};
