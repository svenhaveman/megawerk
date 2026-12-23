<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/** A room (or other resource) people book by adding it to an event. */
class CalendarResource extends Model
{
    use HasUlids;

    protected $fillable = ['organization_id', 'name', 'kind', 'capacity', 'building', 'floor', 'features', 'description'];

    protected function casts(): array
    {
        return ['features' => 'array', 'capacity' => 'integer'];
    }

    public function events(): BelongsToMany
    {
        return $this->belongsToMany(CalendarEvent::class, 'calendar_event_resource', 'resource_id', 'event_id')->withPivot('response');
    }
}
