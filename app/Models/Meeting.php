<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A video meeting people join by its code; its hosts decide who gets in. */
class Meeting extends Model
{
    use HasUlids;

    protected $fillable = ['organization_id', 'created_by', 'code', 'title', 'quick_access', 'locked', 'co_hosts', 'last_used_at', 'breakouts'];

    protected function casts(): array
    {
        return ['quick_access' => 'boolean', 'locked' => 'boolean', 'co_hosts' => 'array', 'last_used_at' => 'datetime', 'session_started_at' => 'datetime', 'breakouts' => 'array'];
    }

    public function getRouteKeyName(): string
    {
        return 'code';
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function knocks(): HasMany
    {
        return $this->hasMany(MeetingKnock::class);
    }

    public function recordings(): HasMany
    {
        return $this->hasMany(MeetingRecording::class);
    }

    public function attendances(): HasMany
    {
        return $this->hasMany(MeetingAttendance::class);
    }

    /** The media server's room for breakout room $index (0-based), or the main room. */
    public function roomName(?int $index = null): string
    {
        return $index === null ? $this->code : "{$this->code}~".($index + 1);
    }

    /** The breakout room someone's in while the rooms are open, by identity: its index, or null for the main room. */
    public function breakoutOf(string $identity): ?int
    {
        if (empty($this->breakouts['open'])) {
            return null;
        }
        foreach ($this->breakouts['rooms'] ?? [] as $index => $room) {
            if (in_array($identity, $room['members'] ?? [], true)) {
                return $index;
            }
        }

        return null;
    }

    /** The creator and the co-hosts they named run the meeting. */
    public function isHost(?User $user): bool
    {
        return $user !== null && ($user->id === $this->created_by || in_array($user->id, $this->co_hosts ?? [], true));
    }
}
