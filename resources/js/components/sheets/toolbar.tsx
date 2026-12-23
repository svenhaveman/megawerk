import { ColorGrid } from '@/components/docs/color-grid';
import { Tool } from '@/components/docs/toolbar';
import { BordersMenu } from '@/components/sheets/borders-menu';
import { NumberFormatItems } from '@/components/sheets/number-formats';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { FONT_SIZES, FONTS } from '@/lib/sheets/layout';
import { type Border, type CellStyle } from '@/lib/sheets/model';
import { type BorderKind, type MergeKind } from '@/lib/sheets/operations';
import { cn } from '@/lib/utils';
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignVerticalJustifyStart,
    ArrowRightToLine,
    Baseline,
    Bold,
    ChevronDown,
    Euro,
    Italic,
    Minus,
    PaintBucket,
    PaintRoller,
    Percent,
    Plus,
    Redo2,
    Scissors,
    Sigma,
    Strikethrough,
    TableCellsMerge,
    Type,
    Underline,
    Undo2,
    WrapText,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

export const FUNCTIONS = ['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'];

interface Props {
    /** Style of the active cell, to show which buttons are on. */
    style: CellStyle;
    disabled: boolean;
    painting: boolean;
    onUndo: () => void;
    onRedo: () => void;
    onPaintFormat: () => void;
    onStyle: (patch: Partial<CellStyle>) => void;
    onDecimals: (delta: 1 | -1) => void;
    onCustomFormat: () => void;
    onBorders: (kind: BorderKind, border: Border) => void;
    onMerge: (kind: MergeKind | 'unmerge') => void;
    onFunction: (name: string) => void;
}

const Divider = () => <Separator orientation="vertical" className="mx-1 h-5 shrink-0" />;

const triggerClass =
    'text-foreground/85 flex h-8 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-sm hover:bg-black/[0.06] disabled:opacity-35 dark:hover:bg-white/10';

/** A toolbar dropdown of icon choices, e.g. vertical alignment. */
function Choice<T extends string>({
    label,
    value,
    disabled,
    options,
    onPick,
}: {
    label: string;
    value: T;
    disabled: boolean;
    options: { value: T; label: string; icon: ReactNode }[];
    onPick: (value: T) => void;
}) {
    const current = options.find((option) => option.value === value) ?? options[0];
    return (
        <DropdownMenu>
            <DropdownMenuTrigger disabled={disabled} aria-label={label} title={label} className={triggerClass}>
                {current.icon}
                <ChevronDown className="size-3.5 opacity-70" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="min-w-0">
                <div className="flex gap-0.5 p-0.5">
                    {options.map((option) => (
                        <DropdownMenuItem
                            key={option.value}
                            aria-label={option.label}
                            title={option.label}
                            onSelect={() => onPick(option.value)}
                            className={cn('justify-center px-2', option.value === value && 'bg-accent')}
                        >
                            {option.icon}
                        </DropdownMenuItem>
                    ))}
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** Font size: type a number or step it. */
function FontSize({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (size: number) => void }) {
    const [text, setText] = useState(String(value));
    useEffect(() => setText(String(value)), [value]);
    const commit = (size: number) => {
        const next = Math.min(400, Math.max(1, Math.round(size)));
        if (Number.isFinite(next)) onChange(next);
        else setText(String(value));
    };
    const step = (direction: 1 | -1) => {
        const next = direction > 0 ? FONT_SIZES.find((size) => size > value) : [...FONT_SIZES].reverse().find((size) => size < value);
        commit(next ?? value + direction);
    };

    return (
        <div className="flex shrink-0 items-center">
            <Tool label="Decrease font size" disabled={disabled} onClick={() => step(-1)}>
                <Minus className="size-4" />
            </Tool>
            <input
                aria-label="Font size"
                disabled={disabled}
                value={text}
                onChange={(event) => setText(event.target.value.replace(/[^\d]/g, ''))}
                onBlur={() => commit(Number(text))}
                onKeyDown={(event) => event.key === 'Enter' && commit(Number(text))}
                className="border-foreground/20 h-7 w-9 rounded border bg-transparent text-center text-sm disabled:opacity-35"
            />
            <Tool label="Increase font size" disabled={disabled} onClick={() => step(1)}>
                <Plus className="size-4" />
            </Tool>
        </div>
    );
}

export function SheetToolbar({
    style,
    disabled,
    painting,
    onUndo,
    onRedo,
    onPaintFormat,
    onStyle,
    onDecimals,
    onCustomFormat,
    onBorders,
    onMerge,
    onFunction,
}: Props) {
    return (
        <div
            className="dark:bg-muted flex h-10 items-center gap-0.5 overflow-x-auto rounded-full bg-[hsl(216,52%,95%)] px-3"
            role="toolbar"
            aria-label="Formatting"
        >
            <Tool label="Undo" shortcut="⌘Z" onClick={onUndo}>
                <Undo2 className="size-[18px]" />
            </Tool>
            <Tool label="Redo" shortcut="⌘Y" onClick={onRedo}>
                <Redo2 className="size-[18px]" />
            </Tool>
            <Tool label="Paint format" disabled={disabled} active={painting} onClick={onPaintFormat}>
                <PaintRoller className="size-[18px]" />
            </Tool>
            <Divider />

            <Tool
                label="Format as currency"
                disabled={disabled}
                active={style.fmt === 'currency'}
                onClick={() => onStyle({ fmt: style.fmt === 'currency' ? 'auto' : 'currency' })}
            >
                <Euro className="size-[18px]" />
            </Tool>
            <Tool
                label="Format as percent"
                disabled={disabled}
                active={style.fmt === 'percent'}
                onClick={() => onStyle({ fmt: style.fmt === 'percent' ? 'auto' : 'percent' })}
            >
                <Percent className="size-[18px]" />
            </Tool>
            <Tool label="Decrease decimal places" disabled={disabled} onClick={() => onDecimals(-1)}>
                <span className="text-xs font-semibold">.0</span>
            </Tool>
            <Tool label="Increase decimal places" disabled={disabled} onClick={() => onDecimals(1)}>
                <span className="text-xs font-semibold">.00</span>
            </Tool>
            <DropdownMenu>
                <DropdownMenuTrigger disabled={disabled} aria-label="More formats" className={triggerClass}>
                    123
                    <ChevronDown className="size-3.5 opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-64">
                    <NumberFormatItems style={style} onStyle={onStyle} onCustom={onCustomFormat} />
                </DropdownMenuContent>
            </DropdownMenu>
            <Divider />

            <DropdownMenu>
                <DropdownMenuTrigger disabled={disabled} aria-label="Font" className={cn(triggerClass, 'w-28 justify-between')}>
                    <span className="truncate">{style.font ?? 'Arial'}</span>
                    <ChevronDown className="size-3.5 shrink-0 opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-52">
                    {FONTS.map((font) => (
                        <DropdownMenuItem
                            key={font}
                            onSelect={() => onStyle({ font: font === 'Arial' ? undefined : font })}
                            style={{ fontFamily: font }}
                        >
                            <span className="w-4">{(style.font ?? 'Arial') === font ? '✓' : ''}</span>
                            {font}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <Divider />
            <FontSize value={style.size ?? 10} disabled={disabled} onChange={(size) => onStyle({ size: size === 10 ? undefined : size })} />
            <Divider />

            <Tool label="Bold" shortcut="⌘B" disabled={disabled} active={!!style.b} onClick={() => onStyle({ b: !style.b })}>
                <Bold className="size-[18px]" strokeWidth={2.5} />
            </Tool>
            <Tool label="Italic" shortcut="⌘I" disabled={disabled} active={!!style.i} onClick={() => onStyle({ i: !style.i })}>
                <Italic className="size-[18px]" />
            </Tool>
            <Tool label="Strikethrough" shortcut="⌘⇧X" disabled={disabled} active={!!style.s} onClick={() => onStyle({ s: !style.s })}>
                <Strikethrough className="size-[18px]" />
            </Tool>
            <Tool label="Underline" shortcut="⌘U" disabled={disabled} active={!!style.u} onClick={() => onStyle({ u: !style.u })}>
                <Underline className="size-[18px]" />
            </Tool>
            <ColorGrid
                label="Text color"
                value={style.color ?? null}
                icon={<Baseline className="size-[18px]" />}
                onPick={(color) => onStyle({ color: color ?? undefined })}
            />
            <Divider />
            <ColorGrid
                label="Fill color"
                value={style.bg ?? null}
                icon={<PaintBucket className="size-[18px]" />}
                onPick={(bg) => onStyle({ bg: bg ?? undefined })}
            />
            <BordersMenu disabled={disabled} onApply={onBorders} />
            <DropdownMenu>
                <DropdownMenuTrigger disabled={disabled} aria-label="Merge cells" title="Merge cells" className={triggerClass}>
                    <TableCellsMerge className="size-[18px]" />
                    <ChevronDown className="size-3.5 opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                    <DropdownMenuItem onSelect={() => onMerge('all')}>Merge all</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onMerge('vertical')}>Merge vertically</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onMerge('horizontal')}>Merge horizontally</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onMerge('unmerge')}>Unmerge</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <Divider />

            <Choice
                label="Horizontal align"
                value={style.align ?? 'left'}
                disabled={disabled}
                onPick={(align) => onStyle({ align })}
                options={[
                    { value: 'left', label: 'Left', icon: <AlignLeft className="size-[18px]" /> },
                    { value: 'center', label: 'Center', icon: <AlignCenter className="size-[18px]" /> },
                    { value: 'right', label: 'Right', icon: <AlignRight className="size-[18px]" /> },
                ]}
            />
            <Choice
                label="Vertical align"
                value={style.valign ?? 'bottom'}
                disabled={disabled}
                onPick={(valign) => onStyle({ valign: valign === 'bottom' ? undefined : valign })}
                options={[
                    { value: 'top', label: 'Top', icon: <AlignVerticalJustifyStart className="size-[18px]" /> },
                    { value: 'middle', label: 'Middle', icon: <AlignVerticalJustifyCenter className="size-[18px]" /> },
                    { value: 'bottom', label: 'Bottom', icon: <AlignVerticalJustifyEnd className="size-[18px]" /> },
                ]}
            />
            <Choice
                label="Text wrapping"
                value={style.wrap ?? 'overflow'}
                disabled={disabled}
                onPick={(wrap) => onStyle({ wrap: wrap === 'overflow' ? undefined : wrap })}
                options={[
                    { value: 'overflow', label: 'Overflow', icon: <ArrowRightToLine className="size-[18px]" /> },
                    { value: 'wrap', label: 'Wrap', icon: <WrapText className="size-[18px]" /> },
                    { value: 'clip', label: 'Clip', icon: <Scissors className="size-[18px]" /> },
                ]}
            />
            <Choice
                label="Text rotation"
                value={String(style.rot ?? 0)}
                disabled={disabled}
                onPick={(rot) => onStyle({ rot: rot === '0' ? undefined : rot === 'stack' ? 'stack' : Number(rot) })}
                options={[
                    { value: '0', label: 'None', icon: <Type className="size-[18px]" /> },
                    { value: '45', label: 'Tilt up', icon: <Type className="size-[18px] -rotate-45" /> },
                    { value: '-45', label: 'Tilt down', icon: <Type className="size-[18px] rotate-45" /> },
                    {
                        value: 'stack',
                        label: 'Stack vertically',
                        icon: (
                            <span className="text-[9px] leading-[9px] font-semibold">
                                A<br />b
                            </span>
                        ),
                    },
                    { value: '90', label: 'Rotate up', icon: <Type className="size-[18px] -rotate-90" /> },
                    { value: '-90', label: 'Rotate down', icon: <Type className="size-[18px] rotate-90" /> },
                ]}
            />
            <Divider />

            <DropdownMenu>
                <DropdownMenuTrigger disabled={disabled} aria-label="Functions" className={triggerClass}>
                    <Sigma className="size-[18px]" />
                    <ChevronDown className="size-3.5 opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                    {FUNCTIONS.map((name) => (
                        <DropdownMenuItem key={name} onSelect={() => onFunction(name)}>
                            {name}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
