<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Someone asking to join a meeting; a host admits or denies them. */
class MeetingKnock extends Model
{
    use HasUlids;

    protected $fillable = ['meeting_id', 'user_id', 'name', 'secret', 'status'];

    protected $hidden = ['secret'];

    public function meeting(): BelongsTo
    {
        return $this->belongsTo(Meeting::class);
    }
}
