import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { DEFAULT_PRINT, type PrintOptions } from '@/lib/sheets/print';
import { useState } from 'react';

export type PrintScope = 'sheet' | 'workbook' | 'selection';

/** File → Print (⌘P): what to print and how; the browser's own dialog then prints or saves a PDF. */
export function PrintDialog({
    open,
    onPrint,
    onClose,
}: {
    open: boolean;
    onPrint: (scope: PrintScope, options: PrintOptions) => void;
    onClose: () => void;
}) {
    const [scope, setScope] = useState<PrintScope>('sheet');
    const [options, setOptions] = useState<PrintOptions>(DEFAULT_PRINT);
    const select = (id: string, label: string, value: string, choices: [string, string][], onChange: (value: string) => void) => (
        <div className="space-y-1">
            <Label htmlFor={id} className="text-xs">
                {label}
            </Label>
            <select
                id={id}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
            >
                {choices.map(([choice, text]) => (
                    <option key={choice} value={choice}>
                        {text}
                    </option>
                ))}
            </select>
        </div>
    );

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Print settings</DialogTitle>
                    <DialogDescription>To make a PDF, choose “Save as PDF” in the print dialog that follows.</DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-3">
                    {select(
                        'print-scope',
                        'Print',
                        scope,
                        [
                            ['sheet', 'Current sheet'],
                            ['workbook', 'Workbook'],
                            ['selection', 'Selected cells'],
                        ],
                        (value) => setScope(value as PrintScope),
                    )}
                    {select(
                        'print-paper',
                        'Paper size',
                        options.paper,
                        [
                            ['A4', 'A4'],
                            ['letter', 'Letter'],
                        ],
                        (paper) => setOptions({ ...options, paper: paper as PrintOptions['paper'] }),
                    )}
                    {select(
                        'print-orientation',
                        'Page orientation',
                        options.orientation,
                        [
                            ['portrait', 'Portrait'],
                            ['landscape', 'Landscape'],
                        ],
                        (orientation) => setOptions({ ...options, orientation: orientation as PrintOptions['orientation'] }),
                    )}
                    {select(
                        'print-scale',
                        'Scale',
                        options.fit ? 'fit' : 'normal',
                        [
                            ['fit', 'Fit to width'],
                            ['normal', 'Normal (100%)'],
                        ],
                        (scale) => setOptions({ ...options, fit: scale === 'fit' }),
                    )}
                </div>
                <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={options.gridlines} onCheckedChange={(on) => setOptions({ ...options, gridlines: on === true })} /> Show
                        gridlines
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={options.headings} onCheckedChange={(on) => setOptions({ ...options, headings: on === true })} /> Show row
                        and column headings
                    </label>
                </div>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={() => onPrint(scope, options)}>Next</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
