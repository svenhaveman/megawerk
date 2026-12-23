import { Panel } from '@/components/sheets/format-panels';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { type PivotSpec, type PivotSummary } from '@/lib/sheets/model';
import { parseSource, SUMMARIES } from '@/lib/sheets/pivot';
import { Trash2, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

/** Insert → Pivot table: which data, and whether it goes on a new sheet or this one. */
export function CreatePivotDialog({
    open,
    initialSource,
    onCreate,
    onClose,
}: {
    open: boolean;
    initialSource: string;
    onCreate: (source: string, where: 'new' | 'here') => void;
    onClose: () => void;
}) {
    const [source, setSource] = useState(initialSource);
    const [where, setWhere] = useState<'new' | 'here'>('new');
    const valid = parseSource(source) !== null;

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (valid) onCreate(source.trim(), where);
    };

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={submit} className="grid gap-4">
                    <DialogHeader>
                        <DialogTitle>Create pivot table</DialogTitle>
                        <DialogDescription>The first row of the data holds the column names.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="pivot-source">Data range</Label>
                        <Input id="pivot-source" value={source} onChange={(event) => setSource(event.target.value)} aria-invalid={!valid} />
                        {!valid && <p className="text-xs text-red-600">Enter a range like Sheet1!A1:D100.</p>}
                    </div>
                    <fieldset className="space-y-1.5">
                        <legend className="mb-1 text-sm">Insert to</legend>
                        <label className="flex items-center gap-2 text-sm">
                            <input type="radio" name="pivot-where" checked={where === 'new'} onChange={() => setWhere('new')} /> New sheet
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                            <input type="radio" name="pivot-where" checked={where === 'here'} onChange={() => setWhere('here')} /> This sheet, at the
                            selected cell
                        </label>
                    </fieldset>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button disabled={!valid}>Create</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

type Group = 'rows' | 'columns';

/** The pivot table editor beside the grid: rows, columns, values and totals. */
export function PivotEditor({
    spec,
    headers,
    onChange,
    onRemove,
    onClose,
}: {
    spec: PivotSpec;
    headers: string[];
    onChange: (spec: PivotSpec) => void;
    onRemove: () => void;
    onClose: () => void;
}) {
    const [source, setSource] = useState(spec.source);
    const update = (patch: Partial<PivotSpec>) => onChange({ ...spec, ...patch });
    const name = (field: number) => headers[field] ?? `Column ${field + 1}`;

    const fieldPicker = (label: string, onPick: (field: number) => void) => (
        <select
            aria-label={label}
            value=""
            onChange={(event) => event.target.value !== '' && onPick(Number(event.target.value))}
            className="border-input bg-background h-8 w-full rounded-md border px-2 text-sm"
        >
            <option value="">{label}</option>
            {headers.map((header, field) => (
                <option key={field} value={field}>
                    {header || `Column ${field + 1}`}
                </option>
            ))}
        </select>
    );

    const groupSection = (group: Group, title: string) => (
        <section className="space-y-2">
            <h3 className="text-sm font-medium">{title}</h3>
            {spec[group].map((entry, index) => (
                <div key={`${entry.field}-${index}`} className="bg-muted/50 flex items-center gap-2 rounded-md border px-2 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-sm">{name(entry.field)}</span>
                    <select
                        aria-label={`Order of ${name(entry.field)}`}
                        value={entry.ascending ? 'asc' : 'desc'}
                        onChange={(event) =>
                            update({
                                [group]: spec[group].map((each, at) => (at === index ? { ...each, ascending: event.target.value === 'asc' } : each)),
                            })
                        }
                        className="bg-background h-7 rounded border px-1 text-xs"
                    >
                        <option value="asc">A → Z</option>
                        <option value="desc">Z → A</option>
                    </select>
                    <button
                        type="button"
                        aria-label={`Remove ${name(entry.field)}`}
                        className="text-muted-foreground rounded p-0.5 hover:bg-black/5"
                        onClick={() => update({ [group]: spec[group].filter((_, at) => at !== index) })}
                    >
                        <X className="size-4" />
                    </button>
                </div>
            ))}
            {fieldPicker(`Add to ${title.toLowerCase()}`, (field) => update({ [group]: [...spec[group], { field, ascending: true }] }))}
        </section>
    );

    return (
        <Panel
            title="Pivot table editor"
            onClose={onClose}
            footer={
                <Button variant="outline" className="w-full text-red-600" onClick={onRemove}>
                    <Trash2 /> Remove pivot table
                </Button>
            }
        >
            <div className="space-y-2">
                <Label htmlFor="pivot-range">Data range</Label>
                <Input
                    id="pivot-range"
                    value={source}
                    onChange={(event) => setSource(event.target.value)}
                    onBlur={() => parseSource(source) && source !== spec.source && update({ source: source.trim() })}
                    aria-invalid={parseSource(source) === null}
                />
            </div>
            {groupSection('rows', 'Rows')}
            {groupSection('columns', 'Columns')}
            <section className="space-y-2">
                <h3 className="text-sm font-medium">Values</h3>
                {spec.values.map((entry, index) => (
                    <div key={`${entry.field}-${index}`} className="bg-muted/50 flex items-center gap-2 rounded-md border px-2 py-1.5">
                        <span className="min-w-0 flex-1 truncate text-sm">{name(entry.field)}</span>
                        <select
                            aria-label={`Summarise ${name(entry.field)} by`}
                            value={entry.summary}
                            onChange={(event) =>
                                update({
                                    values: spec.values.map((each, at) =>
                                        at === index ? { ...each, summary: event.target.value as PivotSummary } : each,
                                    ),
                                })
                            }
                            className="bg-background h-7 rounded border px-1 text-xs"
                        >
                            {SUMMARIES.map((summary) => (
                                <option key={summary.value} value={summary.value}>
                                    {summary.label}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            aria-label={`Remove ${name(entry.field)}`}
                            className="text-muted-foreground rounded p-0.5 hover:bg-black/5"
                            onClick={() => update({ values: spec.values.filter((_, at) => at !== index) })}
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                ))}
                {fieldPicker('Add to values', (field) => update({ values: [...spec.values, { field, summary: 'SUM' }] }))}
            </section>
            <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={spec.totals} onCheckedChange={(on) => update({ totals: on === true })} /> Show totals
            </label>
        </Panel>
    );
}
