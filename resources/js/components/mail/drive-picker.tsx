import { ItemIcon } from '@/components/drive/item-icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatBytes, requestJson } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { ChevronLeft } from 'lucide-react';
import { useEffect, useState } from 'react';

export interface PickedItem {
    id: string;
    name: string;
    type: 'file' | 'folder' | 'document' | 'spreadsheet' | 'presentation';
    size: number;
    mime_type: string | null;
    url: string;
}

interface Listing {
    folder: { id: string; name: string; parent_id: string | null } | null;
    items: PickedItem[];
}

/** Insert files using Drive: attach copies of files, or put in links (always for Docs, Sheets, Slides and folders). */
export function DrivePicker({
    open,
    onAttach,
    onLink,
    onClose,
}: {
    open: boolean;
    onAttach: (items: PickedItem[]) => void;
    onLink: (items: PickedItem[]) => void;
    onClose: () => void;
}) {
    const [folder, setFolder] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [listing, setListing] = useState<Listing>({ folder: null, items: [] });
    const [chosen, setChosen] = useState<Map<string, PickedItem>>(new Map());

    useEffect(() => {
        if (!open) return;
        const timer = window.setTimeout(
            () =>
                requestJson<Listing>(
                    'GET',
                    route('mail.drive', { ...(folder ? { folder } : {}), ...(query.trim() ? { q: query.trim() } : {}) }),
                ).then(setListing, () => setListing({ folder: null, items: [] })),
            query ? 200 : 0,
        );
        return () => window.clearTimeout(timer);
    }, [open, folder, query]);

    const toggle = (item: PickedItem) =>
        setChosen((current) => {
            const next = new Map(current);
            if (next.has(item.id)) next.delete(item.id);
            else next.set(item.id, item);
            return next;
        });
    const picked = [...chosen.values()];
    const attachable = picked.length > 0 && picked.every((item) => item.type === 'file');

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Insert files using Drive</DialogTitle>
                    <DialogDescription>Attach copies of files, or insert links. Docs, Sheets, Slides and folders go in as links.</DialogDescription>
                </DialogHeader>
                <div className="flex items-center gap-2">
                    {listing.folder && !query && (
                        <Button variant="ghost" size="icon" aria-label="Up one folder" onClick={() => setFolder(listing.folder?.parent_id ?? null)}>
                            <ChevronLeft />
                        </Button>
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {query ? 'Search results' : (listing.folder?.name ?? 'My Drive')}
                    </span>
                    <Input
                        aria-label="Search Drive"
                        placeholder="Search Drive"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        className="h-8 w-56"
                    />
                </div>
                <ul className="h-80 overflow-y-auto rounded-lg border" aria-label="Drive files">
                    {listing.items.length === 0 && <li className="text-muted-foreground p-6 text-center text-sm">Nothing here.</li>}
                    {listing.items.map((item) => (
                        <li key={item.id}>
                            <button
                                type="button"
                                onClick={() => (item.type === 'folder' && !query ? setFolder(item.id) : toggle(item))}
                                onDoubleClick={() => item.type === 'folder' && setFolder(item.id)}
                                aria-pressed={chosen.has(item.id)}
                                className={cn(
                                    'hover:bg-muted flex w-full items-center gap-3 border-b px-3 py-2 text-left text-sm',
                                    chosen.has(item.id) && 'bg-primary/10',
                                )}
                            >
                                <ItemIcon item={item as never} />
                                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                                {item.type === 'file' && <span className="text-muted-foreground text-xs">{formatBytes(item.size)}</span>}
                                {chosen.has(item.id) && <span className="text-primary text-xs font-medium">Selected</span>}
                            </button>
                        </li>
                    ))}
                </ul>
                <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button variant="outline" disabled={!picked.length} onClick={() => onLink(picked)}>
                        Insert as link
                    </Button>
                    <Button disabled={!attachable} onClick={() => onAttach(picked)} title={attachable ? undefined : 'Only files can be attached'}>
                        Attach
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
