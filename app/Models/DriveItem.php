<?php

namespace App\Models;

use App\Enums\DriveItemType;
use App\Support\Auth\Security;
use App\Support\Drive\Thumbnail;
use App\Support\Edition;
use Database\Factories\DriveItemFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Prunable;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;

class DriveItem extends Model
{
    /** @use HasFactory<DriveItemFactory> */
    use HasFactory, HasUlids, Prunable;

    protected $fillable = [
        'parent_id',
        'source_id',
        'type',
        'name',
        'mime_type',
        'size',
        'disk',
        'path',
        'pending',
        'trashed_at',
        'trashed_via',
        'attachment',
        'link_role',
        'uploaded_by',
        'public_token',
    ];

    protected $hidden = ['disk', 'path', 'pending', 'trashed_via', 'attachment', 'public_token', 'thumbnail'];

    protected static function booted(): void
    {
        // Part of its folder's organization's Drive, or else of the one its owner works in now (see DriveAccess).
        static::creating(function (self $item) {
            $item->organization_id ??= ($item->parent_id ? static::whereKey($item->parent_id)->value('organization_id') : null)
                ?? User::whereKey($item->user_id)->value('current_organization_id');
        });
        // Drive's activity panel: what was made, and what changed.
        static::created(fn (self $item) => $item->pending || $item->attachment ? null : DriveActivity::record($item, 'created'));
        static::updated(fn (self $item) => DriveActivity::fromChanges($item));
        // New bytes (a new version, or an older one restored): the thumbnail is made again on the next view.
        static::updating(function (self $item) {
            if ($item->isDirty('path') && $item->getOriginal('thumbnail') !== null) {
                Thumbnail::forget($item);
                $item->thumbnail = null;
            }
        });
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    /** Whether it may be shared with anyone who has the link: the organization it belongs to decides. */
    public function allowsPublicLink(): bool
    {
        return ! Edition::isDemo() && Security::get($this->organization ?? $this->owner->currentOrganization, 'public_links');
    }

    public function activities(): HasMany
    {
        return $this->hasMany(DriveActivity::class);
    }

    /** Who starred it: stars are each person's own. */
    public function starredBy(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'drive_item_stars')->withPivot('created_at');
    }

    public function isStarredBy(User $user): bool
    {
        return $this->starredBy()->whereKey($user->id)->exists();
    }

    public function star(User $user, bool $starred = true): void
    {
        $starred ? $this->starredBy()->syncWithoutDetaching([$user->id => ['created_at' => now()]]) : $this->starredBy()->detach($user->id);
    }

    /**
     * Add `starred`: whether this person starred it.
     *
     * @param  Builder<self>  $query
     */
    public function scopeWithStarFor(Builder $query, User $user): void
    {
        $query->withExists(['starredBy as starred' => fn ($stars) => $stars->whereKey($user->id)]);
    }

    protected function casts(): array
    {
        return [
            'type' => DriveItemType::class,
            'size' => 'integer',
            'pending' => 'boolean',
            'trashed_at' => 'datetime',
            'attachment' => 'boolean',
        ];
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    public function document(): HasOne
    {
        return $this->hasOne(Document::class);
    }

    public function versions(): HasMany
    {
        return $this->hasMany(DocumentVersion::class);
    }

    /** Who uploaded the file's current bytes (null: its owner). */
    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }

    /** Earlier uploads of a file, newest first. */
    public function fileVersions(): HasMany
    {
        return $this->hasMany(DriveFileVersion::class)->latest('uploaded_at');
    }

    public function comments(): HasMany
    {
        return $this->hasMany(Comment::class);
    }

    public function shares(): HasMany
    {
        return $this->hasMany(DriveItemShare::class);
    }

    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id');
    }

    /** @param Builder<self> $query */
    public function scopeVisible(Builder $query): void
    {
        $query->where('pending', false)->where('attachment', false)->whereNull('trashed_at')->whereNull('trashed_via');
    }

    /** Top-level trashed items, i.e. what the Trash view lists. */
    public function scopeInTrash(Builder $query): void
    {
        $query->where('pending', false)->where('attachment', false)->whereNotNull('trashed_at')->whereNull('trashed_via');
    }

    public function trash(): void
    {
        $this->update(['trashed_at' => now()]);

        if ($this->isFolder()) {
            self::whereIn('id', $this->descendantIds())->whereNull('trashed_via')->update(['trashed_via' => $this->id]);
        }
    }

    public function restore(): void
    {
        $this->update(['trashed_at' => null]);

        self::where('trashed_via', $this->id)->update(['trashed_via' => null]);
    }

    /** @param Builder<self> $query */
    public function scopeFoldersFirst(Builder $query): void
    {
        $query->orderByRaw("case when type = 'folder' then 0 else 1 end")->orderBy('name');
    }

    public function isFolder(): bool
    {
        return $this->type === DriveItemType::Folder;
    }

    public function isTrashed(): bool
    {
        return $this->trashed_at !== null || $this->trashed_via !== null;
    }

    /**
     * The chain of folders from the root down to (but excluding) this item.
     *
     * @return Collection<int, self>
     */
    public function ancestors(): Collection
    {
        $ancestors = collect();
        $current = $this->parent;

        while ($current) {
            $ancestors->prepend($current);
            $current = $current->parent;
        }

        return $ancestors;
    }

    /** @return Collection<int, string> */
    public function descendantIds(): Collection
    {
        $ids = collect();
        $level = collect([$this->id]);

        while ($level->isNotEmpty()) {
            $level = self::whereIn('parent_id', $level)->pluck('id');
            $ids = $ids->merge($level);
        }

        return $ids;
    }

    public function isAncestorOf(self $item): bool
    {
        return $item->ancestors()->contains('id', $this->id);
    }

    /**
     * Delete this item, everything below it and the stored objects.
     */
    public function purge(): void
    {
        $ids = $this->descendantIds()->push($this->id);
        $items = self::whereIn('id', $ids)->get();

        $items->whereNotNull('path')->concat(DriveFileVersion::whereIn('drive_item_id', $ids)->get())->groupBy('disk')->each(
            fn (Collection $files, string $disk) => Storage::disk($disk)->delete($files->pluck('path')->all())
        );
        $items->filter(fn (self $item) => $item->thumbnail)->groupBy('disk')->each(
            fn (Collection $files, string $disk) => Storage::disk($disk)->delete($files->pluck('thumbnail')->all())
        );

        $this->delete();
    }

    /** Abandoned uploads that never completed. */
    public function prunable(): Builder
    {
        return static::where('pending', true)->where('created_at', '<', now()->subDay());
    }

    protected function pruning(): void
    {
        if ($this->path) {
            Storage::disk($this->disk)->delete($this->path);
        }
    }
}
