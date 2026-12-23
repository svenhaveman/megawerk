import { type DriveItem } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { File, FileArchive, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, Presentation } from 'lucide-react';

export function ItemIcon({ item, className }: { item: Pick<DriveItem, 'type' | 'mime_type'>; className?: string }) {
    const mime = item.mime_type ?? '';
    const [Icon, color] =
        item.type === 'folder'
            ? [Folder, 'text-amber-500 fill-amber-500/20']
            : mime.startsWith('image/')
              ? [FileImage, 'text-rose-500']
              : mime.startsWith('video/')
                ? [FileVideo, 'text-red-600']
                : mime.startsWith('audio/')
                  ? [FileAudio, 'text-purple-500']
                  : /spreadsheet|excel|csv/.test(mime)
                    ? [FileSpreadsheet, 'text-green-600']
                    : /presentation|powerpoint/.test(mime)
                      ? [Presentation, 'text-orange-500']
                      : /zip|tar|compressed|rar|7z/.test(mime)
                        ? [FileArchive, 'text-stone-500']
                        : /json|javascript|xml|html|x-php|x-python/.test(mime)
                          ? [FileCode, 'text-sky-600']
                          : /pdf|text|document|word/.test(mime)
                            ? [FileText, 'text-blue-600']
                            : [File, 'text-muted-foreground'];

    return <Icon className={cn('size-5 shrink-0', color, className)} />;
}
