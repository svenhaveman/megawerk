import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type DriveItem, type FolderOption } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { router } from '@inertiajs/react';
import { Folder, HardDrive } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

interface Props {
    /** What's being moved: one item or several; null when closed. */
    items: DriveItem[] | null;
    folders?: FolderOption[];
    onClose: () => void;
}

const ROOT = '';

export function MoveDialog({ items, folders, onClose }: Props) {
    const [target, setTarget] = useState<string>(ROOT);
    const item = items?.[0] ?? null;

    useEffect(() => {
        if (items?.length) {
            setTarget(items[0].parent_id ?? ROOT);
            router.reload({ only: ['folders'] });
        }
    }, [items]);

    // Full paths for each folder, leaving out the item itself and anything inside it.
    const options = useMemo(() => {
        if (!folders || !item) return [];
        const byId = new Map(folders.map((folder) => [folder.id, folder]));
        const path = (folder: FolderOption): FolderOption[] => {
            const parent = folder.parent_id ? byId.get(folder.parent_id) : undefined;
            return parent ? [...path(parent), folder] : [folder];
        };
        return folders
            .map((folder) => ({ id: folder.id, chain: path(folder) }))
            .filter(({ chain }) => !chain.some((folder) => items!.some((moving) => moving.id === folder.id)))
            .map(({ id, chain }) => ({ id, label: chain.map((folder) => folder.name).join(' / ') }))
            .sort((a, b) => a.label.localeCompare(b.label));
    }, [folders, item, items]);

    const move = () => {
        if (!items?.length) return;
        if (items.length === 1)
            router.patch(route('drive.items.update', items[0].id), { parent_id: target || null }, { preserveScroll: true, onSuccess: onClose });
        else
            router.post(
                route('drive.items.batch'),
                { action: 'move', ids: items.map((each) => each.id), parent_id: target || null },
                { preserveScroll: true, onSuccess: onClose },
            );
    };

    const option = (id: string, label: string, Icon: typeof Folder) => (
        <button
            key={id}
            type="button"
            onClick={() => setTarget(id)}
            className={cn(
                'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm',
                target === id ? 'bg-primary/10 text-primary' : 'hover:bg-muted',
            )}
        >
            <Icon className="size-4 shrink-0" />
            <span className="truncate">{label}</span>
        </button>
    );

    return (
        <Dialog open={!!items?.length} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="truncate">
                        {items && items.length > 1 ? `Move ${items.length} items` : `Move “${item?.name}”`}
                    </DialogTitle>
                    <DialogDescription>Choose a folder.</DialogDescription>
                </DialogHeader>
                <div className="max-h-80 overflow-y-auto">
                    {option(ROOT, 'My Drive', HardDrive)}
                    {folders === undefined ? (
                        <p className="text-muted-foreground px-3 py-2 text-sm">Loading folders…</p>
                    ) : (
                        options.map(({ id, label }) => option(id, label, Folder))
                    )}
                </div>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={move} disabled={!!items && items.every((each) => target === (each.parent_id ?? ROOT))}>
                        Move
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
