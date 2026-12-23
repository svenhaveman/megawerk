<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Labels nest by name ("Clients/Acme"), as IMAP folders do. Each says whether it shows in the label list
        // (show, hide, or only with unread mail) and on conversations in the message list.
        Schema::table('mail_labels', function (Blueprint $table) {
            $table->string('show_in_menu', 8)->default('show');
            $table->boolean('show_in_list')->default(true);
        });
    }

    public function down(): void
    {
        Schema::table('mail_labels', function (Blueprint $table) {
            $table->dropColumn(['show_in_menu', 'show_in_list']);
        });
    }
};
