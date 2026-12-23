<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mail_attachments', function (Blueprint $table) {
            // Images shown in the body refer to their attachment as cid:<content_id>.
            $table->string('content_id')->nullable()->after('path');
            $table->boolean('inline')->default(false)->after('content_id');
        });
    }

    public function down(): void
    {
        Schema::table('mail_attachments', function (Blueprint $table) {
            $table->dropColumn(['content_id', 'inline']);
        });
    }
};
