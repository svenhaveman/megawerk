import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { colName } from '@/lib/sheets/model';
import { type SortKey } from '@/lib/sheets/operations';
import { type Range } from '@/lib/sheets/selection';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';

const columnsOf = (range: Range) => Array.from({ length: range.right - range.left + 1 }, (_, index) => range.left + index);

/** A column's label: its letter, or its header when the range has a header row. */
const label = (col: number, header: ((col: number) => string) | null) => {
    const text = header?.(col);
    return text ? `${text} (${colName(col)})` : `Column ${colName(col)}`;
};

interface Base {
    open: boolean;
    range: Range;
    /** What the first row of the range shows, for header labels. */
    headerText: (col: number) => string;
    onClose: () => void;
}

/** Data → Sort range → Advanced: a header row and several sort columns. */
export function SortRangeDialog({ open, range, headerText, onSort, onClose }: Base & { onSort: (keys: SortKey[], header: boolean) => void }) {
    const [header, setHeader] = useState(false);
    const [keys, setKeys] = useState<SortKey[]>([{ col: range.left, ascending: true }]);
    const columns = columnsOf(range);

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Sort range</DialogTitle>
                    <DialogDescription>
                        {colName(range.left)}
                        {range.top + 1}:{colName(range.right)}
                        {range.bottom + 1}
                    </DialogDescription>
                </DialogHeader>
                <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={header} onCheckedChange={(on) => setHeader(on === true)} /> Data has header row
                </label>
                <div className="space-y-2">
                    {keys.map((key, index) => (
                        <div key={index} className="flex items-center gap-2">
                            <span className="text-muted-foreground w-16 text-xs">{index === 0 ? 'Sort by' : 'then by'}</span>
                            <select
                                aria-label={`Sort column ${index + 1}`}
                                value={key.col}
                                onChange={(event) =>
                                    setKeys(keys.map((each, at) => (at === index ? { ...each, col: Number(event.target.value) } : each)))
                                }
                                className="border-input bg-background h-8 min-w-0 flex-1 rounded-md border px-2 text-sm"
                            >
                                {columns.map((col) => (
                                    <option key={col} value={col}>
                                        {label(col, header ? headerText : null)}
                                    </option>
                                ))}
                            </select>
                            <select
                                aria-label={`Order ${index + 1}`}
                                value={key.ascending ? 'asc' : 'desc'}
                                onChange={(event) =>
                                    setKeys(keys.map((each, at) => (at === index ? { ...each, ascending: event.target.value === 'asc' } : each)))
                                }
                                className="border-input bg-background h-8 rounded-md border px-2 text-sm"
                            >
                                <option value="asc">A → Z</option>
                                <option value="desc">Z → A</option>
                            </select>
                            {index > 0 && (
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-7"
                                    aria-label="Remove sort column"
                                    onClick={() => setKeys(keys.filter((_, at) => at !== index))}
                                >
                                    <X />
                                </Button>
                            )}
                        </div>
                    ))}
                    {keys.length < columns.length && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                                setKeys([
                                    ...keys,
                                    { col: columns.find((col) => !keys.some((key) => key.col === col)) ?? range.left, ascending: true },
                                ])
                            }
                        >
                            <Plus /> Add another sort column
                        </Button>
                    )}
                </div>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={() => onSort(keys, header)}>Sort</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** Data → Data clean-up → Remove duplicates. */
export function RemoveDuplicatesDialog({
    open,
    range,
    headerText,
    onRemove,
    onClose,
}: Base & { onRemove: (columns: number[], header: boolean) => void }) {
    const columns = columnsOf(range);
    const [header, setHeader] = useState(false);
    const [chosen, setChosen] = useState<number[]>(columns);

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Remove duplicates</DialogTitle>
                    <DialogDescription>Rows with the same values in the chosen columns are removed; the first one stays.</DialogDescription>
                </DialogHeader>
                <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={header} onCheckedChange={(on) => setHeader(on === true)} /> Data has header row
                </label>
                <fieldset className="max-h-60 space-y-1.5 overflow-y-auto">
                    <legend className="mb-1 text-sm font-medium">Columns to analyse</legend>
                    {columns.map((col) => (
                        <label key={col} className="flex items-center gap-2 text-sm">
                            <Checkbox
                                checked={chosen.includes(col)}
                                onCheckedChange={(on) =>
                                    setChosen(on ? [...chosen, col].sort((a, b) => a - b) : chosen.filter((each) => each !== col))
                                }
                            />
                            {label(col, header ? headerText : null)}
                        </label>
                    ))}
                </fieldset>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={!chosen.length} onClick={() => onRemove(chosen, header)}>
                        Remove duplicates
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

const SEPARATOR_CHOICES = [
    { value: 'auto', label: 'Detect automatically' },
    { value: ',', label: 'Comma' },
    { value: ';', label: 'Semicolon' },
    { value: '.', label: 'Period' },
    { value: ' ', label: 'Space' },
    { value: 'custom', label: 'Custom' },
];

/** Data → Split text to columns. */
export function SplitTextDialog({ open, onSplit, onClose }: { open: boolean; onSplit: (separator: string) => void; onClose: () => void }) {
    const [choice, setChoice] = useState('auto');
    const [custom, setCustom] = useState('');

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-sm">
                <DialogHeader>
                    <DialogTitle>Split text to columns</DialogTitle>
                    <DialogDescription>
                        Each cell in the first selected column is split into the columns to its right, replacing what's there.
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-2">
                    <Label htmlFor="split-separator">Separator</Label>
                    <select
                        id="split-separator"
                        value={choice}
                        onChange={(event) => setChoice(event.target.value)}
                        className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                    >
                        {SEPARATOR_CHOICES.map((each) => (
                            <option key={each.value} value={each.value}>
                                {each.label}
                            </option>
                        ))}
                    </select>
                    {choice === 'custom' && (
                        <input
                            aria-label="Custom separator"
                            value={custom}
                            maxLength={10}
                            onChange={(event) => setCustom(event.target.value)}
                            className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
                        />
                    )}
                </div>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={choice === 'custom' && !custom} onClick={() => onSplit(choice === 'custom' ? custom : choice)}>
                        Split
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
