<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A small picture of an image's or a PDF's first page, made on first view: its path on the file's disk, or '' when none can be made.
        Schema::table('drive_items', function (Blueprint $table) {
            $table->string('thumbnail')->nullable();
        });

        // The first page, first slide or the top-left of the first sheet, for thumbnails (see App\Support\Drive\Preview).
        Schema::table('documents', function (Blueprint $table) {
            $table->json('preview')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('drive_items', fn (Blueprint $table) => $table->dropColumn('thumbnail'));
        Schema::table('documents', fn (Blueprint $table) => $table->dropColumn('preview'));
    }
};
