<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One of a person's calendars in an organization. */
class Calendar extends Model
{
    use HasUlids;

    protected $fillable = ['organization_id', 'user_id', 'name', 'color', 'description', 'timezone', 'is_primary', 'org_access', 'feed_token', 'source_url', 'source_synced_at'];

    protected $hidden = ['feed_token'];

    protected function casts(): array
    {
        return ['is_primary' => 'boolean', 'source_synced_at' => 'datetime'];
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function events(): HasMany
    {
        return $this->hasMany(CalendarEvent::class);
    }

    public function members(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'calendar_members')->withPivot('role', 'hidden', 'color')->withTimestamps();
    }
}
