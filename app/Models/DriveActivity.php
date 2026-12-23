<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Something that happened to a file or folder: made, renamed, moved, shared, edited, … */
class DriveActivity extends Model
{
    use HasUlids;

    public const UPDATED_AT = null;

    /** Edits by the same person within this many minutes count as one. */
    private const EDIT_MINUTES = 60;

    protected $fillable = ['drive_item_id', 'user_id', 'action', 'details'];

    protected function casts(): array
    {
        return ['details' => 'array'];
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(DriveItem::class, 'drive_item_id');
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /** Note what happened, by whoever is signed in unless someone else is named. */
    public static function record(DriveItem $item, string $action, array $details = [], ?int $actorId = null): void
    {
        self::create(['drive_item_id' => $item->id, 'user_id' => $actorId ?? auth()->id(), 'action' => $action, 'details' => $details ?: null]);
    }

    /** Someone edited a document: one entry per person per hour of editing, at the latest edit. */
    public static function edited(DriveItem $item, ?int $actorId): void
    {
        self::where('drive_item_id', $item->id)->where('action', 'edited')->where('user_id', $actorId)
            ->where('created_at', '>', now()->subMinutes(self::EDIT_MINUTES))->delete();
        self::record($item, 'edited', actorId: $actorId);
    }

    /** What changed on the item itself, from its own save. */
    public static function fromChanges(DriveItem $item): void
    {
        if ($item->attachment) {
            return;
        }
        if ($item->wasChanged('pending') && ! $item->pending) {
            self::record($item, 'uploaded');
        }
        if ($item->wasChanged('name')) {
            self::record($item, 'renamed', ['from' => $item->getOriginal('name'), 'to' => $item->name]);
        }
        if ($item->wasChanged('parent_id')) {
            $name = fn (?string $id) => $id ? DriveItem::whereKey($id)->value('name') : null;
            self::record($item, 'moved', ['from' => $name($item->getOriginal('parent_id')), 'to' => $name($item->parent_id)]);
        }
        if ($item->wasChanged('trashed_at')) {
            self::record($item, $item->trashed_at ? 'trashed' : 'restored');
        }
        if ($item->wasChanged('link_role')) {
            self::record($item, 'link', ['role' => $item->link_role]);
        }
        if ($item->wasChanged('public_token')) {
            self::record($item, 'public_link', ['on' => $item->public_token !== null]);
        }
    }
}
