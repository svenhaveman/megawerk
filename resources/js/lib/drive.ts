export type DriveView = 'my-drive' | 'folder' | 'shared' | 'recent' | 'starred' | 'trash' | 'search';

export interface DriveItem {
    id: string;
    type: 'folder' | 'file' | 'document' | 'spreadsheet' | 'presentation';
    name: string;
    mime_type: string | null;
    size: number;
    starred: boolean;
    parent_id: string | null;
    trashed_at: string | null;
    updated_at: string;
    role: Role;
    /** Null when the item is the viewer's own. */
    owner_name: string | null;
}

export interface FolderOption {
    id: string;
    name: string;
    parent_id: string | null;
}

export interface FolderRef {
    id: string;
    name: string;
}

export interface StorageUsage {
    used: number;
    quota: number;
}

/** Internal drag payload type, so dropped items are told apart from dropped OS files. */
export const DRAG_TYPE = 'application/x-megawerk-item';

export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

export function formatDate(iso: string): string {
    const date = new Date(iso);
    const sameDay = date.toDateString() === new Date().toDateString();
    return sameDay
        ? date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Uploaded spreadsheet files (Excel, OpenDocument, CSV) open in Sheets. */
export const opensInSheets = (item: DriveItem) => item.type === 'file' && /\.(xlsx|xlsm|xls|ods|csv)$/i.test(item.name);

/** Uploaded Word files open in Docs. */
export const opensInDocs = (item: DriveItem) => item.type === 'file' && /\.docx$/i.test(item.name);

/** Uploaded PowerPoint files open in Slides. */
export const opensInSlides = (item: DriveItem) => item.type === 'file' && /\.pptx$/i.test(item.name);

export function previewKind(item: Pick<DriveItem, 'mime_type'>): 'image' | 'pdf' | 'video' | 'audio' | 'text' | null {
    const mime = item.mime_type ?? '';
    if (/^image\/(png|jpeg|gif|webp)$/.test(mime)) return 'image';
    if (mime === 'application/pdf') return 'pdf';
    if (/^video\/(mp4|webm)$/.test(mime)) return 'video';
    if (/^audio\/(mpeg|ogg|wav)$/.test(mime)) return 'audio';
    if (mime === 'text/plain') return 'text';
    return null;
}

function xsrfToken(): string {
    const match = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : '';
}

export class HttpError extends Error {
    constructor(
        message: string,
        public status: number,
    ) {
        super(message);
    }
}

export async function requestJson<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown): Promise<T> {
    const response = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const errors = data.errors ? (Object.values(data.errors).flat() as string[]) : [];
        throw new HttpError(errors[0] ?? data.message ?? `Request failed (${response.status})`, response.status);
    }
    return data as T;
}

export const postJson = <T>(url: string, body: unknown = {}) => requestJson<T>('POST', url, body);

export type Role = 'viewer' | 'commenter' | 'editor' | 'owner';

export function putFile(url: string, file: File, onProgress: (fraction: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', url);
        xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
        xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
        xhr.onerror = () => reject(new Error('Network error during upload'));
        xhr.send(file);
    });
}

/** A file with the folder path it sits in, for folder uploads ("Photos/2026"). */
export interface FileInFolder {
    file: File;
    folder: string;
}

/** Files from a folder chosen with the folder picker (webkitdirectory). */
export function filesFromPicker(list: FileList): FileInFolder[] {
    return Array.from(list).map((file) => ({ file, folder: (file.webkitRelativePath || file.name).split('/').slice(0, -1).join('/') }));
}

type Entry = FileSystemEntry & Partial<FileSystemFileEntry & FileSystemDirectoryEntry>;

/** Files dropped on Drive, folders included (walked through the browser's file system entries). */
export async function filesFromDrop(transfer: DataTransfer): Promise<FileInFolder[]> {
    const entries = Array.from(transfer.items)
        .map((item) => item.webkitGetAsEntry?.() as Entry | null)
        .filter((entry): entry is Entry => !!entry);
    if (!entries.length) return Array.from(transfer.files).map((file) => ({ file, folder: '' }));

    const found: FileInFolder[] = [];
    const walk = async (entry: Entry, folder: string): Promise<void> => {
        if (entry.isFile && entry.file) {
            const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
            found.push({ file, folder });
        } else if (entry.isDirectory && entry.createReader) {
            const reader = entry.createReader();
            const path = folder ? `${folder}/${entry.name}` : entry.name;
            // readEntries hands out a batch at a time, until an empty one.
            for (;;) {
                const batch = await new Promise<Entry[]>((resolve, reject) => reader.readEntries((items) => resolve(items as Entry[]), reject));
                if (!batch.length) break;
                for (const child of batch) await walk(child, path);
            }
        }
    };
    for (const entry of entries) await walk(entry, '');
    return found;
}

export type SortKey = 'name' | 'updated_at' | 'size';

export interface Sort {
    key: SortKey;
    direction: 'asc' | 'desc';
}

/** Folders first, then by the chosen column. */
export function sortItems(items: DriveItem[], sort: Sort): DriveItem[] {
    const sign = sort.direction === 'asc' ? 1 : -1;
    return [...items].sort((a, b) => {
        if ((a.type === 'folder') !== (b.type === 'folder')) return a.type === 'folder' ? -1 : 1;
        const order =
            sort.key === 'name'
                ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
                : sort.key === 'size'
                  ? a.size - b.size
                  : new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
        return order * sign || a.name.localeCompare(b.name);
    });
}

/** What kind of thing an item is, in words. */
export function kindOf(item: Pick<DriveItem, 'type' | 'mime_type' | 'name'>): string {
    if (item.type === 'folder') return 'Folder';
    if (item.type === 'document') return 'MegaWerk Docs';
    if (item.type === 'spreadsheet') return 'MegaWerk Sheets';
    if (item.type === 'presentation') return 'MegaWerk Slides';
    const mime = item.mime_type ?? '';
    if (mime.startsWith('image/')) return 'Image';
    if (mime.startsWith('video/')) return 'Video';
    if (mime.startsWith('audio/')) return 'Audio';
    if (mime === 'application/pdf') return 'PDF';
    const extension = item.name.includes('.') ? item.name.split('.').pop()!.toUpperCase() : '';
    return extension ? `${extension} file` : 'File';
}
