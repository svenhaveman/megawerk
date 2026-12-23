<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A domain an organization receives mail on. */
class MailDomain extends Model
{
    use HasUlids;

    protected $fillable = ['domain', 'is_default', 'verified_at', 'dkim_selector', 'dkim_public_key', 'dkim_private_key', 'verification_token', 'dns', 'dns_checked_at', 'tem_domain_id', 'tem_status', 'tem_dkim', 'tem_error'];

    protected $hidden = ['dkim_private_key'];

    protected function casts(): array
    {
        return ['is_default' => 'boolean', 'verified_at' => 'datetime', 'dkim_private_key' => 'encrypted', 'dns' => 'array', 'dns_checked_at' => 'datetime'];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }
}
