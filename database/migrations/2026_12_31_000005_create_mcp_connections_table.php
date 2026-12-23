<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // AI assistants (MCP) someone connected: which app, for which of their organizations (Settings → Connected apps).
        Schema::create('mcp_connections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('oauth_client_id')->constrained('oauth_clients')->cascadeOnDelete();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'oauth_client_id']);
        });

        // Apps that name themselves by the address of their metadata document (OAuth Client ID Metadata Documents).
        Schema::table('oauth_clients', function (Blueprint $table) {
            $table->string('metadata_url', 2048)->nullable();
            $table->timestamp('metadata_fetched_at')->nullable();
            $table->string('client_uri', 2048)->nullable();
            $table->index('metadata_url');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mcp_connections');
        Schema::table('oauth_clients', function (Blueprint $table) {
            $table->dropIndex(['metadata_url']);
            $table->dropColumn(['metadata_url', 'metadata_fetched_at', 'client_uri']);
        });
    }
};
