export interface Task {
    id: string;
    task_list_id: string;
    parent_id: string | null;
    title: string | null;
    notes: string | null;
    due_date: string | null;
    due_time: string | null;
    starred: boolean;
    position: number;
    completed: boolean;
    completed_at: string | null;
    repeat: RepeatRule | null;
}

/** How a task repeats; when it's done, the next one is made. */
export interface RepeatRule {
    freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
    interval?: number;
    /** ISO weekdays, 1 = Monday (weekly only). */
    weekdays?: number[];
    until?: string | null;
    count?: number | null;
}

const WEEKDAY = (day: number, style: 'short' | 'long') => new Date(2024, 0, day).toLocaleDateString(undefined, { weekday: style });

/** "Every week on Monday", "Every 2 weeks on Mon, Thu", "Every month on day 31, 3 times", … */
export function describeRepeat(rule: RepeatRule, due: string | null): string {
    const n = Math.max(1, rule.interval ?? 1);
    const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[rule.freq];
    let text = n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
    if (rule.freq === 'weekly') {
        const days = rule.weekdays?.length ? rule.weekdays : due ? [((new Date(`${due}T00:00`).getDay() + 6) % 7) + 1] : [];
        if (days.length) text += ` on ${days.length === 1 ? WEEKDAY(days[0], 'long') : days.map((day) => WEEKDAY(day, 'short')).join(', ')}`;
    }
    if (rule.freq === 'monthly' && due) text += ` on day ${Number(due.slice(8, 10))}`;
    if (rule.until)
        text += `, until ${new Date(`${rule.until}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    if (rule.count) text += `, ${rule.count} more ${rule.count === 1 ? 'time' : 'times'}`;
    return text;
}

export interface TaskList {
    id: string;
    name: string;
    tasks: Task[];
}

export type TaskOrder = 'mine' | 'date' | 'starred' | 'title';

const byPosition = (a: Task, b: Task) => a.position - b.position;

/** Top-level tasks in the chosen order, each with its subtasks (always in their own order). */
export function arrange(tasks: Task[], order: TaskOrder): { task: Task; subtasks: Task[] }[] {
    const top = tasks.filter((task) => !task.parent_id);
    const sorted = [...top].sort((a, b) => {
        if (order === 'date') {
            // Dated tasks first, soonest first; undated ones keep their own order after them.
            const left = a.due_date ? `${a.due_date} ${a.due_time ?? '99:99'}` : '~';
            const right = b.due_date ? `${b.due_date} ${b.due_time ?? '99:99'}` : '~';
            return left === right ? byPosition(a, b) : left < right ? -1 : 1;
        }
        if (order === 'starred' && a.starred !== b.starred) return a.starred ? -1 : 1;
        if (order === 'title') return (a.title ?? '').localeCompare(b.title ?? '') || byPosition(a, b);
        return byPosition(a, b);
    });
    return sorted.map((task) => ({ task, subtasks: tasks.filter((each) => each.parent_id === task.id).sort(byPosition) }));
}

/** A position between two neighbours (either may be missing), for drag-and-drop reordering. */
export function positionBetween(before: number | undefined, after: number | undefined): number {
    if (before === undefined && after === undefined) return 0;
    if (before === undefined) return after! - 1;
    if (after === undefined) return before + 1;
    return (before + after) / 2;
}

/** "Today", "Tomorrow", "Yesterday", "Mon, 3 Nov" or "3 Nov 2027", with the time when there is one. */
export function dueLabel(date: string, time: string | null, today = new Date()): string {
    const [year, month, day] = date.split('-').map(Number);
    const due = new Date(year, month - 1, day);
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const days = Math.round((due.getTime() - start.getTime()) / 86_400_000);
    const name =
        days === 0
            ? 'Today'
            : days === 1
              ? 'Tomorrow'
              : days === -1
                ? 'Yesterday'
                : days > 1 && days < 7
                  ? due.toLocaleDateString(undefined, { weekday: 'long' })
                  : due.toLocaleDateString(undefined, {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                        year: year === today.getFullYear() ? undefined : 'numeric',
                    });
    return time ? `${name}, ${time}` : name;
}

/** Whether a not-yet-done task is past its due date (or time, today). */
export function overdue(task: Pick<Task, 'due_date' | 'due_time' | 'completed'>, now = new Date()): boolean {
    if (!task.due_date || task.completed) return false;
    const pad = (value: number) => String(value).padStart(2, '0');
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    if (task.due_date !== today) return task.due_date < today;
    return task.due_time !== null && task.due_time < `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}
