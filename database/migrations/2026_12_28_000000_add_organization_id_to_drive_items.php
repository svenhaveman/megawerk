<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Which organization's Drive an item is part of: sharing, links, exports and handing files over stay inside it.
        Schema::table('drive_items', function (Blueprint $table) {
            $table->foreignId('organization_id')->nullable()->after('user_id')->constrained()->nullOnDelete();
            $table->index('organization_id');
        });

        // Only where it's certain: owners in exactly one organization. Items of people in several stay unsorted
        // (null) and keep the old rule, any organization they share with the owner; new items get theirs on creation.
        $single = DB::table('organization_user')->select('user_id')->groupBy('user_id')->havingRaw('count(*) = 1');
        DB::table('drive_items')->whereNull('organization_id')->whereIn('user_id', $single)->update([
            'organization_id' => DB::raw('(select organization_user.organization_id from organization_user where organization_user.user_id = drive_items.user_id)'),
        ]);
    }

    public function down(): void
    {
        Schema::table('drive_items', fn (Blueprint $table) => $table->dropConstrainedForeignId('organization_id'));
    }
};
