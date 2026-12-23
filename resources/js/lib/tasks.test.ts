import { describe, expect, it } from 'vitest';
import { arrange, describeRepeat, dueLabel, overdue, type Task } from './tasks';

const task = (id: string, extra: Partial<Task> = {}): Task => ({
    id,
    task_list_id: 'list',
    parent_id: null,
    title: id,
    notes: null,
    due_date: null,
    due_time: null,
    starred: false,
    position: 0,
    completed: false,
    completed_at: null,
    repeat: null,
    ...extra,
});

describe('arrange', () => {
    it('sorts by date with undated tasks last, and keeps subtasks in their own order under their task', () => {
        const tasks = [
            task('undated', { position: 0 }),
            task('later', { position: 1, due_date: '2026-11-20' }),
            task('soon-afternoon', { position: 2, due_date: '2026-11-05', due_time: '15:00' }),
            task('soon', { position: 3, due_date: '2026-11-05' }),
            task('soon-morning', { position: 4, due_date: '2026-11-05', due_time: '09:00' }),
            task('sub-b', { parent_id: 'later', position: 2, due_date: '2026-11-01' }),
            task('sub-a', { parent_id: 'later', position: 1 }),
        ];
        const rows = arrange(tasks, 'date');
        expect(rows.map((row) => row.task.id)).toEqual(['soon-morning', 'soon-afternoon', 'soon', 'later', 'undated']);
        expect(rows[3].subtasks.map((each) => each.id)).toEqual(['sub-a', 'sub-b']);
    });
});

describe('dueLabel and overdue', () => {
    const now = new Date(2026, 10, 4, 12, 0);
    it('names nearby days', () => {
        expect(dueLabel('2026-11-04', null, now)).toBe('Today');
        expect(dueLabel('2026-11-05', '09:30', now)).toBe('Tomorrow, 09:30');
        expect(dueLabel('2026-11-03', null, now)).toBe('Yesterday');
    });
    it('is overdue after the day, or after the time today, unless done', () => {
        expect(overdue({ due_date: '2026-11-03', due_time: null, completed: false }, now)).toBe(true);
        expect(overdue({ due_date: '2026-11-04', due_time: null, completed: false }, now)).toBe(false);
        expect(overdue({ due_date: '2026-11-04', due_time: '11:59', completed: false }, now)).toBe(true);
        expect(overdue({ due_date: '2026-11-03', due_time: null, completed: true }, now)).toBe(false);
    });
});

describe('describeRepeat', () => {
    it('says how a task repeats', () => {
        expect(describeRepeat({ freq: 'weekly' }, '2026-11-09')).toBe('Every week on Monday');
        expect(describeRepeat({ freq: 'weekly', interval: 2, weekdays: [1, 4] }, '2026-11-09')).toMatch(/^Every 2 weeks on Mon, Thu$/);
        expect(describeRepeat({ freq: 'monthly', count: 3 }, '2026-11-30')).toBe('Every month on day 30, 3 more times');
    });
});
