<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A snapshot of a document. Edits keep extending the latest version until
 * there is a quiet spell or the session runs long, so each version is the
 * state at the end of one burst of editing.
 */
class DocumentVersion extends Model
{
    use HasUlids;

    /** A pause this long starts a new version. */
    public const QUIET_MINUTES = 10;

    /** No version covers more than this much continuous editing. */
    public const SESSION_MINUTES = 60;

    protected $fillable = ['content', 'name', 'editors', 'closed_at'];

    protected function casts(): array
    {
        return [
            'content' => 'array',
            'editors' => 'array',
            'closed_at' => 'datetime',
        ];
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(DriveItem::class, 'drive_item_id');
    }

    public static function record(DriveItem $item, array $content, ?int $editorId, bool $close = false, ?string $name = null): self
    {
        if (! $name) {
            DriveActivity::edited($item, $editorId);
        }
        $latest = $item->versions()->latest('created_at')->latest('id')->first();
        $extend = $latest
            && ! $latest->closed_at
            && $latest->updated_at->gt(now()->subMinutes(self::QUIET_MINUTES))
            && $latest->created_at->gt(now()->subMinutes(self::SESSION_MINUTES));

        $attributes = [
            'content' => $content,
            'name' => $name,
            'closed_at' => $close || $name ? now() : null,
        ];

        if ($extend) {
            $latest->update([...$attributes, 'editors' => collect($latest->editors)->push($editorId)->filter()->unique()->values()->all()]);

            return $latest;
        }

        return $item->versions()->create([...$attributes, 'editors' => array_values(array_filter([$editorId]))]);
    }
}
