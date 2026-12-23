import { type FileInFolder, postJson, putFile } from '@/lib/drive';
import { router } from '@inertiajs/react';
import { useCallback, useState } from 'react';

export interface Upload {
    key: string;
    name: string;
    progress: number;
    status: 'uploading' | 'done' | 'error';
    error?: string;
}

const CONCURRENCY = 3;

export function useUploads() {
    const [uploads, setUploads] = useState<Upload[]>([]);

    const patch = (key: string, changes: Partial<Upload>) =>
        setUploads((current) => current.map((upload) => (upload.key === key ? { ...upload, ...changes } : upload)));

    /** Uploads files, each into its own folder, three at a time. */
    const send = useCallback(async (files: { file: File; parentId: string | null }[]) => {
        const queue = files.map(({ file, parentId }) => ({ file, parentId, key: `${Date.now()}-${Math.random()}` }));
        setUploads((current) => [...current, ...queue.map(({ file, key }) => ({ key, name: file.name, progress: 0, status: 'uploading' as const }))]);

        const one = async ({ file, parentId, key }: (typeof queue)[number]) => {
            try {
                const { id, upload_url } = await postJson<{ id: string; upload_url: string }>(route('drive.uploads.store'), {
                    name: file.name,
                    size: file.size,
                    mime_type: file.type || null,
                    parent_id: parentId,
                });
                await putFile(upload_url, file, (progress) => patch(key, { progress }));
                await postJson(route('drive.uploads.complete', id));
                patch(key, { progress: 1, status: 'done' });
            } catch (error) {
                patch(key, { status: 'error', error: (error as Error).message });
            }
        };

        const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
            for (let next = queue.shift(); next; next = queue.shift()) await one(next);
        });
        await Promise.all(workers);

        router.reload({ only: ['items', 'usage'] });
    }, []);

    const upload = useCallback((files: File[], parentId: string | null) => send(files.map((file) => ({ file, parentId }))), [send]);

    /** A folder upload: its folders are made first (parents before children), then each file goes into its own. */
    const uploadFolders = useCallback(
        async (files: FileInFolder[], parentId: string | null) => {
            const paths = new Set<string>();
            files.forEach(({ folder }) => folder.split('/').forEach((_, index, parts) => folder && paths.add(parts.slice(0, index + 1).join('/'))));
            let folders: Record<string, string> = {};
            if (paths.size) {
                try {
                    folders = (
                        await postJson<{ folders: Record<string, string> }>(route('drive.folders.tree'), { parent_id: parentId, paths: [...paths] })
                    ).folders;
                } catch (error) {
                    const key = `${Date.now()}`;
                    setUploads((current) => [
                        ...current,
                        { key, name: [...paths][0], progress: 0, status: 'error', error: (error as Error).message },
                    ]);
                    return;
                }
            }
            await send(files.map(({ file, folder }) => ({ file, parentId: folder ? folders[folder] : parentId })));
        },
        [send],
    );

    const clear = useCallback(() => setUploads((current) => current.filter((upload) => upload.status === 'uploading')), []);

    return { uploads, upload, uploadFolders, clear };
}
