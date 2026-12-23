<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A to-do in a task list, maybe with a due date and subtasks. */
class Task extends Model
{
    use HasUlids;

    protected $fillable = ['task_list_id', 'parent_id', 'title', 'notes', 'due_date', 'due_time', 'starred', 'completed_at', 'position', 'repeat'];

    protected function casts(): array
    {
        return ['due_date' => 'date:Y-m-d', 'starred' => 'boolean', 'completed_at' => 'datetime', 'position' => 'float', 'repeat' => 'array'];
    }

    public function list(): BelongsTo
    {
        return $this->belongsTo(TaskList::class, 'task_list_id');
    }

    public function subtasks(): HasMany
    {
        return $this->hasMany(Task::class, 'parent_id')->orderBy('position');
    }
}
