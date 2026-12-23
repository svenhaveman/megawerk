<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** An appointment schedule: bookable times on a public page, booked into the owner's calendar. */
class BookingPage extends Model
{
    use HasUlids;

    protected $fillable = ['organization_id', 'user_id', 'calendar_id', 'slug', 'title', 'description', 'duration', 'buffer_before', 'buffer_after', 'availability', 'timezone', 'min_notice', 'max_days', 'max_per_day', 'location', 'active'];

    protected function casts(): array
    {
        return ['availability' => 'array', 'active' => 'boolean'];
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function calendar(): BelongsTo
    {
        return $this->belongsTo(Calendar::class);
    }

    public function bookings(): HasMany
    {
        return $this->hasMany(CalendarEvent::class);
    }
}
