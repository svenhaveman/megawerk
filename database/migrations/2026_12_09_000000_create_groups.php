<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Groups in an organization: a mail address that reaches everyone in it, and a way to share with them all.
        Schema::create('groups', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('address')->nullable()->unique();
            $table->text('description')->nullable();
            $table->timestamps();
        });
        Schema::create('group_user', function (Blueprint $table) {
            $table->foreignUlid('group_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->timestamps();
            $table->primary(['group_id', 'user_id']);
        });
        // A file or folder shared with a group; each member gets a share of their own, marked as coming from it.
        Schema::create('drive_item_group_shares', function (Blueprint $table) {
            $table->foreignUlid('drive_item_id')->constrained()->cascadeOnDelete();
            $table->foreignUlid('group_id')->constrained()->cascadeOnDelete();
            $table->string('role', 16);
            $table->timestamps();
            $table->primary(['drive_item_id', 'group_id']);
        });
        Schema::table('drive_item_shares', function (Blueprint $table) {
            $table->foreignUlid('group_id')->nullable()->constrained()->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('drive_item_shares', function (Blueprint $table) {
            $table->dropConstrainedForeignId('group_id');
        });
        Schema::dropIfExists('drive_item_group_shares');
        Schema::dropIfExists('group_user');
        Schema::dropIfExists('groups');
    }
};
