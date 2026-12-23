<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;

/** Someone a mailbox has written to ("Other contacts"). */
class MailContact extends Model
{
    use HasUlids;

    protected $fillable = ['mailbox_id', 'email', 'name', 'uses', 'last_used_at'];

    protected function casts(): array
    {
        return ['last_used_at' => 'datetime'];
    }
}
