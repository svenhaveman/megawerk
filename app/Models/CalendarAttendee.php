<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;

/** A guest of an event, and their answer. */
class CalendarAttendee extends Model
{
    use HasUlids;

    protected $fillable = ['event_id', 'email', 'name', 'user_id', 'response', 'optional', 'organizer'];

    protected function casts(): array
    {
        return ['optional' => 'boolean', 'organizer' => 'boolean'];
    }
}
