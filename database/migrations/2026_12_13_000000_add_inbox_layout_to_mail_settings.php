<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // How the inbox looks: which conversations come first, a reading pane, and how tightly the list is packed.
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->string('inbox_type', 16)->default('default');
            $table->string('reading_pane', 8)->default('none');
            $table->string('density', 16)->default('default');
        });
    }

    public function down(): void
    {
        Schema::table('mail_settings', fn (Blueprint $table) => $table->dropColumn(['inbox_type', 'reading_pane', 'density']));
    }
};
