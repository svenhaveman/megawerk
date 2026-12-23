<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Single sign-on: one identity provider per organization, by OpenID Connect or SAML.
        Schema::create('sso_connections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('organization_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('protocol', 8);
            $table->boolean('enabled')->default(false);
            // Members sign in only through the identity provider; owners keep their password, in case it breaks.
            $table->boolean('enforced')->default(false);
            $table->string('oidc_issuer')->nullable();
            $table->string('oidc_client_id')->nullable();
            $table->text('oidc_client_secret')->nullable();
            $table->string('saml_entity_id')->nullable();
            $table->string('saml_sso_url')->nullable();
            $table->text('saml_certificate')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sso_connections');
    }
};
