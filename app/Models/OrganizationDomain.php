<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An organization's own web address for MegaWerk (Admin console → Web address). */
class OrganizationDomain extends Model
{
    protected $fillable = ['host', 'verification_token', 'verified_at', 'routed', 'hosting_id', 'hosting_status', 'checked_at'];

    protected function casts(): array
    {
        return ['verified_at' => 'datetime', 'routed' => 'boolean', 'checked_at' => 'datetime'];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }
}
