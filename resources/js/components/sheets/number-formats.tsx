import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { formatValue } from '@/lib/sheets/engine';
import { CURRENCIES, CUSTOM_EXAMPLES, formatPattern } from '@/lib/sheets/format';
import { type CellStyle, type NumberFormat } from '@/lib/sheets/model';
import { type FormEvent, useState } from 'react';

/** 7 March 2025, 14:05, for the examples beside each format. */
const SAMPLE_DATE = 45723 + (14 * 60 + 5) / 1440;

const PRESETS: { value: NumberFormat; label: string; example: () => string }[] = [
    { value: 'auto', label: 'Automatic', example: () => '' },
    { value: 'text', label: 'Plain text', example: () => '' },
    { value: 'number', label: 'Number', example: () => formatValue(1000.12, 'number').text },
    { value: 'percent', label: 'Percent', example: () => formatValue(0.1012, 'percent').text },
    { value: 'scientific', label: 'Scientific', example: () => formatValue(1010, 'scientific').text },
];

const DATES: { value: NumberFormat; label: string; sample: number }[] = [
    { value: 'date', label: 'Date', sample: SAMPLE_DATE },
    { value: 'time', label: 'Time', sample: SAMPLE_DATE },
    { value: 'datetime', label: 'Date time', sample: SAMPLE_DATE },
    { value: 'duration', label: 'Duration', sample: 1.0542 },
];

/** The list of number formats, used in the toolbar's 123 menu and in Format → Number. */
export function NumberFormatItems({
    style,
    onStyle,
    onCustom,
}: {
    style: CellStyle;
    onStyle: (patch: Partial<CellStyle>) => void;
    onCustom: () => void;
}) {
    const current = style.fmt ?? 'auto';
    const check = (on: boolean) => <span className="w-4 shrink-0">{on ? '✓' : ''}</span>;

    return (
        <>
            {PRESETS.map((format) => (
                <DropdownMenuItem key={format.value} onSelect={() => onStyle({ fmt: format.value, pat: undefined })}>
                    {check(current === format.value)}
                    {format.label}
                    <DropdownMenuShortcut>{format.example()}</DropdownMenuShortcut>
                </DropdownMenuItem>
            ))}
            <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                    {check(current === 'currency')}
                    Currency
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-56">
                    {CURRENCIES.map((currency) => (
                        <DropdownMenuItem key={currency.code} onSelect={() => onStyle({ fmt: 'currency', cur: currency.code, pat: undefined })}>
                            {check(current === 'currency' && (style.cur ?? 'EUR') === currency.code)}
                            {currency.label}
                            <DropdownMenuShortcut>{formatValue(1000.12, 'currency', { cur: currency.code }).text}</DropdownMenuShortcut>
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            {DATES.map((format) => (
                <DropdownMenuItem key={format.value} onSelect={() => onStyle({ fmt: format.value, pat: undefined })}>
                    {check(current === format.value)}
                    {format.label}
                    <DropdownMenuShortcut>{formatValue(format.sample, format.value).text}</DropdownMenuShortcut>
                </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onCustom}>
                {check(current === 'custom')}
                Custom number format…
            </DropdownMenuItem>
        </>
    );
}

/** Format → Number → Custom number format: type a pattern, see it on the active cell. */
export function CustomFormatDialog({
    open,
    initial,
    sample,
    onApply,
    onClose,
}: {
    open: boolean;
    initial: string;
    sample: number | string | null;
    onApply: (pattern: string) => void;
    onClose: () => void;
}) {
    const [pattern, setPattern] = useState(initial);
    const preview = (value: number | string) => {
        try {
            return formatPattern(value, pattern || 'General');
        } catch {
            return { text: '—' };
        }
    };
    const shown = preview(sample ?? 1234.5);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (pattern.trim()) onApply(pattern.trim());
    };

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={submit} className="grid gap-4">
                    <DialogHeader>
                        <DialogTitle>Custom number format</DialogTitle>
                        <DialogDescription>
                            Use 0 and # for digits, a comma for thousands, % for percentages, d m y h s for dates and times, and up to four sections
                            for positive;negative;zero;text.
                        </DialogDescription>
                    </DialogHeader>
                    <Input autoFocus value={pattern} onChange={(event) => setPattern(event.target.value)} aria-label="Pattern" maxLength={200} />
                    <p className="bg-muted rounded-md px-3 py-2 text-sm tabular-nums" aria-live="polite">
                        <span className="text-muted-foreground mr-2 text-xs">Preview</span>
                        <span style={{ color: shown.color }}>{shown.text}</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                        {CUSTOM_EXAMPLES.map((example) => (
                            <button
                                key={example}
                                type="button"
                                onClick={() => setPattern(example)}
                                className="hover:bg-muted rounded-full border px-2.5 py-0.5 font-mono text-xs"
                            >
                                {example}
                            </button>
                        ))}
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button disabled={!pattern.trim()}>Apply</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
