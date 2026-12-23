import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { palette } from '@/lib/docs/constants';
import { cn } from '@/lib/utils';
import { Ban } from 'lucide-react';
import { type ReactNode } from 'react';

interface Props {
    label: string;
    value: string | null;
    icon: ReactNode;
    onPick: (color: string | null) => void;
}

export function ColorGrid({ label, value, icon, onPick }: Props) {
    return (
        <DropdownMenu>
            <Tooltip>
                <TooltipTrigger asChild>
                    <DropdownMenuTrigger
                        aria-label={label}
                        onMouseDown={(event) => event.preventDefault()}
                        className="text-foreground/80 flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-md hover:bg-black/[0.06] dark:hover:bg-white/10"
                    >
                        {icon}
                        <span className="-mt-0.5 h-[3px] w-4 rounded-sm" style={{ background: value ?? 'currentColor' }} />
                    </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent className="border-none bg-neutral-800 px-2 py-1 text-xs text-white">{label}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent className="p-2" onCloseAutoFocus={(event) => event.preventDefault()}>
                <DropdownMenuItem onSelect={() => onPick(null)} className="mb-1 text-sm">
                    <Ban /> None
                </DropdownMenuItem>
                <div className="grid grid-cols-10 gap-[3px]">
                    {palette.flat().map((color) => (
                        <DropdownMenuItem
                            key={color}
                            aria-label={color}
                            onSelect={() => onPick(color)}
                            className={cn(
                                'size-[18px] rounded-full border border-black/10 p-0 hover:scale-125 focus:scale-125',
                                value?.toLowerCase() === color && 'ring-primary ring-2 ring-offset-1',
                            )}
                            style={{ background: color }}
                        />
                    ))}
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
