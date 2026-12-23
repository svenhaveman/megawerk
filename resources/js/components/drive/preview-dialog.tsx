import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { formatBytes, previewKind, type DriveItem } from '@/lib/drive';
import { Download } from 'lucide-react';

export function PreviewDialog({ item, onClose }: { item: DriveItem | null; onClose: () => void }) {
    const kind = item && previewKind(item);
    const src = item ? route('drive.items.download', { item: item.id, inline: 1 }) : '';

    return (
        <Dialog open={item !== null} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="flex h-[90vh] max-w-5xl flex-col gap-3 sm:max-w-5xl">
                <div className="flex items-center gap-3 pr-8">
                    <div className="min-w-0 flex-1">
                        <DialogTitle className="truncate">{item?.name}</DialogTitle>
                        <DialogDescription>{item && formatBytes(item.size)}</DialogDescription>
                    </div>
                    <Button variant="outline" size="sm" asChild>
                        <a href={item ? route('drive.items.download', item.id) : '#'}>
                            <Download /> Download
                        </a>
                    </Button>
                </div>
                <div className="bg-muted flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md">
                    {kind === 'image' && <img src={src} alt={item?.name} className="max-h-full max-w-full object-contain" />}
                    {kind === 'video' && <video src={src} controls className="max-h-full max-w-full" />}
                    {kind === 'audio' && <audio src={src} controls />}
                    {(kind === 'pdf' || kind === 'text') && <iframe src={src} title={item?.name} className="size-full bg-white" />}
                </div>
            </DialogContent>
        </Dialog>
    );
}
