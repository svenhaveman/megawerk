<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('drive_items', function (Blueprint $table) {
            // The uploaded file (e.g. an .xlsx) a document or spreadsheet was converted from.
            $table->foreignUlid('source_id')->nullable()->after('parent_id')->constrained('drive_items')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('drive_items', function (Blueprint $table) {
            $table->dropConstrainedForeignId('source_id');
        });
    }
};
