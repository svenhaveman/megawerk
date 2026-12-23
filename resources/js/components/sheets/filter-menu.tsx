import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CONDITIONS } from '@/lib/sheets/conditional';
import { type ConditionType } from '@/lib/sheets/model';
import { ArrowDownAZ, ArrowUpAZ } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

export interface FilterCondition {
    condition: ConditionType;
    values: string[];
}

export interface FilterMenuState {
    col: number;
    x: number;
    y: number;
}

interface Props {
    menu: FilterMenuState;
    columnName: string;
    values: { value: string; count: number }[];
    hidden: string[];
    condition: FilterCondition | null;
    readOnly: boolean;
    /** Left out in a filter view, where sorting would change everyone's data. */
    onSort?: (ascending: boolean) => void;
    onApply: (hidden: string[], condition: FilterCondition | null) => void;
    onClose: () => void;
}

const MAX_SHOWN = 500;

/** The dropdown under a filter button: sort, and choose which values to show. */
export function FilterMenu({ menu, columnName, values, hidden, condition, readOnly, onSort, onApply, onClose }: Props) {
    const panel = useRef<HTMLDivElement>(null);
    const [search, setSearch] = useState('');
    const [rule, setRule] = useState<FilterCondition | null>(condition);
    const criterion = CONDITIONS.find((each) => each.value === rule?.condition);
    const [unticked, setUnticked] = useState(() => new Set(hidden));

    useEffect(() => {
        const close = (event: MouseEvent) => !panel.current?.contains(event.target as Node) && onClose();
        const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
        window.addEventListener('mousedown', close);
        window.addEventListener('keydown', escape);
        return () => {
            window.removeEventListener('mousedown', close);
            window.removeEventListener('keydown', escape);
        };
    }, [onClose]);

    const shown = useMemo(() => values.filter(({ value }) => value.toLowerCase().includes(search.toLowerCase())), [values, search]);
    const toggle = (value: string) =>
        setUnticked((current) => {
            const next = new Set(current);
            if (next.has(value)) next.delete(value);
            else next.add(value);
            return next;
        });

    // Keep the panel on screen.
    const left = Math.min(menu.x, window.innerWidth - 300);
    const top = Math.min(menu.y + 8, window.innerHeight - 440);

    return (
        <div
            ref={panel}
            role="dialog"
            aria-label={`Filter column ${columnName}`}
            className="bg-popover fixed z-50 w-72 space-y-2 rounded-xl border p-3 text-sm shadow-xl"
            style={{ left, top }}
        >
            {!readOnly && onSort && (
                <>
                    <button className="hover:bg-muted flex w-full items-center gap-2 rounded px-2 py-1.5" onClick={() => onSort(true)}>
                        <ArrowDownAZ className="size-4" /> Sort A → Z
                    </button>
                    <button className="hover:bg-muted flex w-full items-center gap-2 rounded px-2 py-1.5" onClick={() => onSort(false)}>
                        <ArrowUpAZ className="size-4" /> Sort Z → A
                    </button>
                    <hr />
                </>
            )}
            <details open={condition !== null} className="px-2">
                <summary className="cursor-pointer font-medium">Filter by condition</summary>
                <div className="mt-2 space-y-1.5">
                    <select
                        aria-label="Condition"
                        value={rule?.condition ?? ''}
                        onChange={(event) =>
                            setRule(event.target.value ? { condition: event.target.value as ConditionType, values: rule?.values ?? [] } : null)
                        }
                        className="border-input bg-background h-8 w-full rounded-md border px-2 text-sm"
                    >
                        <option value="">None</option>
                        {CONDITIONS.filter((each) => each.value !== 'formula').map((each) => (
                            <option key={each.value} value={each.value}>
                                {each.label}
                            </option>
                        ))}
                    </select>
                    {criterion &&
                        Array.from({ length: criterion.inputs }, (_, index) => (
                            <Input
                                key={`${criterion.value}-${index}`}
                                value={rule?.values[index] ?? ''}
                                placeholder={index === 0 ? 'Value' : 'And'}
                                aria-label={index === 0 ? 'Condition value' : 'Second condition value'}
                                onChange={(event) => {
                                    const next = [...(rule?.values ?? [])];
                                    next[index] = event.target.value;
                                    setRule({ condition: criterion.value, values: next });
                                }}
                                className="h-8"
                            />
                        ))}
                </div>
            </details>
            <p className="px-2 font-medium">Filter by values</p>
            <div className="flex gap-3 px-2 text-xs">
                <button className="text-primary hover:underline" onClick={() => setUnticked(new Set())}>
                    Select all
                </button>
                <button className="text-primary hover:underline" onClick={() => setUnticked(new Set(values.map(({ value }) => value)))}>
                    Clear
                </button>
                <span className="text-muted-foreground ml-auto">
                    {values.length - unticked.size} of {values.length}
                </span>
            </div>
            <Input autoFocus value={search} placeholder="Search" onChange={(event) => setSearch(event.target.value)} className="h-8" />
            <ul className="max-h-60 overflow-y-auto" aria-label="Values">
                {shown.slice(0, MAX_SHOWN).map(({ value, count }) => (
                    <li key={value}>
                        <label className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded px-2 py-1">
                            <input type="checkbox" checked={!unticked.has(value)} onChange={() => toggle(value)} />
                            <span className="min-w-0 flex-1 truncate">
                                {value === '' ? <em className="text-muted-foreground">(Blanks)</em> : value}
                            </span>
                            <span className="text-muted-foreground text-xs tabular-nums">{count}</span>
                        </label>
                    </li>
                ))}
                {shown.length > MAX_SHOWN && (
                    <li className="text-muted-foreground px-2 py-1 text-xs">Search to narrow down {shown.length - MAX_SHOWN} more values.</li>
                )}
            </ul>
            <div className="flex justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" onClick={onClose}>
                    Cancel
                </Button>
                <Button size="sm" onClick={() => onApply([...unticked], rule)}>
                    OK
                </Button>
            </div>
        </div>
    );
}
