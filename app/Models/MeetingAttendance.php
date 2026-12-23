<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Someone's time in a meeting, from joining to leaving. */
class MeetingAttendance extends Model
{
    public $timestamps = false;

    protected $fillable = ['meeting_id', 'identity', 'user_id', 'name', 'joined_at', 'left_at'];

    protected function casts(): array
    {
        return ['joined_at' => 'datetime', 'left_at' => 'datetime'];
    }
}
