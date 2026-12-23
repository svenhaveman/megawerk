import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { type Align, DEFAULT_SETUP, PAPER, type PageSetup, type PaperSize } from '@/lib/docs/page-setup';
import { type FormEvent, useEffect, useState } from 'react';

const SIDES = ['top', 'bottom', 'left', 'right'] as const;

/** File → Page setup: orientation, paper size, page colour and margins. */
export function PageSetupDialog({
    open,
    setup,
    onSave,
    onClose,
}: {
    open: boolean;
    setup: PageSetup;
    onSave: (setup: PageSetup) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState(setup);
    useEffect(() => {
        if (open) setDraft(setup);
    }, [open, setup]);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        onSave(draft);
        onClose();
    };

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={submit} className="space-y-5">
                    <DialogHeader>
                        <DialogTitle>Page setup</DialogTitle>
                    </DialogHeader>
                    <fieldset>
                        <legend className="mb-2 text-sm font-medium">Orientation</legend>
                        <div className="flex gap-5 text-sm">
                            {(['portrait', 'landscape'] as const).map((orientation) => (
                                <label key={orientation} className="flex items-center gap-2 capitalize">
                                    <input
                                        type="radio"
                                        name="orientation"
                                        checked={draft.orientation === orientation}
                                        onChange={() => setDraft({ ...draft, orientation })}
                                    />
                                    {orientation}
                                </label>
                            ))}
                        </div>
                    </fieldset>
                    <div className="grid grid-cols-[1fr_auto] gap-4">
                        <label className="text-sm">
                            <span className="mb-1 block font-medium">Paper size</span>
                            <select
                                className="border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                                value={draft.size}
                                onChange={(event) => setDraft({ ...draft, size: event.target.value as PaperSize })}
                            >
                                {Object.entries(PAPER).map(([key, paper]) => (
                                    <option key={key} value={key}>
                                        {paper.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="text-sm">
                            <span className="mb-1 block font-medium">Page color</span>
                            <input
                                type="color"
                                aria-label="Page color"
                                value={draft.color}
                                onChange={(event) => setDraft({ ...draft, color: event.target.value })}
                                className="h-9 w-16 cursor-pointer rounded-md border p-1"
                            />
                        </label>
                    </div>
                    <fieldset>
                        <legend className="mb-2 text-sm font-medium">Margins (centimetres)</legend>
                        <div className="grid grid-cols-2 gap-3">
                            {SIDES.map((side) => (
                                <label key={side} className="flex items-center justify-between gap-3 text-sm capitalize">
                                    {side}
                                    <Input
                                        type="number"
                                        min={0}
                                        max={10}
                                        step={0.01}
                                        className="w-24"
                                        value={draft.margins[side]}
                                        onChange={(event) =>
                                            setDraft({
                                                ...draft,
                                                margins: { ...draft.margins, [side]: Math.min(10, Math.max(0, Number(event.target.value) || 0)) },
                                            })
                                        }
                                    />
                                </label>
                            ))}
                        </div>
                    </fieldset>
                    <DialogFooter className="sm:justify-between">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() =>
                                // Paper and margins go back; headers, footers and numbers stay.
                                setDraft({
                                    ...DEFAULT_SETUP,
                                    header: draft.header,
                                    headerAlign: draft.headerAlign,
                                    footer: draft.footer,
                                    footerAlign: draft.footerAlign,
                                    pageNumbers: draft.pageNumbers,
                                    numbersAlign: draft.numbersAlign,
                                    numberFirstPage: draft.numberFirstPage,
                                })
                            }
                        >
                            Reset to default
                        </Button>
                        <div className="flex gap-2">
                            <Button type="button" variant="ghost" onClick={onClose}>
                                Cancel
                            </Button>
                            <Button>OK</Button>
                        </div>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

const ALIGN_LABELS: Record<Align, string> = { left: 'Left', center: 'Centre', right: 'Right' };

/** Insert → Headers & footers / Page numbers: a line at the top and bottom of every page, and where the numbers go. */
export function HeadersFootersDialog({
    open,
    setup,
    onSave,
    onClose,
}: {
    open: boolean;
    setup: PageSetup;
    onSave: (setup: PageSetup) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState(setup);
    useEffect(() => {
        if (open) setDraft(setup);
    }, [open, setup]);

    const alignSelect = (key: 'headerAlign' | 'footerAlign' | 'numbersAlign', label: string) => (
        <select
            aria-label={label}
            className="border-input h-9 rounded-md border bg-transparent px-2 text-sm"
            value={draft[key]}
            onChange={(event) => setDraft({ ...draft, [key]: event.target.value as Align })}
        >
            {Object.entries(ALIGN_LABELS).map(([value, name]) => (
                <option key={value} value={value}>
                    {name}
                </option>
            ))}
        </select>
    );

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <form
                    className="space-y-5"
                    onSubmit={(event) => {
                        event.preventDefault();
                        onSave(draft);
                        onClose();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>Headers, footers and page numbers</DialogTitle>
                    </DialogHeader>
                    {(['header', 'footer'] as const).map((edge) => (
                        <label key={edge} className="block text-sm">
                            <span className="mb-1 block font-medium capitalize">{edge}</span>
                            <span className="flex gap-2">
                                <Input
                                    value={draft[edge]}
                                    maxLength={500}
                                    placeholder={edge === 'header' ? 'Text at the top of every page' : 'Text at the bottom of every page'}
                                    onChange={(event) => setDraft({ ...draft, [edge]: event.target.value })}
                                />
                                {alignSelect(edge === 'header' ? 'headerAlign' : 'footerAlign', `${edge} alignment`)}
                            </span>
                        </label>
                    ))}
                    <fieldset className="space-y-2 text-sm">
                        <legend className="mb-1 font-medium">Page numbers</legend>
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                aria-label="Page numbers"
                                className="border-input h-9 rounded-md border bg-transparent px-2 text-sm"
                                value={draft.pageNumbers}
                                onChange={(event) => setDraft({ ...draft, pageNumbers: event.target.value as PageSetup['pageNumbers'] })}
                            >
                                <option value="none">None</option>
                                <option value="header">In the header</option>
                                <option value="footer">In the footer</option>
                            </select>
                            {draft.pageNumbers !== 'none' && alignSelect('numbersAlign', 'Page number alignment')}
                        </div>
                        {draft.pageNumbers !== 'none' && (
                            <label className="flex items-center gap-2">
                                <input
                                    type="checkbox"
                                    checked={draft.numberFirstPage}
                                    onChange={(event) => setDraft({ ...draft, numberFirstPage: event.target.checked })}
                                />
                                Show on the first page
                            </label>
                        )}
                    </fieldset>
                    <p className="text-muted-foreground text-xs">They show on every page when you print, save as PDF or download as Word.</p>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button>Apply</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
