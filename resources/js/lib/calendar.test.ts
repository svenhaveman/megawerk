import { describe, expect, it } from 'vitest';
import { describeRule, layout, occurrenceRange, repeatPresets, startOfWeek, viewRange } from './calendar';

const at = (hour: number, minute = 0) => new Date(2026, 10, 9, hour, minute);

describe('laying out overlapping events', () => {
    it('puts overlapping events side by side and gives lone ones the full width', () => {
        const placed = layout([
            { id: 'a', start: at(9), end: at(10) },
            { id: 'b', start: at(9, 30), end: at(11) },
            { id: 'c', start: at(10), end: at(10, 30) },
            { id: 'd', start: at(12), end: at(13) },
        ]);
        const by = Object.fromEntries(placed.map((item) => [item.id, [item.column, item.columns]]));
        expect(by).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] });
    });
});

describe('repeat rules', () => {
    it('offers repeat choices for the start date', () => {
        expect(repeatPresets(new Date(2026, 10, 12)).map((preset) => preset.rule)).toEqual([
            null,
            'FREQ=DAILY',
            'FREQ=WEEKLY;BYDAY=TH',
            'FREQ=MONTHLY;BYDAY=2TH',
            'FREQ=YEARLY',
            'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
        ]);
    });

    it('says what a rule means', () => {
        expect(describeRule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')).toBe('Weekly on weekdays');
        expect(describeRule('FREQ=DAILY;INTERVAL=2;COUNT=5')).toBe('Every 2 days, 5 times');
        expect(describeRule('FREQ=MONTHLY;BYDAY=2TH')).toBe('Monthly on second Thursday');
    });
});

describe('dates', () => {
    it('shows all-day events on their calendar dates wherever you are', () => {
        const { start, end } = occurrenceRange({ start: '2026-11-12T00:00:00Z', end: '2026-11-15T00:00:00Z', all_day: true });
        expect([start.getDate(), end.getDate(), start.getHours()]).toEqual([12, 15, 0]);
    });

    it('starts weeks on Monday and shows six weeks for a month', () => {
        expect(startOfWeek(new Date(2026, 10, 15)).getDate()).toBe(9);
        const { start, end } = viewRange('month', new Date(2026, 10, 20));
        expect([start.getMonth(), start.getDate(), (end.getTime() - start.getTime()) / 86_400_000]).toEqual([9, 26, 42]);
    });
});
