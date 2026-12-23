<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A meeting being recorded (or recorded): where the file goes, and the Drive item it became. */
class MeetingRecording extends Model
{
    use HasUlids;

    protected $fillable = ['meeting_id', 'started_by', 'egress_id', 'path', 'status', 'drive_item_id', 'ended_at'];

    protected function casts(): array
    {
        return ['ended_at' => 'datetime'];
    }

    public function meeting(): BelongsTo
    {
        return $this->belongsTo(Meeting::class);
    }
}
