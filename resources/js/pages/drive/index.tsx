import { DetailsPanel } from '@/components/drive/details-panel';
import { DriveNav } from '@/components/drive/drive-nav';
import { ItemList, type SelectHow } from '@/components/drive/item-list';
import { MoveDialog } from '@/components/drive/move-dialog';
import { NameDialog } from '@/components/drive/name-dialog';
import { PreviewDialog } from '@/components/drive/preview-dialog';
import { UploadPanel } from '@/components/drive/upload-panel';
import { VersionsDialog } from '@/components/drive/versions-dialog';
import { ShareDialog } from '@/components/share-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useUploads } from '@/hooks/use-uploads';
import AppLayout from '@/layouts/app-layout';
import {
    DRAG_TYPE,
    filesFromDrop,
    filesFromPicker,
    formatBytes,
    opensInDocs,
    opensInSheets,
    opensInSlides,
    previewKind,
    sortItems,
    type DriveItem,
    type DriveView,
    type FolderOption,
    type FolderRef,
    type Role,
    type Sort,
    type StorageUsage,
} from '@/lib/drive';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    ChevronRight,
    CloudUpload,
    Download,
    FolderInput,
    Info,
    LayoutGrid,
    List,
    RotateCcw,
    Search,
    Star,
    StarOff,
    Trash2,
    UserPlus,
    X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

interface Props {
    view: DriveView;
    folder: (FolderRef & { role: Role }) | null;
    breadcrumbs: FolderRef[];
    breadcrumbRoot: 'my-drive' | 'shared';
    query: string;
    items: DriveItem[];
    usage: StorageUsage;
    maxUploadSize: number;
    folders?: FolderOption[];
}

const titles: Record<DriveView, string> = {
    'my-drive': 'My Drive',
    folder: 'My Drive',
    shared: 'Shared with me',
    recent: 'Recent',
    starred: 'Starred',
    trash: 'Trash',
    search: 'Search results',
};

const empty: Record<DriveView, string> = {
    'my-drive': 'Drop files here or use the New button.',
    folder: 'This folder is empty.',
    shared: 'Files and folders others share with you will appear here.',
    recent: 'Files you add or change will show up here.',
    starred: 'Star files and folders to find them quickly.',
    trash: 'Trash is empty.',
    search: 'No files match your search.',
};

export default function Drive({ view, folder, breadcrumbs, breadcrumbRoot, query, items, usage, maxUploadSize, folders }: Props) {
    const { errors, notice } = usePage<SharedData & { errors: Record<string, string> }>().props;
    const { uploads, upload, uploadFolders, clear } = useUploads();
    const fileInput = useRef<HTMLInputElement>(null);
    const folderInput = useRef<HTMLInputElement>(null);
    const [newFolderOpen, setNewFolderOpen] = useState(false);
    const [renaming, setRenaming] = useState<DriveItem | null>(null);
    const [moving, setMoving] = useState<DriveItem[] | null>(null);
    const [versioning, setVersioning] = useState<DriveItem | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [anchor, setAnchor] = useState<string | null>(null);
    const [layout, setLayout] = useState<'list' | 'grid'>(() => {
        try {
            return localStorage.getItem('drive.layout') === 'grid' ? 'grid' : 'list';
        } catch {
            return 'list';
        }
    });
    const [sort, setSort] = useState<Sort>(() => {
        try {
            return JSON.parse(localStorage.getItem('drive.sort') ?? '') as Sort;
        } catch {
            return { key: 'name', direction: 'asc' };
        }
    });
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [opening, setOpening] = useState<string | null>(null);
    const [previewing, setPreviewing] = useState<DriveItem | null>(null);
    const [draggingFiles, setDraggingFiles] = useState(false);
    const [search, setSearch] = useState(query);
    const [uploadError, setUploadError] = useState<string | null>(null);

    const [sharing, setSharing] = useState<DriveItem | null>(null);

    const canUpload = view === 'my-drive' || (view === 'folder' && (folder?.role === 'owner' || folder?.role === 'editor'));
    const parentId = folder?.id ?? null;

    const startUpload = (files: File[]) => {
        const tooBig = files.filter((file) => file.size > maxUploadSize);
        setUploadError(tooBig.length ? `${tooBig.map((file) => file.name).join(', ')} exceeds the ${formatBytes(maxUploadSize)} limit.` : null);
        const accepted = files.filter((file) => file.size <= maxUploadSize);
        if (accepted.length) upload(accepted, parentId);
    };

    const open = (item: DriveItem) => {
        if (item.type === 'folder') router.visit(route('drive.folder', item.id));
        else if (item.type === 'document') router.visit(route('docs.show', item.id));
        else if (item.type === 'spreadsheet') router.visit(route('sheets.show', item.id));
        else if (item.type === 'presentation') router.visit(route('slides.show', item.id));
        else if (opensInSheets(item)) router.post(route('sheets.import', item.id));
        else if (opensInSlides(item)) router.post(route('slides.import', item.id));
        else if (opensInDocs(item)) openInDocs(item);
        else if (previewKind(item)) setPreviewing(item);
        else window.location.href = route('drive.items.download', item.id);
    };

    // A Word file is converted in the browser into a new document (or the one made before).
    const openInDocs = (item: DriveItem) => {
        setUploadError(null);
        setOpening(item.name);
        void import('@/lib/docs/word')
            .then(({ openWordFile }) => openWordFile(item.id))
            .then(
                ({ url }) => router.visit(url),
                (error) => setUploadError(`“${item.name}” could not be opened in Docs: ${(error as Error).message}`),
            )
            .finally(() => setOpening(null));
    };

    const moveInto = (itemIds: string[], folderId: string | null) =>
        itemIds.length === 1
            ? router.patch(route('drive.items.update', itemIds[0]), { parent_id: folderId }, { preserveScroll: true })
            : router.post(route('drive.items.batch'), { action: 'move', ids: itemIds, parent_id: folderId }, { preserveScroll: true });

    const crumbDropProps = (folderId: string | null) => ({
        onDragOver: (event: React.DragEvent) => event.dataTransfer.types.includes(DRAG_TYPE) && event.preventDefault(),
        onDrop: (event: React.DragEvent) => {
            const dragged = event.dataTransfer.getData(DRAG_TYPE).split(',').filter(Boolean);
            if (dragged.length) {
                event.preventDefault();
                moveInto(dragged, folderId);
            }
        },
    });

    // Recent and Trash keep their own order (newest first); elsewhere the chosen column sorts.
    const sortable = view !== 'recent' && view !== 'trash';
    const shown = useMemo(() => (sortable ? sortItems(items, sort) : items), [items, sort, sortable]);
    const chosen = shown.filter((item) => selected.has(item.id));
    const single = chosen.length === 1 ? chosen[0] : null;

    // A new page of items starts with nothing selected; items that went away drop out.
    useEffect(() => setSelected(new Set()), [view, folder?.id, query]);
    useEffect(() => setSelected((current) => new Set([...current].filter((id) => items.some((item) => item.id === id)))), [items]);
    useEffect(() => {
        try {
            localStorage.setItem('drive.layout', layout);
            localStorage.setItem('drive.sort', JSON.stringify(sort));
        } catch {
            // Private windows may refuse; the choice just isn't remembered.
        }
    }, [layout, sort]);

    const select = (id: string, how: SelectHow) => {
        if (how === 'range' && anchor) {
            const [from, to] = [shown.findIndex((item) => item.id === anchor), shown.findIndex((item) => item.id === id)].sort((a, b) => a - b);
            setSelected(new Set(shown.slice(from, to + 1).map((item) => item.id)));
            return;
        }
        setAnchor(id);
        setSelected((current) => {
            if (how !== 'toggle') return new Set([id]);
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const batch = (action: 'trash' | 'restore' | 'purge' | 'star' | 'unstar') =>
        router.post(
            route('drive.items.batch'),
            { action, ids: chosen.map((item) => item.id) },
            { preserveScroll: true, onSuccess: () => action !== 'star' && action !== 'unstar' && setSelected(new Set()) },
        );

    const download = () => {
        if (single && single.type === 'file') window.location.href = route('drive.items.download', single.id);
        else if (single && single.type === 'spreadsheet') window.location.href = route('sheets.export', single.id);
        else window.location.href = route('drive.zip', { ids: chosen.map((item) => item.id) });
    };

    const owned = chosen.length > 0 && chosen.every((item) => item.role === 'owner');

    // Keyboard shortcuts.
    useEffect(() => {
        const keydown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            if (
                target.isContentEditable ||
                ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
                document.querySelector('[role="dialog"], [role="menu"]')
            )
                return;
            const mod = event.metaKey || event.ctrlKey;
            if (mod && event.key.toLowerCase() === 'a') {
                event.preventDefault();
                setSelected(new Set(shown.map((item) => item.id)));
            } else if (event.key === 'Escape') {
                setSelected(new Set());
            } else if ((event.key === 'Delete' || event.key === 'Backspace') && chosen.length && view !== 'trash' && owned) {
                event.preventDefault();
                batch('trash');
            } else if (event.key === 'Enter' && single && view !== 'trash') {
                event.preventDefault();
                open(single);
            } else if (!mod && !event.altKey && event.key === 'v') {
                setLayout((current) => (current === 'list' ? 'grid' : 'list'));
            }
        };
        window.addEventListener('keydown', keydown);
        return () => window.removeEventListener('keydown', keydown);
    });

    const searchBox = (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                if (search.trim()) router.get(route('drive.search'), { q: search.trim() });
            }}
            className="relative max-w-3xl"
        >
            <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
            <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search in Drive"
                className="bg-muted h-11 rounded-full pl-11"
            />
        </form>
    );

    return (
        <AppLayout app="drive" search={searchBox}>
            <Head title={folder?.name ?? titles[view]} />

            <input
                ref={folderInput}
                type="file"
                hidden
                {...({ webkitdirectory: '', directory: '' } as object)}
                onChange={(event) => {
                    const files = filesFromPicker(event.target.files ?? new DataTransfer().files);
                    const tooBig = files.filter(({ file }) => file.size > maxUploadSize);
                    setUploadError(
                        tooBig.length ? `${tooBig.map(({ file }) => file.name).join(', ')} exceeds the ${formatBytes(maxUploadSize)} limit.` : null,
                    );
                    const accepted = files.filter(({ file }) => file.size <= maxUploadSize);
                    if (accepted.length) void uploadFolders(accepted, parentId);
                    event.target.value = '';
                }}
            />
            <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                    startUpload(Array.from(event.target.files ?? []));
                    event.target.value = '';
                }}
            />

            <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 pb-4 md:flex-row md:gap-2 md:pl-2">
                <DriveNav
                    view={view}
                    usage={usage}
                    onNewFolder={() => (canUpload ? setNewFolderOpen(true) : router.visit(route('drive.index')))}
                    onNewDocument={() => router.post(route('docs.store'), { parent_id: parentId })}
                    onNewSpreadsheet={() => router.post(route('sheets.store'), { parent_id: parentId })}
                    onNewPresentation={() => router.post(route('slides.store'), { parent_id: parentId })}
                    onUpload={() => (canUpload ? fileInput.current?.click() : router.visit(route('drive.index')))}
                    onFolderUpload={() => (canUpload ? folderInput.current?.click() : router.visit(route('drive.index')))}
                />

                <section
                    aria-label="Files"
                    className={cn('relative flex min-w-0 flex-1 flex-col gap-4 rounded-xl', draggingFiles && 'ring-primary ring-2 ring-offset-4')}
                    onDragOver={(event) => {
                        if (canUpload && event.dataTransfer.types.includes('Files')) {
                            event.preventDefault();
                            setDraggingFiles(true);
                        }
                    }}
                    onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setDraggingFiles(false)}
                    onDrop={(event) => {
                        setDraggingFiles(false);
                        if (canUpload && event.dataTransfer.types.includes('Files')) {
                            event.preventDefault();
                            void filesFromDrop(event.dataTransfer).then((files) => {
                                if (files.some(({ folder }) => folder)) {
                                    const accepted = files.filter(({ file }) => file.size <= maxUploadSize);
                                    setUploadError(
                                        accepted.length < files.length ? `Some files exceed the ${formatBytes(maxUploadSize)} limit.` : null,
                                    );
                                    void uploadFolders(accepted, parentId);
                                } else startUpload(files.map(({ file }) => file));
                            });
                        }
                    }}
                    onClick={() => setSelected(new Set())}
                >
                    <div className="flex min-h-9 items-center justify-between gap-4">
                        {chosen.length > 0 ? (
                            <div
                                className="bg-muted flex h-9 min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-full px-1 text-sm"
                                role="toolbar"
                                aria-label="Selection"
                                onClick={(event) => event.stopPropagation()}
                            >
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 rounded-full"
                                    aria-label="Clear selection"
                                    onClick={() => setSelected(new Set())}
                                >
                                    <X />
                                </Button>
                                <span className="mr-2 font-medium">{chosen.length} selected</span>
                                {view === 'trash' ? (
                                    <>
                                        <Button variant="ghost" size="sm" className="rounded-full" onClick={() => batch('restore')}>
                                            <RotateCcw /> Restore
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="rounded-full text-red-600"
                                            onClick={() =>
                                                confirm(
                                                    `${chosen.length === 1 ? `“${chosen[0].name}”` : `${chosen.length} items`} will be deleted forever. This can't be undone.`,
                                                ) && batch('purge')
                                            }
                                        >
                                            <Trash2 /> Delete forever
                                        </Button>
                                    </>
                                ) : (
                                    <>
                                        {single && (
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="size-8 rounded-full"
                                                aria-label="Share"
                                                title="Share"
                                                onClick={() => setSharing(single)}
                                            >
                                                <UserPlus />
                                            </Button>
                                        )}
                                        {(chosen.length > 1 || (single && single.type !== 'document' && single.type !== 'presentation')) && (
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="size-8 rounded-full"
                                                aria-label="Download"
                                                title="Download"
                                                onClick={download}
                                            >
                                                <Download />
                                            </Button>
                                        )}
                                        {owned && (
                                            <>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-8 rounded-full"
                                                    aria-label="Move"
                                                    title="Move"
                                                    onClick={() => setMoving(chosen)}
                                                >
                                                    <FolderInput />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-8 rounded-full"
                                                    aria-label="Move to trash"
                                                    title="Move to trash"
                                                    onClick={() => batch('trash')}
                                                >
                                                    <Trash2 />
                                                </Button>
                                            </>
                                        )}
                                        {/* Stars are your own, on anything you can open. */}
                                        {chosen.every((item) => item.starred) ? (
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="size-8 rounded-full"
                                                aria-label="Remove from Starred"
                                                title="Remove from Starred"
                                                onClick={() => batch('unstar')}
                                            >
                                                <StarOff />
                                            </Button>
                                        ) : (
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="size-8 rounded-full"
                                                aria-label="Add to Starred"
                                                title="Add to Starred"
                                                onClick={() => batch('star')}
                                            >
                                                <Star />
                                            </Button>
                                        )}
                                    </>
                                )}
                            </div>
                        ) : (
                            <h1 className="flex min-w-0 items-center gap-1 text-xl">
                                {view === 'folder' ? (
                                    <>
                                        {breadcrumbRoot === 'shared' ? (
                                            <Link href={route('drive.shared')} className="hover:bg-muted shrink-0 rounded-full px-2 py-1">
                                                Shared with me
                                            </Link>
                                        ) : (
                                            <Link
                                                href={route('drive.index')}
                                                className="hover:bg-muted shrink-0 rounded-full px-2 py-1"
                                                {...crumbDropProps(null)}
                                            >
                                                My Drive
                                            </Link>
                                        )}
                                        {breadcrumbs.map((crumb, index) => (
                                            <span key={crumb.id} className="flex min-w-0 items-center gap-1">
                                                <ChevronRight className="text-muted-foreground size-4 shrink-0" />
                                                {index === breadcrumbs.length - 1 ? (
                                                    <span className="truncate px-2 py-1">{crumb.name}</span>
                                                ) : (
                                                    <Link
                                                        href={route('drive.folder', crumb.id)}
                                                        className="hover:bg-muted truncate rounded-full px-2 py-1"
                                                        {...crumbDropProps(crumb.id)}
                                                    >
                                                        {crumb.name}
                                                    </Link>
                                                )}
                                            </span>
                                        ))}
                                    </>
                                ) : (
                                    <span className="px-2">{view === 'search' ? `Results for “${query}”` : titles[view]}</span>
                                )}
                            </h1>
                        )}
                        <div className="flex shrink-0 items-center gap-1">
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label={layout === 'list' ? 'Grid layout' : 'List layout'}
                                title={layout === 'list' ? 'Grid layout' : 'List layout'}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setLayout(layout === 'list' ? 'grid' : 'list');
                                }}
                            >
                                {layout === 'list' ? <LayoutGrid /> : <List />}
                            </Button>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="View details"
                                aria-pressed={detailsOpen}
                                title="View details"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setDetailsOpen(!detailsOpen);
                                }}
                            >
                                <Info />
                            </Button>
                        </div>
                        {view === 'trash' && items.length > 0 && (
                            <Button
                                variant="ghost"
                                onClick={() =>
                                    confirm('All items in the trash will be deleted forever.') && router.delete(route('drive.trash.empty'))
                                }
                            >
                                Empty trash
                            </Button>
                        )}
                    </div>

                    {view === 'trash' && items.length > 0 && (
                        <p className="bg-muted rounded-lg px-4 py-3 text-sm">
                            Items in the trash still count towards your storage until deleted forever.
                        </p>
                    )}

                    {opening && (
                        <p role="status" className="bg-muted rounded-lg px-4 py-3 text-sm">
                            Opening “{opening}” in Docs…
                        </p>
                    )}
                    {(uploadError || notice || Object.keys(errors).length > 0) && (
                        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">
                            {uploadError ?? notice ?? Object.values(errors)[0]}
                        </p>
                    )}

                    {items.length > 0 ? (
                        <div className="flex min-h-0 flex-1 gap-3">
                            <div className="min-w-0 flex-1">
                                <ItemList
                                    items={shown}
                                    inTrash={view === 'trash'}
                                    layout={layout}
                                    sort={sortable ? sort : null}
                                    onSort={setSort}
                                    selected={selected}
                                    onSelect={select}
                                    onOpen={open}
                                    onRename={setRenaming}
                                    onMove={setMoving}
                                    onShare={setSharing}
                                    onDetails={(item) => {
                                        setSelected(new Set([item.id]));
                                        setDetailsOpen(true);
                                    }}
                                    onVersions={setVersioning}
                                    onDropOnFolder={moveInto}
                                />
                            </div>
                            {detailsOpen && (
                                <div onClick={(event) => event.stopPropagation()}>
                                    <DetailsPanel
                                        item={single}
                                        count={chosen.length}
                                        folder={folder}
                                        onShare={setSharing}
                                        onVersions={setVersioning}
                                        onClose={() => setDetailsOpen(false)}
                                    />
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 py-24 text-center">
                            <CloudUpload className="size-12 opacity-40" />
                            <p>{empty[view]}</p>
                        </div>
                    )}
                </section>
            </div>

            <NameDialog
                open={newFolderOpen}
                title="New folder"
                submitLabel="Create"
                initialName="Untitled folder"
                method="post"
                url={route('drive.folders.store')}
                extra={{ parent_id: parentId }}
                onClose={() => setNewFolderOpen(false)}
            />
            <NameDialog
                open={renaming !== null}
                title="Rename"
                submitLabel="OK"
                initialName={renaming?.name ?? ''}
                method="patch"
                url={renaming ? route('drive.items.update', renaming.id) : ''}
                onClose={() => setRenaming(null)}
            />
            <MoveDialog items={moving} folders={folders} onClose={() => setMoving(null)} />
            <VersionsDialog item={versioning} onClose={() => setVersioning(null)} />
            <PreviewDialog item={previewing} onClose={() => setPreviewing(null)} />
            <ShareDialog item={sharing} onClose={() => setSharing(null)} />
            <UploadPanel uploads={uploads} onClose={clear} />
        </AppLayout>
    );
}
