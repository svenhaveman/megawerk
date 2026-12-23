import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { ChevronDown, Eye, Pencil, PenLine } from 'lucide-react';

export type EditMode = 'editing' | 'suggesting' | 'viewing';

const modes = [
    { value: 'editing', label: 'Editing', description: 'Edit the document directly', icon: Pencil },
    { value: 'suggesting', label: 'Suggesting', description: 'Edits become suggestions', icon: PenLine },
    { value: 'viewing', label: 'Viewing', description: 'Read or print the final document', icon: Eye },
] as const;

/** The Editing / Suggesting / Viewing switch. */
export function ModeSwitch({ mode, onChange }: { mode: EditMode; onChange: (mode: EditMode) => void }) {
    const current = modes.find((option) => option.value === mode)!;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                aria-label={`Mode: ${current.label}`}
                className={cn(
                    'flex h-9 items-center gap-1.5 rounded-full px-3 text-sm hover:bg-black/[0.06] dark:hover:bg-white/10',
                    mode === 'suggesting' && 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-100',
                )}
            >
                <current.icon className="size-4" />
                <span className="hidden md:inline">{current.label}</span>
                <ChevronDown className="size-3.5 opacity-70" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
                {modes.map((option) => (
                    <DropdownMenuItem key={option.value} onSelect={() => onChange(option.value)} className="items-start gap-3 py-2">
                        <option.icon className="mt-0.5" />
                        <span>
                            <span className="block font-medium">{option.label}</span>
                            <span className="text-muted-foreground block text-xs">
                                {option.description}
                                {option.value === 'suggesting' && ' (⌘⌥⇧X)'}
                            </span>
                        </span>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
