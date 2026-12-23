import { Panel, RangeField } from '@/components/sheets/format-panels';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { type Person } from '@/hooks/use-comments';
import { type Protection } from '@/lib/sheets/model';
import { Lock, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

interface Props {
    protections: Protection[];
    sheetName: string;
    selection: string;
    me: number;
    people: Person[];
    onChange: (protections: Protection[]) => void;
    onClose: () => void;
}

/** Data → Protect sheets and ranges: who may edit a range or the whole sheet, or a warning before editing. */
export function ProtectionPanel({ protections, sheetName, selection, me, people, onChange, onClose }: Props) {
    const [editing, setEditing] = useState<string | null>(null);
    const protection = protections.find((each) => each.id === editing);
    const update = (patch: Partial<Protection>) =>
        protection && onChange(protections.map((each) => (each.id === protection.id ? { ...each, ...patch } : each)));
    const add = (range: string | null) => {
        const id = `pr${Date.now().toString(36)}`;
        onChange([...protections, { id, range, description: '', warningOnly: false, editors: [], by: me }]);
        setEditing(id);
    };
    const remove = (id: string) => {
        onChange(protections.filter((each) => each.id !== id));
        setEditing(null);
    };

    if (!protection) {
        return (
            <Panel title="Protected sheets and ranges" onClose={onClose}>
                <p className="text-muted-foreground text-xs">
                    Protection keeps people from changing parts of the spreadsheet by mistake. People with edit access can still change who may edit.
                </p>
                <ul className="space-y-2">
                    {protections.map((each) => (
                        <li key={each.id} className="hover:bg-muted group flex items-center gap-2 rounded-lg border p-2">
                            <Lock className="text-muted-foreground size-4 shrink-0" />
                            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(each.id)}>
                                <span className="block truncate text-sm">{each.description || (each.range ? each.range : sheetName)}</span>
                                <span className="text-muted-foreground block text-xs">
                                    {each.range ?? 'Whole sheet'} · {each.warningOnly ? 'warning only' : `${each.editors.length + 1} can edit`}
                                </span>
                            </button>
                            <button
                                type="button"
                                aria-label="Remove protection"
                                className="text-muted-foreground rounded p-1 opacity-0 group-hover:opacity-100 hover:bg-black/5 focus:opacity-100"
                                onClick={() => remove(each.id)}
                            >
                                <Trash2 className="size-4" />
                            </button>
                        </li>
                    ))}
                </ul>
                <div className="grid gap-2">
                    <Button variant="outline" onClick={() => add(selection)}>
                        <Plus /> Protect range {selection}
                    </Button>
                    <Button variant="outline" onClick={() => add(null)}>
                        <Plus /> Protect sheet “{sheetName}”
                    </Button>
                </div>
            </Panel>
        );
    }

    const mode = protection.warningOnly ? 'warning' : protection.editors.length ? 'custom' : 'only-me';

    return (
        <Panel
            title="Protected sheets and ranges"
            onClose={onClose}
            footer={
                <div className="flex gap-2">
                    <Button variant="outline" className="flex-1 text-red-600" onClick={() => remove(protection.id)}>
                        <Trash2 /> Remove
                    </Button>
                    <Button className="flex-1" onClick={() => setEditing(null)}>
                        Done
                    </Button>
                </div>
            }
        >
            <div className="space-y-2">
                <Label htmlFor="protect-description">Description</Label>
                <Input
                    id="protect-description"
                    defaultValue={protection.description}
                    placeholder="e.g. Totals"
                    onBlur={(event) => update({ description: event.target.value.slice(0, 200) })}
                />
            </div>
            {protection.range !== null ? (
                <RangeField key={protection.id} id="protect-range" value={protection.range} onChange={(range) => update({ range })} />
            ) : (
                <p className="text-sm">Whole sheet “{sheetName}”</p>
            )}
            <fieldset className="space-y-1.5">
                <legend className="mb-1 text-sm font-medium">Editing</legend>
                <label className="flex items-center gap-2 text-sm">
                    <input
                        type="radio"
                        name="protect-mode"
                        checked={mode === 'warning'}
                        onChange={() => update({ warningOnly: true, editors: [] })}
                    />
                    Show a warning when editing
                </label>
                <label className="flex items-center gap-2 text-sm">
                    <input
                        type="radio"
                        name="protect-mode"
                        checked={mode === 'only-me'}
                        onChange={() => update({ warningOnly: false, editors: [] })}
                    />
                    Only you (and the owner) can edit
                </label>
                <label className="flex items-center gap-2 text-sm">
                    <input
                        type="radio"
                        name="protect-mode"
                        checked={mode === 'custom'}
                        onChange={() => update({ warningOnly: false, editors: people.slice(0, 1).map((person) => person.id) })}
                    />
                    Choose who can edit
                </label>
            </fieldset>
            {mode === 'custom' && (
                <ul className="max-h-60 space-y-1.5 overflow-y-auto">
                    {people.map((person) => (
                        <li key={person.id}>
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox
                                    checked={protection.editors.includes(person.id)}
                                    onCheckedChange={(on) =>
                                        update({
                                            editors: on ? [...protection.editors, person.id] : protection.editors.filter((id) => id !== person.id),
                                        })
                                    }
                                />
                                <span className="min-w-0 truncate">
                                    {person.name} <span className="text-muted-foreground text-xs">{person.email}</span>
                                </span>
                            </label>
                        </li>
                    ))}
                </ul>
            )}
        </Panel>
    );
}
