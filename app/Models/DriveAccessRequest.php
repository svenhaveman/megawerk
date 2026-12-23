<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A request for access to a file or folder: pending, granted or declined. */
class DriveAccessRequest extends Model
{
    use HasUlids;

    protected $fillable = ['drive_item_id', 'user_id', 'role', 'message', 'status', 'decided_by'];

    public function item(): BelongsTo
    {
        return $this->belongsTo(DriveItem::class, 'drive_item_id');
    }

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
