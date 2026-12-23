<?php

namespace App\Models;

use App\Support\Drive\Preview;
use App\Support\Search\PlainText;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Document extends Model
{
    protected $primaryKey = 'drive_item_id';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['content', 'version', 'ydoc', 'preview'];

    protected $hidden = ['search_text', 'preview'];

    protected static function booted(): void
    {
        // Kept in step with the content: the text for search, and what its thumbnail shows.
        static::saving(function (self $document) {
            if ($document->isDirty('content')) {
                $document->search_text = PlainText::of($document->content);
                // Unless the editor sent one with the content (spreadsheets, with formulas worked out).
                $document->isDirty('preview') || $document->preview = Preview::of($document->content ?? []);
            }
        });
        // Its file changed: Drive's "last modified", and the thumbnail's address (see drive.items.preview).
        static::saved(fn (self $document) => $document->wasChanged('content') && ! $document->wasRecentlyCreated
            ? DriveItem::whereKey($document->drive_item_id)->update(['updated_at' => now()])
            : null);
    }

    protected function casts(): array
    {
        return [
            'content' => 'array',
            'preview' => 'array',
            'version' => 'integer',
        ];
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(DriveItem::class, 'drive_item_id');
    }
}
