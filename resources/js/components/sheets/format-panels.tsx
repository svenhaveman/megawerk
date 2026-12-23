import { ColorGrid } from '@/components/docs/color-grid';
import { Tool } from '@/components/docs/toolbar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { parseChartRange } from '@/lib/sheets/charts';
import { BANDING_PRESETS, CONDITIONS } from '@/lib/sheets/conditional';
import { type Banding, type ConditionalRule, type ConditionType } from '@/lib/sheets/model';
import { cn } from '@/lib/utils';
import { Baseline, Bold, Italic, PaintBucket, Plus, Strikethrough, Trash2, Underline, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

export function Panel({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
    return (
        <aside className="bg-background flex w-80 shrink-0 flex-col border-l" aria-label={title}>
            <div className="flex items-center gap-2 border-b px-4 py-3">
                <h2 className="flex-1 text-sm font-semibold">{title}</h2>
                <Button variant="ghost" size="icon" className="size-7" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`}>
                    <X />
                </Button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto p-4">{children}</div>
            {footer && <div className="border-t p-4">{footer}</div>}
        </aside>
    );
}

/** A range field that only reports valid A1 ranges, on blur or Enter. */
export function RangeField({ id, value, onChange }: { id: string; value: string; onChange: (range: string) => void }) {
    const [text, setText] = useState(value);
    const valid = parseChartRange(text) !== null;
    const commit = () => valid && text.trim().toUpperCase() !== value && onChange(text.trim().toUpperCase());

    return (
        <div className="space-y-2">
            <Label htmlFor={id}>Apply to range</Label>
            <Input
                id={id}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onBlur={commit}
                onKeyDown={(event) => event.key === 'Enter' && commit()}
                aria-invalid={!valid}
            />
            {!valid && <p className="text-xs text-red-600">Enter a range like A1:C10.</p>}
        </div>
    );
}

const SCALE_PRESETS: NonNullable<ConditionalRule['scale']>[] = [
    { min: '#ffffff', mid: null, max: '#57bb8a' },
    { min: '#e67c73', mid: '#ffd666', max: '#57bb8a' },
    { min: '#57bb8a', mid: '#ffd666', max: '#e67c73' },
    { min: '#ffffff', mid: null, max: '#e67c73' },
    { min: '#ffffff', mid: null, max: '#4285f4' },
];

const gradient = (scale: NonNullable<ConditionalRule['scale']>) =>
    `linear-gradient(to right, ${[scale.min, scale.mid, scale.max].filter(Boolean).join(', ')})`;

function describe(rule: ConditionalRule): string {
    if (rule.kind === 'scale') return 'Colour scale';
    const condition = CONDITIONS.find((each) => each.value === rule.condition);
    const values = (rule.values ?? []).filter(Boolean);
    return [condition?.label ?? '', values.join(' and ')].filter(Boolean).join(' ');
}

interface ConditionalProps {
    rules: ConditionalRule[];
    /** The selection, as the range for a new rule. */
    selection: string;
    onChange: (rules: ConditionalRule[]) => void;
    onClose: () => void;
}

/** Format → Conditional formatting: the sheet's rules in order, and an editor for one rule. */
export function ConditionalFormatPanel({ rules, selection, onChange, onClose }: ConditionalProps) {
    const [editing, setEditing] = useState<string | null>(null);
    const rule = editing && editing !== 'new' ? rules.find((each) => each.id === editing) : undefined;

    const add = () => {
        const id = `cf${Date.now().toString(36)}`;
        onChange([...rules, { id, range: selection, kind: 'single', condition: 'notEmpty', values: [], style: { bg: '#b7e1cd' } }]);
        setEditing(id);
    };
    const update = (patch: Partial<ConditionalRule>) => rule && onChange(rules.map((each) => (each.id === rule.id ? { ...each, ...patch } : each)));
    const remove = (id: string) => {
        onChange(rules.filter((each) => each.id !== id));
        setEditing(null);
    };

    // Opening the panel on a sheet without rules starts one on the selection.
    const started = useRef(false);
    useEffect(() => {
        if (started.current || rules.length) return;
        started.current = true;
        add();
    });

    if (!rule) {
        return (
            <Panel title="Conditional format rules" onClose={onClose}>
                {rules.length === 0 && <p className="text-muted-foreground text-sm">No rules on this sheet yet.</p>}
                <ul className="space-y-2">
                    {rules.map((each) => (
                        <li key={each.id}>
                            <div className="hover:bg-muted group flex w-full items-center gap-3 rounded-lg border p-2 text-left">
                                <button
                                    type="button"
                                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                                    onClick={() => setEditing(each.id)}
                                >
                                    <span
                                        className="flex size-9 shrink-0 items-center justify-center rounded border text-sm"
                                        style={
                                            each.kind === 'scale' && each.scale
                                                ? { background: gradient(each.scale) }
                                                : {
                                                      background: each.style?.bg,
                                                      color: each.style?.color,
                                                      fontWeight: each.style?.b ? 700 : undefined,
                                                      fontStyle: each.style?.i ? 'italic' : undefined,
                                                  }
                                        }
                                    >
                                        {each.kind === 'single' && '123'}
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm">{describe(each)}</span>
                                        <span className="text-muted-foreground block text-xs">{each.range}</span>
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
                            </div>
                        </li>
                    ))}
                </ul>
                <Button variant="outline" className="w-full" onClick={add}>
                    <Plus /> Add another rule
                </Button>
            </Panel>
        );
    }

    const condition = CONDITIONS.find((each) => each.value === rule.condition) ?? CONDITIONS[0];
    const style = rule.style ?? {};
    const toggle = (key: 'b' | 'i' | 'u' | 's') => update({ style: { ...style, [key]: !style[key] || undefined } });

    return (
        <Panel
            title="Conditional format rules"
            onClose={onClose}
            footer={
                <div className="flex gap-2">
                    <Button variant="outline" className="flex-1 text-red-600" onClick={() => remove(rule.id)}>
                        <Trash2 /> Delete
                    </Button>
                    <Button className="flex-1" onClick={() => setEditing(null)}>
                        Done
                    </Button>
                </div>
            }
        >
            <div className="bg-muted grid grid-cols-2 gap-1 rounded-lg p-1 text-sm" role="tablist">
                {(['single', 'scale'] as const).map((kind) => (
                    <button
                        key={kind}
                        role="tab"
                        aria-selected={rule.kind === kind}
                        className={cn('rounded-md py-1.5', rule.kind === kind && 'bg-background font-medium shadow-sm')}
                        onClick={() => update(kind === 'scale' ? { kind, scale: rule.scale ?? SCALE_PRESETS[1] } : { kind })}
                    >
                        {kind === 'single' ? 'Single colour' : 'Colour scale'}
                    </button>
                ))}
            </div>

            <RangeField key={rule.id} id="cf-range" value={rule.range} onChange={(range) => update({ range })} />

            {rule.kind === 'single' ? (
                <>
                    <div className="space-y-2">
                        <Label htmlFor="cf-condition">Format cells if…</Label>
                        <select
                            id="cf-condition"
                            value={condition.value}
                            onChange={(event) => update({ condition: event.target.value as ConditionType, values: [] })}
                            className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                        >
                            {CONDITIONS.map((each) => (
                                <option key={each.value} value={each.value}>
                                    {each.label}
                                </option>
                            ))}
                        </select>
                        {Array.from({ length: condition.inputs }, (_, index) => (
                            <Input
                                key={`${condition.value}-${index}`}
                                defaultValue={rule.values?.[index] ?? ''}
                                placeholder={condition.value === 'formula' ? '=B2>100' : index === 0 ? 'Value or formula' : 'And'}
                                aria-label={index === 0 ? 'Value' : 'Second value'}
                                onBlur={(event) => {
                                    const values = [...(rule.values ?? [])];
                                    values[index] = event.target.value;
                                    update({ values });
                                }}
                            />
                        ))}
                        {condition.value === 'formula' && (
                            <p className="text-muted-foreground text-xs">
                                Written for the top-left cell of the range; it moves along for the others.
                            </p>
                        )}
                    </div>
                    <div className="space-y-2">
                        <p className="text-sm font-medium">Formatting style</p>
                        <div className="flex items-center gap-0.5 rounded-lg border p-1">
                            <Tool label="Bold" active={!!style.b} onClick={() => toggle('b')}>
                                <Bold className="size-4" />
                            </Tool>
                            <Tool label="Italic" active={!!style.i} onClick={() => toggle('i')}>
                                <Italic className="size-4" />
                            </Tool>
                            <Tool label="Underline" active={!!style.u} onClick={() => toggle('u')}>
                                <Underline className="size-4" />
                            </Tool>
                            <Tool label="Strikethrough" active={!!style.s} onClick={() => toggle('s')}>
                                <Strikethrough className="size-4" />
                            </Tool>
                            <ColorGrid
                                label="Text color"
                                value={style.color ?? null}
                                icon={<Baseline className="size-4" />}
                                onPick={(color) => update({ style: { ...style, color: color ?? undefined } })}
                            />
                            <ColorGrid
                                label="Fill color"
                                value={style.bg ?? null}
                                icon={<PaintBucket className="size-4" />}
                                onPick={(bg) => update({ style: { ...style, bg: bg ?? undefined } })}
                            />
                        </div>
                    </div>
                </>
            ) : (
                <div className="space-y-3">
                    <p className="text-sm font-medium">Preview</p>
                    <div className="h-8 rounded border" style={{ background: gradient(rule.scale!) }} />
                    <div className="grid grid-cols-5 gap-2">
                        {SCALE_PRESETS.map((scale) => (
                            <button
                                key={gradient(scale)}
                                type="button"
                                aria-label="Use this colour scale"
                                className="h-6 rounded border"
                                style={{ background: gradient(scale) }}
                                onClick={() => update({ scale })}
                            />
                        ))}
                    </div>
                    {(['min', 'mid', 'max'] as const).map((point) => (
                        <label key={point} className="flex items-center justify-between gap-2 text-sm">
                            {point === 'min' ? 'Lowest value' : point === 'mid' ? 'Midpoint' : 'Highest value'}
                            <span className="flex items-center gap-2">
                                {point === 'mid' && (
                                    <Checkbox
                                        checked={rule.scale!.mid !== null}
                                        aria-label="Use a midpoint"
                                        onCheckedChange={(on) => update({ scale: { ...rule.scale!, mid: on ? '#ffd666' : null } })}
                                    />
                                )}
                                <input
                                    type="color"
                                    aria-label={`${point} colour`}
                                    disabled={point === 'mid' && rule.scale!.mid === null}
                                    value={rule.scale![point] ?? '#ffd666'}
                                    onChange={(event) => update({ scale: { ...rule.scale!, [point]: event.target.value } })}
                                    className="h-7 w-10 cursor-pointer rounded border disabled:opacity-30"
                                />
                            </span>
                        </label>
                    ))}
                </div>
            )}
        </Panel>
    );
}

interface BandingProps {
    banding: Banding | null;
    selection: string;
    onChange: (banding: Banding) => void;
    onRemove: (id: string) => void;
    onClose: () => void;
}

/** Format → Alternating colours, for the range around the active cell (or a new one on the selection). */
export function AlternatingColorsPanel({ banding, selection, onChange, onRemove, onClose }: BandingProps) {
    const [draft] = useState<Banding>(
        () => banding ?? { id: `band${Date.now().toString(36)}`, range: selection, header: true, footer: false, colors: BANDING_PRESETS[1] },
    );
    const current = banding ?? draft;
    const update = (patch: Partial<Banding>) => onChange({ ...current, ...patch });

    // Opening the panel applies the default style straight away.
    const applied = useRef(false);
    useEffect(() => {
        if (applied.current || banding) return;
        applied.current = true;
        onChange(draft);
    });

    return (
        <Panel
            title="Alternating colours"
            onClose={onClose}
            footer={
                <div className="flex gap-2">
                    <Button variant="outline" className="flex-1 text-red-600" disabled={!banding} onClick={() => onRemove(current.id)}>
                        <Trash2 /> Remove
                    </Button>
                    <Button className="flex-1" onClick={onClose}>
                        Done
                    </Button>
                </div>
            }
        >
            <RangeField key={current.id} id="band-range" value={current.range} onChange={(range) => update({ range })} />
            <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={current.header} onCheckedChange={(on) => update({ header: on === true })} /> Header
                </label>
                <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={current.footer} onCheckedChange={(on) => update({ footer: on === true })} /> Footer
                </label>
            </div>
            <div className="space-y-2">
                <p className="text-sm font-medium">Default styles</p>
                <div className="grid grid-cols-3 gap-2">
                    {BANDING_PRESETS.map((colors) => (
                        <button
                            key={colors.header}
                            type="button"
                            aria-label="Use this style"
                            aria-pressed={current.colors.header === colors.header}
                            onClick={() => update({ colors })}
                            className={cn(
                                'overflow-hidden rounded border',
                                current.colors.header === colors.header && 'ring-primary ring-2 ring-offset-1',
                            )}
                        >
                            {[colors.header, colors.first, colors.second, colors.first].map((color, index) => (
                                <span key={index} className="block h-2.5" style={{ background: color }} />
                            ))}
                        </button>
                    ))}
                </div>
            </div>
            <div className="space-y-2">
                <p className="text-sm font-medium">Custom style</p>
                {(['header', 'first', 'second', 'footer'] as const).map((key) => (
                    <label key={key} className="flex items-center justify-between text-sm">
                        {key === 'header' ? 'Header' : key === 'first' ? 'Colour 1' : key === 'second' ? 'Colour 2' : 'Footer'}
                        <input
                            type="color"
                            aria-label={`${key} colour`}
                            value={current.colors[key]}
                            onChange={(event) => update({ colors: { ...current.colors, [key]: event.target.value } })}
                            className="h-7 w-10 cursor-pointer rounded border"
                        />
                    </label>
                ))}
            </div>
        </Panel>
    );
}
