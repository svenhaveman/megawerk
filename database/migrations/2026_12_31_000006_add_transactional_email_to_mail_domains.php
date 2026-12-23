<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mail_domains', function (Blueprint $table) {
            // The domain in Scaleway Transactional Email, which only sends mail from domains added and checked there.
            $table->string('tem_domain_id')->nullable();
            $table->string('tem_status')->nullable();
            // TEM's own DKIM record, published as {project_id}._domainkey.<domain>.
            $table->text('tem_dkim')->nullable();
            // Why the domain isn't sending yet, when TEM says so (or its domain limit is reached).
            $table->string('tem_error', 500)->nullable();
        });

        Schema::table('mail_messages', function (Blueprint $table) {
            // Held mail the mail service couldn't take for now: tried again later, a limited number of times.
            $table->unsignedSmallInteger('send_attempts')->default(0);
        });
    }

    public function down(): void
    {
        Schema::table('mail_messages', fn (Blueprint $table) => $table->dropColumn('send_attempts'));
        Schema::table('mail_domains', fn (Blueprint $table) => $table->dropColumn(['tem_domain_id', 'tem_status', 'tem_dkim', 'tem_error']));
    }
};
