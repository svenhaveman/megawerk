import { Panel, RangeField } from '@/components/sheets/format-panels';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { type ValidationRule } from '@/lib/sheets/model';
import { CHIP_COLORS, CRITERIA, criterionOf } from '@/lib/sheets/validation';
import { cn } from '@/lib/utils';
import { Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface Props {
    rules: ValidationRule[];
    /** A rule to open straight away (e.g. one just made by Insert → Dropdown). */
    initial: string | null;
    /** The selection, for a new rule. */
    selection: string;
    onChange: (rules: ValidationRule[]) => void;
    onClose: () => void;
}

/** Data → Data validation: the sheet's rules, and an editor for one. */
export function ValidationPanel({ rules, initial, selection, onChange, onClose }: Props) {
    const [editing, setEditing] = useState<string | null>(initial);
    const rule = editing ? rules.find((each) => each.id === editing) : undefined;

    const add = () => {
        const id = `dv${Date.now().toString(36)}`;
        onChange([...rules, { id, range: selection, type: 'list', values: ['Option 1', 'Option 2'], colors: [] }]);
        setEditing(id);
    };
    const update = (patch: Partial<ValidationRule>) => rule && onChange(rules.map((each) => (each.id === rule.id ? { ...each, ...patch } : each)));
    const remove = (id: string) => {
        onChange(rules.filter((each) => each.id !== id));
        setEditing(null);
    };

    // Opening the panel on a sheet without rules starts one on the selection.
    const started = useRef(false);
    useEffect(() => {
        if (started.current || rules.length || initial) return;
        started.current = true;
        add();
    });

    if (!rule) {
        return (
            <Panel title="Data validation rules" onClose={onClose}>
                {rules.length === 0 && <p className="text-muted-foreground text-sm">No rules on this sheet yet.</p>}
                <ul className="space-y-2">
                    {rules.map((each) => (
                        <li key={each.id} className="hover:bg-muted group flex items-center gap-2 rounded-lg border p-2">
                            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(each.id)}>
                                <span className="block truncate text-sm">{criterionOf(each).label}</span>
                                <span className="text-muted-foreground block text-xs">
                                    {each.range}
                                    {each.strict ? ' · rejects invalid input' : ''}
                                </span>
                            </button>
                            <button
                                type="button"
                                aria-label="Delete rule"
                                className="text-muted-foreground rounded p-1 opacity-0 group-hover:opacity-100 hover:bg-black/5 focus:opacity-100"
                                onClick={() => remove(each.id)}
                            >
                                <Trash2 className="size-4" />
                            </button>
                        </li>
                    ))}
                </ul>
                <Button variant="outline" className="w-full" onClick={add}>
                    <Plus /> Add rule
                </Button>
            </Panel>
        );
    }

    const criterion = criterionOf(rule);
    const values = rule.values ?? [];
    const setValue = (index: number, value: string) => {
        const next = [...values];
        next[index] = value;
        update({ values: next });
    };

    return (
        <Panel
            title="Data validation rules"
            onClose={onClose}
            footer={
                <div className="flex gap-2">
                    <Button variant="outline" className="flex-1 text-red-600" onClick={() => remove(rule.id)}>
                        <Trash2 /> Remove rule
                    </Button>
                    <Button className="flex-1" onClick={() => setEditing(null)}>
                        Done
                    </Button>
                </div>
            }
        >
            <RangeField key={rule.id} id="dv-range" value={rule.range} onChange={(range) => update({ range })} />

            <div className="space-y-2">
                <Label htmlFor="dv-criteria">Criteria</Label>
                <select
                    id="dv-criteria"
                    value={CRITERIA.indexOf(criterion)}
                    onChange={(event) => {
                        const next = CRITERIA[Number(event.target.value)];
                        update({
                            type: next.type,
                            condition: next.condition,
                            values: next.type === 'list' ? ['Option 1', 'Option 2'] : [],
                            colors: [],
                        });
                    }}
                    className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                >
                    {CRITERIA.map((each, index) => (
                        <option key={each.label} value={index}>
                            {each.label}
                        </option>
                    ))}
                </select>

                {rule.type === 'list' && (
                    <ListItems
                        key={rule.id}
                        items={values}
                        colors={rule.colors ?? []}
                        onChange={(items, colors) => update({ values: items, colors })}
                    />
                )}

                {rule.type === 'listRange' && (
                    <Input
                        key={rule.id}
                        defaultValue={values[0] ?? ''}
                        placeholder="e.g. Lists!A1:A20"
                        aria-label="Range with the choices"
                        onBlur={(event) => setValue(0, event.target.value.trim())}
                    />
                )}

                {rule.type === 'checkbox' && (
                    <>
                        <label className="flex items-center gap-2 text-sm">
                            <Checkbox checked={values.length > 0} onCheckedChange={(on) => update({ values: on ? ['Yes', 'No'] : [] })} />
                            Use custom cell values
                        </label>
                        {values.length > 0 && (
                            <div className="grid grid-cols-2 gap-2" key={`${rule.id}-custom`}>
                                <Input defaultValue={values[0]} aria-label="Ticked value" onBlur={(event) => setValue(0, event.target.value)} />
                                <Input defaultValue={values[1]} aria-label="Unticked value" onBlur={(event) => setValue(1, event.target.value)} />
                            </div>
                        )}
                    </>
                )}

                {!['list', 'listRange', 'checkbox'].includes(rule.type) &&
                    Array.from({ length: criterion.inputs }, (_, index) => (
                        <Input
                            key={`${rule.id}-${criterion.label}-${index}`}
                            defaultValue={values[index] ?? ''}
                            placeholder={
                                rule.type === 'formula'
                                    ? '=ISNUMBER(A1)'
                                    : rule.type === 'date'
                                      ? '2025-12-31 or =TODAY()'
                                      : index === 0
                                        ? 'Value or formula'
                                        : 'And'
                            }
                            aria-label={index === 0 ? 'Value' : 'Second value'}
                            onBlur={(event) => setValue(index, event.target.value)}
                        />
                    ))}
            </div>

            <div className="space-y-3 border-t pt-4">
                <p className="text-sm font-medium">Advanced options</p>
                <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={rule.help !== undefined} onCheckedChange={(on) => update({ help: on ? '' : undefined })} />
                    Show help text for a selected cell
                </label>
                {rule.help !== undefined && (
                    <textarea
                        key={`${rule.id}-help`}
                        defaultValue={rule.help}
                        rows={2}
                        maxLength={500}
                        placeholder="e.g. Pick a status from the list"
                        aria-label="Help text"
                        onBlur={(event) => update({ help: event.target.value })}
                        className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
                    />
                )}
                <fieldset className="space-y-1.5">
                    <legend className="mb-1 text-sm">If the data is invalid</legend>
                    {[
                        { strict: false, label: 'Show a warning' },
                        { strict: true, label: 'Reject the input' },
                    ].map((option) => (
                        <label key={option.label} className="flex items-center gap-2 text-sm">
                            <input
                                type="radio"
                                name="dv-invalid"
                                checked={!!rule.strict === option.strict}
                                onChange={() => update({ strict: option.strict })}
                            />
                            {option.label}
                        </label>
                    ))}
                </fieldset>
            </div>
        </Panel>
    );
}

/** The items of a dropdown, each with its chip colour. */
function ListItems({
    items,
    colors,
    onChange,
}: {
    items: string[];
    colors: (string | null)[];
    onChange: (items: string[], colors: (string | null)[]) => void;
}) {
    const [rows, setRows] = useState(() => (items.length ? items : ['']).map((item, index) => ({ item, color: colors[index] ?? null })));
    const save = (next: typeof rows) => {
        setRows(next);
        const kept = next.filter((row) => row.item.trim() !== '');
        onChange(
            kept.map((row) => row.item.trim()),
            kept.map((row) => row.color),
        );
    };
    const cycle = (color: string | null) => {
        const index = color ? CHIP_COLORS.indexOf(color) : -1;
        return index + 1 < CHIP_COLORS.length ? CHIP_COLORS[index + 1] : null;
    };

    return (
        <div className="space-y-1.5">
            {rows.map((row, index) => (
                <div key={index} className="flex items-center gap-1.5">
                    <button
                        type="button"
                        aria-label={`Change the colour of item ${index + 1}`}
                        title="Change colour"
                        onClick={() => save(rows.map((each, at) => (at === index ? { ...each, color: cycle(each.color) } : each)))}
                        className={cn('size-6 shrink-0 rounded-full border', !row.color && 'bg-[#e8eaed]')}
                        style={{ background: row.color ?? undefined }}
                    />
                    <Input
                        value={row.item}
                        placeholder={`Item ${index + 1}`}
                        aria-label={`Item ${index + 1}`}
                        onChange={(event) => setRows(rows.map((each, at) => (at === index ? { ...each, item: event.target.value } : each)))}
                        onBlur={() => save(rows)}
                        onKeyDown={(event) => event.key === 'Enter' && save([...rows, { item: '', color: null }])}
                        className="h-8"
                    />
                    <button
                        type="button"
                        aria-label={`Remove item ${index + 1}`}
                        className="text-muted-foreground hover:bg-muted rounded p-1"
                        onClick={() => save(rows.filter((_, at) => at !== index))}
                    >
                        <X className="size-4" />
                    </button>
                </div>
            ))}
            <Button variant="ghost" size="sm" onClick={() => setRows([...rows, { item: '', color: null }])}>
                <Plus /> Add another item
            </Button>
        </div>
    );
}

/** The list that opens from a dropdown cell's arrow. */
export function DropdownPicker({
    x,
    y,
    items,
    colors,
    current,
    onPick,
    onClose,
}: {
    x: number;
    y: number;
    items: string[];
    colors: (string | null)[];
    current: string;
    onPick: (value: string) => void;
    onClose: () => void;
}) {
    const panel = useRef<HTMLDivElement>(null);
    const [search, setSearch] = useState('');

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

    const shown = items.filter((item) => item.toLowerCase().includes(search.toLowerCase()));

    return (
        <div
            ref={panel}
            role="listbox"
            aria-label="Choices"
            className="bg-popover fixed z-50 max-h-80 w-56 overflow-y-auto rounded-lg border p-1 text-sm shadow-xl"
            style={{ left: Math.min(x - 200, window.innerWidth - 240), top: Math.min(y + 10, window.innerHeight - 330) }}
        >
            {items.length > 8 && (
                <Input autoFocus value={search} placeholder="Search" onChange={(event) => setSearch(event.target.value)} className="mb-1 h-8" />
            )}
            {shown.length === 0 && <p className="text-muted-foreground px-2 py-1.5">No matching items.</p>}
            {shown.map((item) => (
                <button
                    key={item}
                    type="button"
                    role="option"
                    aria-selected={item.toLowerCase() === current.toLowerCase()}
                    onClick={() => onPick(item)}
                    className={cn(
                        'hover:bg-muted flex w-full items-center rounded px-2 py-1.5 text-left',
                        item.toLowerCase() === current.toLowerCase() && 'bg-muted',
                    )}
                >
                    <span
                        className="truncate rounded-full px-2 text-[12px] leading-[18px] text-black"
                        style={{ background: colors[items.indexOf(item)] ?? '#e8eaed' }}
                    >
                        {item}
                    </span>
                </button>
            ))}
        </div>
    );
}
