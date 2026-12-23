<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A list of tasks ("My Tasks", "Shopping", …). */
class TaskList extends Model
{
    use HasUlids;

    protected $fillable = ['organization_id', 'user_id', 'name', 'position'];

    public function tasks(): HasMany
    {
        return $this->hasMany(Task::class);
    }

    /** @param Builder<self> $query */
    public function scopeOwnedBy(Builder $query, User $user): void
    {
        $query->where('organization_id', $user->current_organization_id)->where('user_id', $user->id);
    }

    /** Everyone has a first list, "My Tasks". */
    public static function defaultFor(User $user): self
    {
        return self::ownedBy($user)->orderBy('position')->first()
            ?? self::create(['organization_id' => $user->current_organization_id, 'user_id' => $user->id, 'name' => 'My Tasks']);
    }
}
