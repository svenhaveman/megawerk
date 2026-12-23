<?php

use App\Support\Search\PlainText;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The words in each document, so search finds what's inside.
        Schema::table('documents', function (Blueprint $table) {
            $table->longText('search_text')->nullable();
        });

        DB::table('documents')->select('drive_item_id', 'content')->orderBy('drive_item_id')->chunk(100, function ($documents) {
            foreach ($documents as $document) {
                DB::table('documents')->where('drive_item_id', $document->drive_item_id)
                    ->update(['search_text' => PlainText::of(json_decode((string) $document->content, true))]);
            }
        });
    }

    public function down(): void
    {
        Schema::table('documents', function (Blueprint $table) {
            $table->dropColumn('search_text');
        });
    }
};
