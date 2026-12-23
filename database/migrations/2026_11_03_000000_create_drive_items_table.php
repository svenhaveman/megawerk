<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->unsignedBigInteger('storage_quota')->nullable();
        });

        Schema::create('drive_items', function (Blueprint $table) {
            // The key comes first: PostgreSQL only accepts the self-reference below once id is unique.
            $table->ulid('id');
            $table->primary('id');
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUlid('parent_id')->nullable()->constrained('drive_items')->cascadeOnDelete();
            $table->string('type', 16);
            $table->string('name');
            $table->string('mime_type')->nullable();
            $table->unsignedBigInteger('size')->default(0);
            $table->string('disk')->nullable();
            $table->string('path')->nullable();
            $table->boolean('pending')->default(false);
            $table->boolean('starred')->default(false);
            $table->timestamp('trashed_at')->nullable();
            // Set on everything inside a trashed folder, so only the folder shows in Trash.
            $table->ulid('trashed_via')->nullable()->index();
            $table->timestamps();

            $table->index(['user_id', 'parent_id', 'trashed_at']);
            $table->index(['user_id', 'name']);
            $table->index(['user_id', 'trashed_at', 'updated_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('drive_items');

        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('storage_quota');
        });
    }
};
