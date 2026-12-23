<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        // Several signatures per mailbox, one chosen for new mail and one for replies.
        Schema::create('mail_signatures', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->text('html');
            $table->timestamps();
        });
        // Templates: messages to start from.
        Schema::create('mail_templates', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignUlid('mailbox_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('subject')->default('');
            $table->mediumText('html');
            $table->timestamps();
        });
        Schema::table('mail_settings', function (Blueprint $table) {
            $table->string('signature_new', 26)->nullable();
            $table->string('signature_reply', 26)->nullable();
        });
        // The one signature there was becomes the first, for new mail and replies.
        foreach (DB::table('mail_settings')->whereNotNull('signature')->where('signature', '!=', '')->get() as $settings) {
            // An empty editor leaves "<p></p>": that's no signature.
            if (trim(strip_tags($settings->signature)) === '' && ! str_contains($settings->signature, '<img')) {
                continue;
            }
            $id = (string) Str::ulid();
            DB::table('mail_signatures')->insert(['id' => $id, 'mailbox_id' => $settings->mailbox_id, 'name' => 'My signature', 'html' => $settings->signature, 'created_at' => now(), 'updated_at' => now()]);
            DB::table('mail_settings')->where('mailbox_id', $settings->mailbox_id)->update(['signature_new' => $id, 'signature_reply' => $id]);
        }
    }

    public function down(): void
    {
        Schema::table('mail_settings', fn (Blueprint $table) => $table->dropColumn(['signature_new', 'signature_reply']));
        Schema::dropIfExists('mail_templates');
        Schema::dropIfExists('mail_signatures');
    }
};
