<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;

/** A mailbox's rule for incoming mail: what to match, and what to do with it. */
class MailFilter extends Model
{
    use HasUlids;

    protected $fillable = ['criteria', 'actions'];

    protected function casts(): array
    {
        return ['criteria' => 'array', 'actions' => 'array'];
    }
}
