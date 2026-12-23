import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { snoozeChoices, whenLabel } from '@/lib/mail';
import { CalendarClock, Clock } from 'lucide-react';
import { type FormEvent, useState } from 'react';

const pad = (value: number) => String(value).padStart(2, '0');
const localDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** "Select date and time": a date and a time in the viewer's own zone, which must be in the future. */
export function PickTimeDialog({
    open,
    title,
    action,
    onPick,
    onClose,
}: {
    open: boolean;
    title: string;
    action: string;
    onPick: (at: Date) => void;
    onClose: () => void;
}) {
    const tomorrow = new Date(Date.now() + 86_400_000);
    const [date, setDate] = useState(localDate(tomorrow));
    const [time, setTime] = useState('08:00');
    const picked = new Date(`${date}T${time}`);
    const valid = !Number.isNaN(picked.getTime()) && picked.getTime() > Date.now();

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (valid) onPick(picked);
    };

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-sm">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{title}</DialogTitle>
                        <DialogDescription>{valid ? whenLabel(picked) : 'Pick a time in the future.'}</DialogDescription>
                    </DialogHeader>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                            <Label htmlFor="pick-date">Date</Label>
                            <Input
                                id="pick-date"
                                type="date"
                                min={localDate(new Date())}
                                value={date}
                                onChange={(event) => setDate(event.target.value)}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="pick-time">Time</Label>
                            <Input id="pick-time" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button disabled={!valid}>{action}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

/** Snooze until later today, tomorrow, the weekend, next week, or a time of your own. */
export function SnoozeMenu({
    onSnooze,
    open,
    onOpenChange,
    className = 'size-9 rounded-full',
}: {
    onSnooze: (until: Date) => void;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    className?: string;
}) {
    const [picking, setPicking] = useState(false);

    return (
        <>
            <DropdownMenu open={open} onOpenChange={onOpenChange}>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className={className} aria-label="Snooze" title="Snooze (b)">
                        <Clock className="size-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-80">
                    <DropdownMenuLabel>Snooze until…</DropdownMenuLabel>
                    {snoozeChoices().map((choice) => (
                        <DropdownMenuItem key={choice.label} onSelect={() => onSnooze(choice.at)}>
                            <span className="flex-1 whitespace-nowrap">{choice.label}</span>
                            <span className="text-muted-foreground text-xs">{whenLabel(choice.at)}</span>
                        </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setPicking(true)}>
                        <CalendarClock /> Select date and time
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {picking && (
                <PickTimeDialog
                    open
                    title="Snooze until"
                    action="Snooze"
                    onPick={(at) => (setPicking(false), onSnooze(at))}
                    onClose={() => setPicking(false)}
                />
            )}
        </>
    );
}
