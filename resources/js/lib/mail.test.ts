import { describe, expect, it } from 'vitest';
import { labelTree, scheduleChoices, snoozeChoices } from './mail';

const local = (text: string) => new Date(text);
const names = (choices: { label: string; at: Date }[]) =>
    choices.map((choice) => `${choice.label} ${choice.at.toDateString()} ${choice.at.getHours()}:00`);

describe('snooze choices', () => {
    it('offers later today, tomorrow, the weekend and next week on a weekday morning', () => {
        expect(names(snoozeChoices(local('2026-11-04T10:00')))).toEqual([
            'Later today Wed Nov 04 2026 18:00',
            'Tomorrow Thu Nov 05 2026 8:00',
            'This weekend Sat Nov 07 2026 8:00',
            'Next week Mon Nov 09 2026 8:00',
        ]);
    });

    it('drops later today in the evening, and the weekend once it is Friday', () => {
        expect(names(snoozeChoices(local('2026-11-06T19:00')))).toEqual(['Tomorrow Sat Nov 07 2026 8:00', 'Next week Mon Nov 09 2026 8:00']);
    });

    it('means the coming Monday on a Sunday, not today', () => {
        expect(names(snoozeChoices(local('2026-11-08T12:00'))).at(-1)).toBe('Next week Mon Nov 09 2026 8:00');
    });
});

describe('schedule send choices', () => {
    it('offers Monday morning only when Monday is not tomorrow', () => {
        expect(scheduleChoices(local('2026-11-04T10:00')).map((choice) => choice.label)).toEqual([
            'Tomorrow morning',
            'Tomorrow afternoon',
            'Monday morning',
        ]);
        expect(scheduleChoices(local('2026-11-08T10:00')).map((choice) => choice.label)).toEqual(['Tomorrow morning', 'Tomorrow afternoon']);
    });
});

describe('labelTree', () => {
    const label = (id: string, name: string) => ({ id, name, color: null, show_in_menu: 'show' as const, show_in_list: true });

    it('puts sub-labels under their parents, alphabetically on each level', () => {
        const tree = labelTree([
            label('3', 'Clients/Globex'),
            label('1', 'Travel'),
            label('2', 'Clients'),
            label('4', 'Clients/Acme'),
            label('5', 'Clients/Acme/2026'),
        ]);
        expect(tree.map((node) => [node.leaf, node.depth])).toEqual([
            ['Clients', 0],
            ['Acme', 1],
            ['2026', 2],
            ['Globex', 1],
            ['Travel', 0],
        ]);
        expect(tree[2].ancestors).toEqual(['2', '4']);
        expect(tree.map((node) => node.hasChildren)).toEqual([true, true, false, false, false]);
    });

    it('nests under the nearest label that exists', () => {
        const tree = labelTree([label('1', 'A'), label('2', 'A/B/C'), label('3', 'X/Y')]);
        expect(tree.map((node) => [node.leaf, node.depth])).toEqual([
            ['A', 0],
            ['B/C', 1],
            ['X/Y', 0],
        ]);
    });
});
