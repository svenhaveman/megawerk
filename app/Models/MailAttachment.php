<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MailAttachment extends Model
{
    use HasUlids;

    protected $fillable = ['name', 'mime_type', 'size', 'disk', 'path', 'content_id', 'inline'];

    protected function casts(): array
    {
        return ['inline' => 'boolean'];
    }

    protected $hidden = ['disk', 'path'];

    public function message(): BelongsTo
    {
        return $this->belongsTo(MailMessage::class, 'mail_message_id');
    }
}
