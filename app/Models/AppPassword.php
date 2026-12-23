<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;

/** A password for one mail app (IMAP and SMTP), apart from the account password and revocable on its own. */
class AppPassword extends Model
{
    use HasUlids;

    protected $fillable = ['user_id', 'name', 'password', 'last_used_at'];

    protected $hidden = ['password'];

    protected function casts(): array
    {
        return ['password' => 'hashed', 'last_used_at' => 'datetime'];
    }
}
