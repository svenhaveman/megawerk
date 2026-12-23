<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('drive_item_shares', function (Blueprint $table) {
            $table->id();
            $table->foreignUlid('drive_item_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('role', 16);
            $table->foreignId('shared_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['drive_item_id', 'user_id']);
            $table->index(['user_id', 'created_at']);
        });

        Schema::table('drive_items', function (Blueprint $table) {
            // Role for anyone in the owner's organization who has the link; null keeps it restricted.
            $table->string('link_role', 16)->nullable();
        });

        Schema::table('documents', function (Blueprint $table) {
            // Yjs state from the collaboration server, base64-encoded. Null means "rebuild from content".
            $table->longText('ydoc')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('documents', function (Blueprint $table) {
            $table->dropColumn('ydoc');
        });

        Schema::table('drive_items', function (Blueprint $table) {
            $table->dropColumn('link_role');
        });

        Schema::dropIfExists('drive_item_shares');
    }
};
