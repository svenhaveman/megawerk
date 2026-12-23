import { type Upload } from '@/hooks/use-uploads';
import { CheckCircle2, CircleAlert, X } from 'lucide-react';

export function UploadPanel({ uploads, onClose }: { uploads: Upload[]; onClose: () => void }) {
    if (uploads.length === 0) return null;

    const busy = uploads.filter((upload) => upload.status === 'uploading').length;

    return (
        <div className="bg-background fixed right-4 bottom-4 z-40 w-80 overflow-hidden rounded-xl border shadow-lg">
            <div className="bg-muted flex items-center justify-between px-4 py-3 text-sm font-medium">
                {busy ? `Uploading ${busy} item${busy === 1 ? '' : 's'}` : `${uploads.length} upload${uploads.length === 1 ? '' : 's'} complete`}
                {!busy && (
                    <button onClick={onClose} aria-label="Close uploads">
                        <X className="size-4" />
                    </button>
                )}
            </div>
            <ul className="max-h-64 overflow-y-auto">
                {uploads.map((upload) => (
                    <li key={upload.key} className="flex items-center gap-3 px-4 py-2 text-sm">
                        <div className="min-w-0 flex-1">
                            <p className="truncate">{upload.name}</p>
                            {upload.status === 'uploading' && (
                                <div className="bg-muted mt-1 h-1 overflow-hidden rounded-full">
                                    <div className="bg-primary h-full transition-[width]" style={{ width: `${upload.progress * 100}%` }} />
                                </div>
                            )}
                            {upload.error && <p className="truncate text-xs text-red-600">{upload.error}</p>}
                        </div>
                        {upload.status === 'done' && <CheckCircle2 className="size-4 text-green-600" />}
                        {upload.status === 'error' && <CircleAlert className="size-4 text-red-600" />}
                    </li>
                ))}
            </ul>
        </div>
    );
}
