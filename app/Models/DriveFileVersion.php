<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An earlier upload of a Drive file, replaced by a newer version. */
class DriveFileVersion extends Model
{
    use HasUlids;

    protected $fillable = ['drive_item_id', 'user_id', 'name', 'mime_type', 'size', 'disk', 'path', 'uploaded_at'];

    protected $hidden = ['disk', 'path'];

    protected function casts(): array
    {
        return ['uploaded_at' => 'datetime', 'size' => 'integer'];
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(DriveItem::class, 'drive_item_id');
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
