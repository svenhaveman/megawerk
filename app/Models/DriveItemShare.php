<?php

namespace App\Models;

use App\Enums\DriveRole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DriveItemShare extends Model
{
    protected $fillable = ['user_id', 'role', 'shared_by', 'group_id'];

    protected function casts(): array
    {
        return ['role' => DriveRole::class];
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(DriveItem::class, 'drive_item_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
