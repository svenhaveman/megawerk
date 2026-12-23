<?php

namespace App\Http\Controllers\Tasks;

use App\Http\Controllers\Controller;
use App\Models\Task;
use App\Models\TaskList;
use App\Models\User;
use App\Support\Tasks\Repeat;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/** Tasks: lists of to-dos with subtasks, due dates and stars. */
class TaskController extends Controller
{
    public function index(Request $request): Response
    {
        $user = $request->user();
        abort_unless($user->currentOrganization, 409, 'Join or create an organization first.');
        TaskList::defaultFor($user);

        return Inertia::render('tasks/index', ['lists' => $this->lists($user)]);
    }

    /** Tasks due in a range of days, for Calendar. */
    public function due(Request $request): JsonResponse
    {
        $data = $request->validate(['start' => ['required', 'date'], 'end' => ['required', 'date', 'after_or_equal:start']]);
        $tasks = Task::whereIn('task_list_id', TaskList::ownedBy($request->user())->select('id'))
            ->whereNotNull('due_date')->whereBetween('due_date', [substr($data['start'], 0, 10), substr($data['end'], 0, 10)])
            ->with('list:id,name')->orderBy('due_date')->orderBy('due_time')->get();

        return response()->json(['tasks' => $tasks->map(fn (Task $task) => [...$this->present($task), 'list_name' => $task->list->name])]);
    }

    public function storeList(Request $request): JsonResponse
    {
        $user = $request->user();
        $data = $request->validate(['name' => ['required', 'string', 'max:255']]);
        $list = TaskList::create([...$data, 'organization_id' => $user->current_organization_id, 'user_id' => $user->id, 'position' => (int) TaskList::ownedBy($user)->max('position') + 1]);

        return response()->json($list->only('id', 'name'), 201);
    }

    public function updateList(Request $request, TaskList $list): JsonResponse
    {
        $this->ownList($request, $list);
        $list->update($request->validate(['name' => ['required', 'string', 'max:255']]));

        return response()->json($list->only('id', 'name'));
    }

    public function destroyList(Request $request, TaskList $list): JsonResponse
    {
        $this->ownList($request, $list);
        if (TaskList::ownedBy($request->user())->count() <= 1) {
            throw ValidationException::withMessages(['list' => 'You need at least one list.']);
        }
        $list->delete();

        return response()->json(['ok' => true]);
    }

    /** Clear the list's completed tasks. */
    public function clearCompleted(Request $request, TaskList $list): JsonResponse
    {
        $this->ownList($request, $list);
        $list->tasks()->whereNotNull('completed_at')->delete();

        return response()->json(['ok' => true]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $list = TaskList::findOrFail($data['task_list_id']);
        $this->ownList($request, $list);
        $parent = $this->parent($list, $data['parent_id'] ?? null);
        // New tasks go on top (subtasks at the bottom of their task).
        $siblings = $list->tasks()->where('parent_id', $parent?->id);
        $data['position'] ??= $parent ? ((float) $siblings->max('position')) + 1 : ((float) $siblings->min('position')) - 1;
        $task = Task::create([...collect($data)->except('completed')->all(), 'parent_id' => $parent?->id, 'completed_at' => ($data['completed'] ?? false) ? now() : null]);

        return response()->json($this->present($task->refresh()), 201);
    }

    public function update(Request $request, Task $task): JsonResponse
    {
        $this->ownList($request, $task->list);
        $data = $this->validated($request, partial: true);
        if (isset($data['task_list_id']) && $data['task_list_id'] !== $task->task_list_id) {
            $target = TaskList::findOrFail($data['task_list_id']);
            $this->ownList($request, $target);
            // Moving to another list takes the subtasks along.
            $task->subtasks()->update(['task_list_id' => $target->id]);
            $data['parent_id'] = $data['parent_id'] ?? null;
        }
        if (array_key_exists('parent_id', $data)) {
            $parent = $this->parent(TaskList::find($data['task_list_id'] ?? $task->task_list_id), $data['parent_id']);
            if ($parent && ($parent->is($task) || $task->subtasks()->exists())) {
                throw ValidationException::withMessages(['parent_id' => 'A task with subtasks can’t become a subtask.']);
            }
        }
        $next = null;
        if (array_key_exists('completed', $data)) {
            // A repeating task, done for the first time: the next one is made.
            if ($data['completed'] && ! $task->completed_at && $task->repeat && $task->due_date) {
                $next = $this->repeatAfter($task);
                // The repeat goes on with the next one, so ticking this one again makes no other.
                $data['repeat'] = null;
            }
            $data['completed_at'] = $data['completed'] ? ($task->completed_at ?? now()) : null;
            // Completing a task completes its subtasks.
            if ($data['completed']) {
                $task->subtasks()->whereNull('completed_at')->update(['completed_at' => now()]);
            }
        }
        $task->update(collect($data)->except('completed')->all());

        return response()->json([...$this->present($task->refresh()), 'next' => $next ? $this->present($next) : null]);
    }

    private function repeatAfter(Task $task): ?Task
    {
        $date = Repeat::next($task->repeat, CarbonImmutable::parse($task->due_date));
        if (! $date) {
            return null;
        }

        return Task::create([
            ...$task->only('task_list_id', 'parent_id', 'title', 'notes', 'due_time', 'starred', 'position'),
            'due_date' => $date->toDateString(),
            'repeat' => Repeat::after($task->repeat),
        ])->refresh();
    }

    public function destroy(Request $request, Task $task): JsonResponse
    {
        $this->ownList($request, $task->list);
        $task->delete();

        return response()->json(['ok' => true]);
    }

    private function lists(User $user): array
    {
        return TaskList::ownedBy($user)->orderBy('position')->with(['tasks' => fn ($tasks) => $tasks->orderBy('position')])->get()
            ->map(fn (TaskList $list) => [...$list->only('id', 'name'), 'tasks' => $list->tasks->map(fn (Task $task) => $this->present($task))->values()])->all();
    }

    private function present(Task $task): array
    {
        return [
            ...$task->only('id', 'task_list_id', 'parent_id', 'title', 'notes', 'due_time', 'starred', 'position', 'repeat'),
            'due_date' => $task->due_date?->format('Y-m-d'),
            'completed' => $task->completed_at !== null,
            'completed_at' => $task->completed_at,
        ];
    }

    private function parent(?TaskList $list, ?string $id): ?Task
    {
        if (! $id) {
            return null;
        }
        $parent = Task::where('task_list_id', $list?->id)->findOrFail($id);
        if ($parent->parent_id) {
            throw ValidationException::withMessages(['parent_id' => 'Subtasks can’t have subtasks of their own.']);
        }

        return $parent;
    }

    private function ownList(Request $request, ?TaskList $list): void
    {
        $user = $request->user();
        abort_unless($list && $list->user_id === $user->id && $list->organization_id === $user->current_organization_id, 404);
    }

    private function validated(Request $request, bool $partial = false): array
    {
        return $request->validate([
            'task_list_id' => [$partial ? 'sometimes' : 'required', 'string'],
            'parent_id' => ['sometimes', 'nullable', 'string'],
            'title' => ['sometimes', 'nullable', 'string', 'max:1024'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:20000'],
            'due_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'due_time' => ['sometimes', 'nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'starred' => ['sometimes', 'boolean'],
            'completed' => ['sometimes', 'boolean'],
            'position' => ['sometimes', 'numeric'],
            'repeat' => ['sometimes', 'nullable', 'array'],
            'repeat.freq' => ['required_with:repeat', Rule::in(Repeat::FREQUENCIES)],
            'repeat.interval' => ['sometimes', 'integer', 'min:1', 'max:999'],
            'repeat.weekdays' => ['sometimes', 'array', 'max:7'],
            'repeat.weekdays.*' => ['integer', 'between:1,7'],
            'repeat.until' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'repeat.count' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:1000'],
        ]);
    }
}
