<?php

namespace Tests\Feature\Tasks;

use App\Enums\OrganizationRole;
use App\Models\Organization;
use App\Models\Task;
use App\Models\TaskList;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Tasks: your own lists of to-dos per organization, with subtasks and due dates that Calendar shows. */
class TasksTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        $this->ada = User::factory()->create();
        $this->acme = Organization::factory()->create();
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->actingAs($this->ada->fresh());
    }

    private function listId(): string
    {
        return TaskList::defaultFor($this->ada->fresh())->id;
    }

    private function task(array $data = []): string
    {
        return $this->postJson('/tasks', ['task_list_id' => $this->listId(), 'title' => 'Write report', ...$data])->assertCreated()->json('id');
    }

    public function test_everyone_starts_with_my_tasks(): void
    {
        $this->get('/tasks')->assertInertia(fn (Assert $page) => $page->component('tasks/index')
            ->has('lists', 1)->where('lists.0.name', 'My Tasks')->where('lists.0.tasks', []));
        $this->get('/tasks')->assertInertia(fn (Assert $page) => $page->has('lists', 1));
    }

    public function test_new_tasks_go_on_top_and_subtasks_at_the_bottom(): void
    {
        $first = $this->task(['title' => 'First']);
        $second = $this->task(['title' => 'Second']);
        $sub1 = $this->task(['title' => 'Sub 1', 'parent_id' => $first]);
        $sub2 = $this->task(['title' => 'Sub 2', 'parent_id' => $first]);

        $positions = Task::pluck('position', 'id');
        $this->assertLessThan($positions[$first], $positions[$second]);
        $this->assertLessThan($positions[$sub2], $positions[$sub1]);
    }

    public function test_subtasks_are_one_level_deep(): void
    {
        $parent = $this->task();
        $sub = $this->task(['parent_id' => $parent]);

        $this->postJson('/tasks', ['task_list_id' => $this->listId(), 'parent_id' => $sub])->assertJsonValidationErrors('parent_id');
        // Nor can a task that has subtasks become one.
        $other = $this->task();
        $this->patchJson("/tasks/{$parent}", ['parent_id' => $other])->assertJsonValidationErrors('parent_id');
    }

    public function test_completing_a_task_completes_its_subtasks(): void
    {
        $parent = $this->task();
        $sub = $this->task(['parent_id' => $parent]);

        $this->patchJson("/tasks/{$parent}", ['completed' => true])->assertOk()->assertJson(['completed' => true]);
        $this->assertNotNull(Task::find($sub)->completed_at);

        $this->patchJson("/tasks/{$parent}", ['completed' => false])->assertJson(['completed' => false, 'completed_at' => null]);
    }

    public function test_a_task_moves_to_another_list_with_its_subtasks(): void
    {
        $parent = $this->task();
        $sub = $this->task(['parent_id' => $parent]);
        $shopping = $this->postJson('/tasks/lists', ['name' => 'Shopping'])->assertCreated()->json('id');

        $this->patchJson("/tasks/{$parent}", ['task_list_id' => $shopping])->assertOk();

        $this->assertSame($shopping, Task::find($sub)->task_list_id);
        $this->assertSame($parent, Task::find($sub)->parent_id);
    }

    public function test_due_dates_show_in_calendar_for_the_range_asked(): void
    {
        $this->task(['title' => 'Call the bank', 'due_date' => '2026-11-10', 'due_time' => '09:30']);
        $this->task(['title' => 'Later', 'due_date' => '2026-12-01']);
        $this->task(['title' => 'Someday']);

        $this->getJson('/tasks/due?start=2026-11-09&end=2026-11-15')->assertOk()
            ->assertJsonCount(1, 'tasks')
            ->assertJsonPath('tasks.0.title', 'Call the bank')
            ->assertJsonPath('tasks.0.due_date', '2026-11-10')
            ->assertJsonPath('tasks.0.due_time', '09:30')
            ->assertJsonPath('tasks.0.list_name', 'My Tasks');
        $this->postJson('/tasks', ['task_list_id' => $this->listId(), 'due_time' => '25:00'])->assertJsonValidationErrors('due_time');
    }

    public function test_tasks_are_your_own(): void
    {
        $task = $this->task(['due_date' => '2026-11-10']);
        $grace = User::factory()->create();
        $this->acme->addMember($grace, OrganizationRole::Member);
        $this->actingAs($grace->fresh());

        $this->patchJson("/tasks/{$task}", ['title' => 'Mine now'])->assertNotFound();
        $this->deleteJson("/tasks/{$task}")->assertNotFound();
        $this->postJson('/tasks', ['task_list_id' => Task::find($task)->task_list_id])->assertNotFound();
        $this->getJson('/tasks/due?start=2026-11-01&end=2026-11-30')->assertJsonCount(0, 'tasks');
        // Nor can anyone move a task into someone else's list.
        $this->actingAs($this->ada->fresh());
        $this->patchJson("/tasks/{$task}", ['task_list_id' => TaskList::defaultFor($grace->fresh())->id])->assertNotFound();
    }

    public function test_lists_can_be_renamed_cleared_and_deleted_but_one_stays(): void
    {
        $list = $this->listId();
        $done = $this->task(['completed' => true]);
        $open = $this->task();

        $this->patchJson("/tasks/lists/{$list}", ['name' => 'Work'])->assertJson(['name' => 'Work']);
        $this->deleteJson("/tasks/lists/{$list}/completed")->assertOk();
        $this->assertNull(Task::find($done));
        $this->assertNotNull(Task::find($open));

        $this->deleteJson("/tasks/lists/{$list}")->assertJsonValidationErrors('list');
        $other = $this->postJson('/tasks/lists', ['name' => 'Home'])->json('id');
        $this->deleteJson("/tasks/lists/{$list}")->assertOk();
        $this->assertNull(Task::find($open));
        $this->assertSame([$other], TaskList::pluck('id')->all());
    }

    public function test_finishing_a_repeating_task_makes_the_next_one(): void
    {
        // Every two weeks on Monday and Thursday; 2026-11-09 is a Monday.
        $id = $this->task(['title' => 'Standup notes', 'due_date' => '2026-11-09', 'due_time' => '09:00', 'repeat' => ['freq' => 'weekly', 'interval' => 2, 'weekdays' => [1, 4]]]);

        $next = $this->patchJson("/tasks/{$id}", ['completed' => true])->assertOk()->json('next');
        $this->assertSame(['2026-11-12', '09:00', 'Standup notes'], [$next['due_date'], $next['due_time'], $next['title']]);
        $after = $this->patchJson("/tasks/{$next['id']}", ['completed' => true])->json('next');
        $this->assertSame('2026-11-23', $after['due_date']);

        // Ticking it again doesn't make another.
        $this->patchJson("/tasks/{$id}", ['completed' => false]);
        $this->assertNull($this->patchJson("/tasks/{$id}", ['completed' => true])->json('next'));
        $this->assertSame(3, Task::where('title', 'Standup notes')->count());
    }

    public function test_repeats_end_and_months_keep_their_day(): void
    {
        $monthly = $this->task(['due_date' => '2027-01-31', 'repeat' => ['freq' => 'monthly']]);
        $this->assertSame('2027-02-28', $this->patchJson("/tasks/{$monthly}", ['completed' => true])->json('next.due_date'));

        $twice = $this->task(['due_date' => '2026-11-10', 'repeat' => ['freq' => 'daily', 'count' => 2]]);
        $second = $this->patchJson("/tasks/{$twice}", ['completed' => true])->json('next');
        $this->assertSame(1, $second['repeat']['count']);
        $this->assertNull($this->patchJson("/tasks/{$second['id']}", ['completed' => true])->json('next'));

        $until = $this->task(['due_date' => '2026-12-30', 'repeat' => ['freq' => 'yearly', 'until' => '2027-06-01']]);
        $this->assertNull($this->patchJson("/tasks/{$until}", ['completed' => true])->json('next'));
        $this->postJson('/tasks', ['task_list_id' => $this->listId(), 'repeat' => ['freq' => 'hourly']])->assertJsonValidationErrors('repeat.freq');
    }
}
