import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { type DayLocation } from '@/lib/calendar';
import { cn } from '@/lib/utils';
import { Building2, House, MapPin, Plus } from 'lucide-react';

export const LOCATION_ICONS = { home: House, office: Building2, other: MapPin } as const;

export const locationName = (location: { type: string; label?: string | null }) =>
    location.type === 'home'
        ? 'Home'
        : location.type === 'office'
          ? 'Office'
          : location.type === 'other'
            ? location.label || 'Elsewhere'
            : 'Not working';

/** Under each date in the day and week views: where you work that day, and a menu to change it for that day. */
export function WorkingLocationChip({
    day,
    location,
    onChange,
}: {
    day: Date;
    location: DayLocation | undefined;
    onChange: (type: 'home' | 'office' | 'other' | 'none' | 'usual', label?: string) => void;
}) {
    const shown = location && location.type !== 'none' ? location : null;
    const Icon = shown ? LOCATION_ICONS[shown.type as keyof typeof LOCATION_ICONS] : Plus;
    const name = day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    aria-label={shown ? `Working location on ${name}: ${locationName(shown)}` : `Set working location for ${name}`}
                    className={cn(
                        'mt-1 flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px]',
                        shown ? 'bg-muted text-foreground' : 'text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100',
                    )}
                >
                    <Icon className="size-3 shrink-0" />
                    <span className="truncate">{shown ? locationName(shown) : 'Location'}</span>
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-56">
                <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">{name}</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => onChange('home')}>
                    <House /> Home
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onChange('office')}>
                    <Building2 /> Office
                </DropdownMenuItem>
                <DropdownMenuItem
                    onSelect={() => {
                        const label = prompt('Where will you work?', location?.type === 'other' ? (location.label ?? '') : '');
                        if (label?.trim()) onChange('other', label.trim().slice(0, 100));
                    }}
                >
                    <MapPin /> Somewhere else…
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {location?.changed && <DropdownMenuItem onSelect={() => onChange('usual')}>Back to your usual place</DropdownMenuItem>}
                {shown && <DropdownMenuItem onSelect={() => onChange('none')}>Not working this day</DropdownMenuItem>}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
