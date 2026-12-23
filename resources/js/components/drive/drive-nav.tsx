import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { formatBytes, type DriveView, type StorageUsage } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { Link } from '@inertiajs/react';
import { Clock, FileText, FolderPlus, FolderUp, HardDrive, Plus, Presentation, Sheet, Star, Trash2, Upload, Users } from 'lucide-react';

const links = [
    { view: 'my-drive', title: 'My Drive', route: 'drive.index', icon: HardDrive },
    { view: 'shared', title: 'Shared with me', route: 'drive.shared', icon: Users },
    { view: 'recent', title: 'Recent', route: 'drive.recent', icon: Clock },
    { view: 'starred', title: 'Starred', route: 'drive.starred', icon: Star },
    { view: 'trash', title: 'Trash', route: 'drive.trash', icon: Trash2 },
] as const;

interface Props {
    view: DriveView;
    usage: StorageUsage;
    onNewFolder: () => void;
    onNewDocument: () => void;
    onNewSpreadsheet: () => void;
    onNewPresentation: () => void;
    onUpload: () => void;
    onFolderUpload: () => void;
}

export function DriveNav({ view, usage, onNewFolder, onNewDocument, onNewSpreadsheet, onNewPresentation, onUpload, onFolderUpload }: Props) {
    const active = view === 'folder' ? 'my-drive' : view;
    const percent = Math.min(100, (usage.used / usage.quota) * 100);

    return (
        <aside className="flex w-full shrink-0 flex-col gap-4 md:w-60 md:pl-2">
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        size="lg"
                        variant="outline"
                        className="bg-background hover:bg-background h-14 w-fit rounded-2xl border-none px-5 text-base shadow-md hover:shadow-lg"
                    >
                        <Plus className="size-5" /> New
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                    <DropdownMenuItem onSelect={onNewFolder}>
                        <FolderPlus /> New folder
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={onUpload}>
                        <Upload /> File upload
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={onFolderUpload}>
                        <FolderUp /> Folder upload
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={onNewDocument}>
                        <FileText className="text-blue-600" /> Document
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={onNewSpreadsheet}>
                        <Sheet className="text-emerald-600" /> Spreadsheet
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={onNewPresentation}>
                        <Presentation className="text-orange-500" /> Presentation
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            <nav className="flex flex-row flex-wrap gap-1 md:flex-col">
                {links.map((link) => (
                    <Link
                        key={link.view}
                        href={route(link.route)}
                        prefetch
                        className={cn(
                            'flex items-center gap-3 rounded-full px-4 py-2 text-sm transition-colors',
                            active === link.view ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-muted',
                        )}
                    >
                        <link.icon className="size-4" />
                        {link.title}
                    </Link>
                ))}
            </nav>

            <div className="text-muted-foreground px-4 text-xs">
                <div className="bg-muted mb-2 h-1 overflow-hidden rounded-full">
                    <div className={cn('h-full rounded-full', percent > 90 ? 'bg-red-500' : 'bg-primary')} style={{ width: `${percent}%` }} />
                </div>
                {formatBytes(usage.used)} of {formatBytes(usage.quota)} used
            </div>
        </aside>
    );
}
