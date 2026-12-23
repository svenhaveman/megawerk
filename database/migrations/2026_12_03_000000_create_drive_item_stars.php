<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Stars are each person's own: anyone who can open something may star it.
        Schema::create('drive_item_stars', function (Blueprint $table) {
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUlid('drive_item_id')->constrained()->cascadeOnDelete();
            $table->timestamp('created_at')->nullable();
            $table->primary(['user_id', 'drive_item_id']);
        });
        DB::table('drive_items')->where('starred', true)->orderBy('id')->select('id', 'user_id')->chunk(500, function ($items) {
            DB::table('drive_item_stars')->insert($items->map(fn ($item) => ['user_id' => $item->user_id, 'drive_item_id' => $item->id, 'created_at' => now()])->all());
        });
        Schema::table('drive_items', function (Blueprint $table) {
            $table->dropColumn('starred');
        });
    }

    public function down(): void
    {
        Schema::table('drive_items', function (Blueprint $table) {
            $table->boolean('starred')->default(false);
        });
        foreach (DB::table('drive_item_stars')->join('drive_items', 'drive_items.id', '=', 'drive_item_stars.drive_item_id')->whereColumn('drive_items.user_id', 'drive_item_stars.user_id')->pluck('drive_item_id') as $id) {
            DB::table('drive_items')->where('id', $id)->update(['starred' => true]);
        }
        Schema::dropIfExists('drive_item_stars');
    }
};
