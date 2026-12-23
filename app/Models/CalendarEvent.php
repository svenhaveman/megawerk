<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** An event, a repeating series, or a changed occurrence of one (series_id + original_start). */
class CalendarEvent extends Model
{
    use HasUlids;

    /** A change shows on the calendar too (CalDAV apps watch its tag). */
    protected $touches = ['calendar'];

    protected $fillable = [
        'calendar_id', 'uid', 'title', 'description', 'location', 'all_day', 'starts_at', 'ends_at', 'timezone',
        'rrule', 'exdates', 'until_at', 'series_id', 'original_start', 'color', 'status', 'busy', 'visibility',
        'reminders', 'organizer_id', 'sequence', 'kind', 'auto_decline', 'decline_message', 'dav_uri', 'booking_page_id',
    ];

    protected function casts(): array
    {
        return [
            'all_day' => 'boolean',
            'busy' => 'boolean',
            'auto_decline' => 'boolean',
            'starts_at' => 'immutable_datetime',
            'ends_at' => 'immutable_datetime',
            'until_at' => 'immutable_datetime',
            'original_start' => 'immutable_datetime',
            'exdates' => 'array',
            'reminders' => 'array',
        ];
    }

    public function calendar(): BelongsTo
    {
        return $this->belongsTo(Calendar::class);
    }

    public function series(): BelongsTo
    {
        return $this->belongsTo(self::class, 'series_id');
    }

    public function overrides(): HasMany
    {
        return $this->hasMany(self::class, 'series_id');
    }

    /** Rooms booked for this event, each with whether it accepted. */
    public function resources(): BelongsToMany
    {
        return $this->belongsToMany(CalendarResource::class, 'calendar_event_resource', 'event_id', 'resource_id')->withPivot('response');
    }

    public function attendees(): HasMany
    {
        return $this->hasMany(CalendarAttendee::class, 'event_id');
    }
}
