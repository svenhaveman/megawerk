<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An organization's identity provider for single sign-on (Admin console → Single sign-on). */
class SsoConnection extends Model
{
    public const OIDC = 'oidc';

    public const SAML = 'saml';

    protected $fillable = ['protocol', 'enabled', 'enforced', 'oidc_issuer', 'oidc_client_id', 'oidc_client_secret', 'saml_entity_id', 'saml_sso_url', 'saml_certificate'];

    protected $hidden = ['oidc_client_secret'];

    protected function casts(): array
    {
        return ['enabled' => 'boolean', 'enforced' => 'boolean', 'oidc_client_secret' => 'encrypted'];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    /** Switched on by an admin. */
    public function scopeUsable(Builder $query): void
    {
        $query->where('enabled', true);
    }
}
