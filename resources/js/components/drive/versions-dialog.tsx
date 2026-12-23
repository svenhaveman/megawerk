import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatBytes, postJson, putFile, requestJson, type DriveItem } from '@/lib/drive';
import { router } from '@inertiajs/react';
import { Download, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface Version {
    id: string;
    name: string;
    size: number;
    uploaded_at: string;
    uploader: string | null;
}

interface Versions {
    current: { name: string; size: number; uploaded_at: string; uploader: string | null };
    versions: Version[];
    can_edit: boolean;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Manage versions: upload a newer file in place of this one, and download, restore or delete earlier ones. */
export function VersionsDialog({ item, onClose }: { item: DriveItem | null; onClose: () => void }) {
    const [data, setData] = useState<Versions | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const input = useRef<HTMLInputElement>(null);

    const load = useCallback(() => {
        if (item) requestJson<Versions>('GET', route('drive.file-versions.index', item.id)).then(setData, (e) => setError((e as Error).message));
    }, [item]);

    useEffect(() => {
        setData(null);
        setError(null);
        load();
    }, [load]);

    const act = async (label: string, run: () => Promise<unknown>) => {
        setBusy(label);
        setError(null);
        try {
            await run();
            load();
            router.reload({ only: ['items', 'usage'] });
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setBusy(null);
        }
    };

    const uploadNew = (file: File) =>
        item &&
        act('upload', async () => {
            const { id, upload_url } = await postJson<{ id: string; upload_url: string }>(route('drive.file-versions.store', item.id), {
                name: file.name,
                size: file.size,
                mime_type: file.type || null,
            });
            await putFile(upload_url, file, () => {});
            await postJson(route('drive.file-versions.complete', [item.id, id]));
        });

    return (
        <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="truncate">Manage versions of “{item?.name}”</DialogTitle>
                    <DialogDescription>
                        Earlier versions count towards the owner's storage. Uploading a new version keeps the name, place, sharing and links.
                    </DialogDescription>
                </DialogHeader>
                {error && <p className="text-sm text-red-600">{error}</p>}
                {data?.can_edit && (
                    <>
                        <input
                            ref={input}
                            type="file"
                            hidden
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                if (file) void uploadNew(file);
                                event.target.value = '';
                            }}
                        />
                        <Button variant="outline" className="w-fit" disabled={busy !== null} onClick={() => input.current?.click()}>
                            <Upload /> {busy === 'upload' ? 'Uploading…' : 'Upload new version'}
                        </Button>
                    </>
                )}
                {!data && !error && <p className="text-muted-foreground text-sm">Loading…</p>}
                {data && (
                    <ol className="divide-y rounded-lg border">
                        <li className="flex items-center gap-3 p-3">
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">
                                    {data.current.name}{' '}
                                    <span className="bg-primary/10 text-primary ml-1 rounded-full px-2 py-0.5 text-xs">Current version</span>
                                </p>
                                <p className="text-muted-foreground text-xs">
                                    {when(data.current.uploaded_at)} · {data.current.uploader} · {formatBytes(data.current.size)}
                                </p>
                            </div>
                            <Button variant="ghost" size="icon" asChild aria-label="Download current version">
                                <a href={route('drive.items.download', item!.id)}>
                                    <Download />
                                </a>
                            </Button>
                        </li>
                        {data.versions.map((version) => (
                            <li key={version.id} className="flex items-center gap-3 p-3">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm">{version.name}</p>
                                    <p className="text-muted-foreground text-xs">
                                        {when(version.uploaded_at)} · {version.uploader ?? 'Unknown'} · {formatBytes(version.size)}
                                    </p>
                                </div>
                                <Button variant="ghost" size="icon" asChild aria-label={`Download version from ${when(version.uploaded_at)}`}>
                                    <a href={route('drive.file-versions.download', [item!.id, version.id])}>
                                        <Download />
                                    </a>
                                </Button>
                                {data.can_edit && (
                                    <>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            disabled={busy !== null}
                                            aria-label="Make this the current version"
                                            title="Make this the current version"
                                            onClick={() =>
                                                act(version.id, () => postJson(route('drive.file-versions.restore', [item!.id, version.id])))
                                            }
                                        >
                                            <RotateCcw />
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            disabled={busy !== null}
                                            aria-label="Delete this version"
                                            title="Delete this version"
                                            onClick={() =>
                                                confirm('Delete this version for good?') &&
                                                act(version.id, () =>
                                                    requestJson('DELETE', route('drive.file-versions.destroy', [item!.id, version.id])),
                                                )
                                            }
                                        >
                                            <Trash2 />
                                        </Button>
                                    </>
                                )}
                            </li>
                        ))}
                    </ol>
                )}
                {data && data.versions.length === 0 && <p className="text-muted-foreground text-sm">There are no earlier versions yet.</p>}
            </DialogContent>
        </Dialog>
    );
}
