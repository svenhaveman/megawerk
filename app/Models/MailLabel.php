<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;

/**
 * A label of someone's own. Messages carry label ids in their labels list.
 * Labels nest by name: "Clients/Acme" sits under "Clients".
 */
class MailLabel extends Model
{
    use HasUlids;

    public const SHOWN = ['id', 'name', 'color', 'show_in_menu', 'show_in_list'];

    protected $fillable = ['name', 'color', 'show_in_menu', 'show_in_list'];

    protected function casts(): array
    {
        return ['show_in_list' => 'boolean'];
    }
}
