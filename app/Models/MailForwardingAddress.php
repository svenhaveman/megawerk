<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An address a mailbox may forward mail to, once its owner has confirmed it. */
class MailForwardingAddress extends Model
{
    use HasUlids;

    protected $fillable = ['mailbox_id', 'address', 'token_hash', 'verified_at'];

    protected $hidden = ['token_hash'];

    protected function casts(): array
    {
        return ['verified_at' => 'datetime'];
    }

    public function mailbox(): BelongsTo
    {
        return $this->belongsTo(Mailbox::class);
    }
}
