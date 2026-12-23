import { FilePreview } from '@/components/drive/file-preview';
import { ItemIcon } from '@/components/drive/item-icon';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DRAG_TYPE, formatBytes, formatDate, opensInDocs, opensInSheets, opensInSlides, type DriveItem, type Sort, type SortKey } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { router } from '@inertiajs/react';
import {
    ArrowDown,
    ArrowUp,
    Download,
    FileText,
    FolderInput,
    History,
    Info,
    MoreVertical,
    Pencil,
    Presentation,
    RotateCcw,
    Sheet,
    Star,
    StarOff,
    Trash2,
    UserPlus,
} from 'lucide-react';
import { useState, type MouseEvent, type ReactNode } from 'react';

export type SelectHow = 'only' | 'toggle' | 'range';

interface Props {
    items: DriveItem[];
    inTrash: boolean;
    layout: 'list' | 'grid';
    sort: Sort | null;
    onSort: (sort: Sort) => void;
    selected: Set<string>;
    onSelect: (id: string, how: SelectHow) => void;
    onOpen: (item: DriveItem) => void;
    onRename: (item: DriveItem) => void;
    onMove: (items: DriveItem[]) => void;
    onShare: (item: DriveItem) => void;
    onDetails: (item: DriveItem) => void;
    onVersions: (item: DriveItem) => void;
    onDropOnFolder: (itemIds: string[], folderId: string) => void;
}

const how = (event: MouseEvent): SelectHow => (event.shiftKey ? 'range' : event.metaKey || event.ctrlKey ? 'toggle' : 'only');

/** The actions for one item, in its ⋮ menu and on right-click. */
function ItemMenu({ item, inTrash, props }: { item: DriveItem; inTrash: boolean; props: Props }) {
    const owner = item.role === 'owner';
    const canEdit = owner || item.role === 'editor';
    const options = { preserveScroll: true };

    if (inTrash) {
        return (
            <>
                <DropdownMenuItem onSelect={() => router.post(route('drive.items.restore', item.id), {}, options)}>
                    <RotateCcw /> Restore
                </DropdownMenuItem>
                <DropdownMenuItem
                    className="text-red-600"
                    onSelect={() =>
                        confirm(`“${item.name}” will be deleted forever. This can't be undone.`) &&
                        router.delete(route('drive.items.force-destroy', item.id), options)
                    }
                >
                    <Trash2 /> Delete forever
                </DropdownMenuItem>
            </>
        );
    }

    return (
        <>
            {opensInSheets(item) && (
                <DropdownMenuItem onSelect={() => router.post(route('sheets.import', item.id))}>
                    <Sheet /> Open in Sheets
                </DropdownMenuItem>
            )}
            {opensInSlides(item) && (
                <DropdownMenuItem onSelect={() => router.post(route('slides.import', item.id))}>
                    <Presentation /> Open in Slides
                </DropdownMenuItem>
            )}
            {opensInDocs(item) && (
                <DropdownMenuItem onSelect={() => props.onOpen(item)}>
                    <FileText /> Open in Docs
                </DropdownMenuItem>
            )}
            {item.type === 'file' && (
                <DropdownMenuItem asChild>
                    <a href={route('drive.items.download', item.id)}>
                        <Download /> Download
                    </a>
                </DropdownMenuItem>
            )}
            {item.type === 'folder' && (
                <DropdownMenuItem asChild>
                    <a href={route('drive.zip', { ids: [item.id] })}>
                        <Download /> Download
                    </a>
                </DropdownMenuItem>
            )}
            {item.type === 'spreadsheet' && (
                <DropdownMenuItem asChild>
                    <a href={route('sheets.export', item.id)}>
                        <Download /> Download as Excel (.xlsx)
                    </a>
                </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => props.onShare(item)}>
                <UserPlus /> Share
            </DropdownMenuItem>
            {canEdit && (
                <DropdownMenuItem onSelect={() => props.onRename(item)}>
                    <Pencil /> Rename
                </DropdownMenuItem>
            )}
            {item.type === 'file' && (
                <DropdownMenuItem onSelect={() => props.onVersions(item)}>
                    <History /> Manage versions
                </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => props.onDetails(item)}>
                <Info /> File information
            </DropdownMenuItem>
            {/* Stars are your own, on anything you can open. */}
            <DropdownMenuItem onSelect={() => router.patch(route('drive.items.update', item.id), { starred: !item.starred }, options)}>
                {item.starred ? <StarOff /> : <Star />} {item.starred ? 'Remove from Starred' : 'Add to Starred'}
            </DropdownMenuItem>
            {owner && (
                <>
                    <DropdownMenuItem onSelect={() => props.onMove([item])}>
                        <FolderInput /> Move
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => router.delete(route('drive.items.destroy', item.id), options)}>
                        <Trash2 /> Move to trash
                    </DropdownMenuItem>
                </>
            )}
        </>
    );
}

/** Items in Drive as a list or a grid of cards: click to select (⇧ and ⌘ for more), double-click to open, drag onto folders. */
export function ItemList(props: Props) {
    const { items, inTrash, layout, sort, onSort, selected, onSelect, onOpen, onDropOnFolder } = props;
    const [dropTarget, setDropTarget] = useState<string | null>(null);
    const [menuFor, setMenuFor] = useState<string | null>(null);

    // Drag the selection when the dragged item is part of it.
    const dragProps = (item: DriveItem) => ({
        draggable: !inTrash && item.role === 'owner',
        onDragStart: (event: React.DragEvent) => {
            const ids = selected.has(item.id) ? [...selected] : [item.id];
            event.dataTransfer.setData(DRAG_TYPE, ids.join(','));
        },
        onDragOver: (event: React.DragEvent) => {
            if (item.type === 'folder' && event.dataTransfer.types.includes(DRAG_TYPE)) {
                event.preventDefault();
                setDropTarget(item.id);
            }
        },
        onDragLeave: () => setDropTarget(null),
        onDrop: (event: React.DragEvent) => {
            const dragged = event.dataTransfer
                .getData(DRAG_TYPE)
                .split(',')
                .filter((id) => id && id !== item.id);
            setDropTarget(null);
            if (dragged.length && item.type === 'folder') {
                event.preventDefault();
                event.stopPropagation();
                onDropOnFolder(dragged, item.id);
            }
        },
    });

    const interact = (item: DriveItem) => ({
        onClick: (event: MouseEvent) => {
            event.stopPropagation();
            onSelect(item.id, how(event));
        },
        onDoubleClick: () => !inTrash && onOpen(item),
        onContextMenu: (event: MouseEvent) => {
            event.preventDefault();
            if (!selected.has(item.id)) onSelect(item.id, 'only');
            setMenuFor(item.id);
        },
        onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === 'Enter' && !inTrash) {
                event.preventDefault();
                onOpen(item);
            }
        },
    });

    const menu = (item: DriveItem, trigger: ReactNode) => (
        <DropdownMenu open={menuFor === item.id} onOpenChange={(open) => setMenuFor(open ? item.id : null)}>
            <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
                <ItemMenu item={item} inTrash={inTrash} props={props} />
            </DropdownMenuContent>
        </DropdownMenu>
    );

    const moreButton = (item: DriveItem) =>
        menu(
            item,
            <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Actions for ${item.name}`}
                onClick={(event) => event.stopPropagation()}
            >
                <MoreVertical />
            </Button>,
        );

    if (layout === 'grid') {
        const folders = items.filter((item) => item.type === 'folder');
        const files = items.filter((item) => item.type !== 'folder');
        return (
            <div className="space-y-5" aria-label="Items" role="listbox" aria-multiselectable="true">
                {folders.length > 0 && (
                    <section>
                        <h2 className="text-muted-foreground mb-2 text-sm font-medium">Folders</h2>
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
                            {folders.map((item) => (
                                <div
                                    key={item.id}
                                    role="option"
                                    aria-selected={selected.has(item.id)}
                                    tabIndex={0}
                                    {...dragProps(item)}
                                    {...interact(item)}
                                    className={cn(
                                        'bg-muted/60 hover:bg-muted flex h-12 cursor-default items-center gap-3 rounded-xl px-3 text-sm outline-none select-none focus-visible:ring-2',
                                        selected.has(item.id) && 'bg-primary/15 hover:bg-primary/20',
                                        dropTarget === item.id && 'ring-primary ring-2',
                                    )}
                                >
                                    <ItemIcon item={item} />
                                    <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
                                    {moreButton(item)}
                                </div>
                            ))}
                        </div>
                    </section>
                )}
                {files.length > 0 && (
                    <section>
                        <h2 className="text-muted-foreground mb-2 text-sm font-medium">Files</h2>
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
                            {files.map((item) => (
                                <div
                                    key={item.id}
                                    role="option"
                                    aria-selected={selected.has(item.id)}
                                    tabIndex={0}
                                    {...dragProps(item)}
                                    {...interact(item)}
                                    className={cn(
                                        'bg-muted/60 hover:bg-muted flex cursor-default flex-col gap-2 rounded-xl p-2 text-sm outline-none select-none focus-visible:ring-2',
                                        selected.has(item.id) && 'bg-primary/15 hover:bg-primary/20',
                                    )}
                                >
                                    <div className="flex items-center gap-2 px-1">
                                        <ItemIcon item={item} className="size-4" />
                                        <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
                                        {moreButton(item)}
                                    </div>
                                    <FilePreview
                                        item={item}
                                        className="bg-background aspect-[4/3] rounded-lg"
                                        fallback={<ItemIcon item={item} className="size-14 opacity-80" />}
                                    />
                                </div>
                            ))}
                        </div>
                    </section>
                )}
            </div>
        );
    }

    const header = (key: SortKey, label: string, className: string) => (
        <th
            className={cn('py-2 font-medium', className)}
            aria-sort={sort?.key === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
        >
            <button
                type="button"
                disabled={!sort}
                className="hover:text-foreground inline-flex items-center gap-1 rounded disabled:hover:text-inherit"
                onClick={() =>
                    onSort({
                        key,
                        direction:
                            sort?.key === key && sort.direction === 'asc' ? 'desc' : key === 'name' ? 'asc' : sort?.key === key ? 'asc' : 'desc',
                    })
                }
            >
                {label}
                {sort?.key === key && (sort.direction === 'asc' ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />)}
            </button>
        </th>
    );

    return (
        <table className="w-full table-fixed text-sm" aria-multiselectable="true">
            <thead className="text-muted-foreground border-b text-left text-xs">
                <tr>
                    {header('name', 'Name', 'pl-3')}
                    <th className="hidden w-36 py-2 font-medium md:table-cell">Owner</th>
                    {inTrash ? (
                        <th className="hidden w-40 py-2 font-medium sm:table-cell">Trashed</th>
                    ) : (
                        header('updated_at', 'Last modified', 'hidden w-40 sm:table-cell')
                    )}
                    {header('size', 'File size', 'hidden w-28 sm:table-cell')}
                    <th className="w-12" />
                </tr>
            </thead>
            <tbody>
                {items.map((item) => (
                    <tr
                        key={item.id}
                        aria-selected={selected.has(item.id)}
                        {...dragProps(item)}
                        {...interact(item)}
                        className={cn(
                            'group hover:bg-muted/60 cursor-default border-b select-none',
                            selected.has(item.id) && 'bg-primary/10 hover:bg-primary/15',
                            dropTarget === item.id && 'bg-primary/10 ring-primary ring-2 ring-inset',
                        )}
                    >
                        <td className="py-1.5 pl-3">
                            <button type="button" className="flex w-full min-w-0 items-center gap-3 text-left outline-none focus-visible:underline">
                                <ItemIcon item={item} />
                                <span className="truncate">{item.name}</span>
                                {item.starred && !inTrash && <Star className="text-muted-foreground size-3.5 shrink-0 fill-current" />}
                            </button>
                        </td>
                        <td className="text-muted-foreground hidden truncate pr-2 md:table-cell">{item.owner_name ?? 'me'}</td>
                        <td className="text-muted-foreground hidden sm:table-cell">{formatDate(item.trashed_at ?? item.updated_at)}</td>
                        <td className="text-muted-foreground hidden sm:table-cell">{item.type === 'folder' ? '—' : formatBytes(item.size)}</td>
                        <td>{moreButton(item)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
