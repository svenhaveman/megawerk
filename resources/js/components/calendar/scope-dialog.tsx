import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type Scope } from '@/lib/calendar';
import { useState } from 'react';

/** "Edit recurring event" / "Delete recurring event": this one, this and following, or all. */
export function ScopeDialog({ action, onChoose, onCancel }: { action: 'edit' | 'delete'; onChoose: (scope: Scope) => void; onCancel: () => void }) {
    const [scope, setScope] = useState<Scope>('this');
    const options: { value: Scope; label: string }[] = [
        { value: 'this', label: 'This event' },
        { value: 'following', label: 'This and following events' },
        { value: 'all', label: 'All events' },
    ];

    return (
        <Dialog open onOpenChange={(open) => !open && onCancel()}>
            <DialogContent className="sm:max-w-xs">
                <DialogHeader>
                    <DialogTitle>{action === 'edit' ? 'Edit recurring event' : 'Delete recurring event'}</DialogTitle>
                    <DialogDescription className="sr-only">Choose which events this applies to.</DialogDescription>
                </DialogHeader>
                <fieldset className="space-y-2">
                    {options.map((option) => (
                        <label key={option.value} className="flex items-center gap-3 text-sm">
                            <input type="radio" name="scope" checked={scope === option.value} onChange={() => setScope(option.value)} />
                            {option.label}
                        </label>
                    ))}
                </fieldset>
                <DialogFooter>
                    <Button variant="ghost" onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button onClick={() => onChoose(scope)}>OK</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
