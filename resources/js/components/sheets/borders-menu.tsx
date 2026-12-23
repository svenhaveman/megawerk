import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { palette } from '@/lib/docs/constants';
import { type Border, type BorderStyle } from '@/lib/sheets/model';
import { type BorderKind } from '@/lib/sheets/operations';
import { cn } from '@/lib/utils';
import { ChevronDown, Grid2x2, Grid2x2X, Grid3x3, PanelBottom, PanelLeft, PanelRight, PanelTop, Square, SquareDashed } from 'lucide-react';
import { type ComponentType, useState } from 'react';

const KINDS: { kind: BorderKind; label: string; icon: ComponentType<{ className?: string }> }[] = [
    { kind: 'all', label: 'All borders', icon: Grid3x3 },
    { kind: 'inner', label: 'Inner borders', icon: Grid2x2 },
    { kind: 'horizontal', label: 'Horizontal borders', icon: SquareDashed },
    { kind: 'vertical', label: 'Vertical borders', icon: SquareDashed },
    { kind: 'outer', label: 'Outer borders', icon: Square },
    { kind: 'left', label: 'Left border', icon: PanelLeft },
    { kind: 'top', label: 'Top border', icon: PanelTop },
    { kind: 'right', label: 'Right border', icon: PanelRight },
    { kind: 'bottom', label: 'Bottom border', icon: PanelBottom },
    { kind: 'clear', label: 'Clear borders', icon: Grid2x2X },
];

const STYLES: { style: BorderStyle; label: string; css: string }[] = [
    { style: 'thin', label: 'Thin', css: '1px solid' },
    { style: 'medium', label: 'Medium', css: '2px solid' },
    { style: 'thick', label: 'Thick', css: '3px solid' },
    { style: 'dashed', label: 'Dashed', css: '1px dashed' },
    { style: 'dotted', label: 'Dotted', css: '2px dotted' },
    { style: 'double', label: 'Double', css: '3px double' },
];

/** The toolbar's border menu: where (all, inner, outer, one side…), plus colour and line style. */
export function BordersMenu({ disabled, onApply }: { disabled: boolean; onApply: (kind: BorderKind, border: Border) => void }) {
    const [border, setBorder] = useState<Border>({ s: 'thin', c: '#000000' });

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                disabled={disabled}
                aria-label="Borders"
                title="Borders"
                className="text-foreground/85 flex h-8 shrink-0 items-center gap-0.5 rounded-md px-1.5 hover:bg-black/[0.06] disabled:opacity-35 dark:hover:bg-white/10"
            >
                <Grid3x3 className="size-[18px]" />
                <ChevronDown className="size-3.5 opacity-70" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-72 p-2">
                <div className="grid grid-cols-5 gap-1">
                    {KINDS.map(({ kind, label, icon: Icon }) => (
                        <DropdownMenuItem
                            key={kind}
                            aria-label={label}
                            title={label}
                            onSelect={() => onApply(kind, border)}
                            className={cn('justify-center p-1.5', kind === 'vertical' && '[&_svg]:rotate-90')}
                        >
                            <Icon className="size-[18px]" />
                        </DropdownMenuItem>
                    ))}
                </div>
                <p className="text-muted-foreground mt-3 mb-1 px-1 text-xs font-medium">Border colour</p>
                <div className="grid grid-cols-10 gap-[3px] px-1">
                    {palette.flat().map((color) => (
                        <button
                            key={color}
                            type="button"
                            aria-label={`Border colour ${color}`}
                            onClick={() => setBorder({ ...border, c: color })}
                            className={cn(
                                'size-[18px] rounded-full border border-black/10',
                                border.c.toLowerCase() === color && 'ring-primary ring-2 ring-offset-1',
                            )}
                            style={{ background: color }}
                        />
                    ))}
                </div>
                <p className="text-muted-foreground mt-3 mb-1 px-1 text-xs font-medium">Border style</p>
                <div className="grid grid-cols-3 gap-1 px-1">
                    {STYLES.map(({ style, label, css }) => (
                        <button
                            key={style}
                            type="button"
                            aria-label={`${label} line`}
                            aria-pressed={border.s === style}
                            onClick={() => setBorder({ ...border, s: style })}
                            className={cn('hover:bg-muted flex h-7 items-center rounded px-2', border.s === style && 'bg-accent')}
                        >
                            <span className="w-full" style={{ borderTop: `${css} ${border.c}` }} />
                        </button>
                    ))}
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
