import type { Preview } from '@/components/drive/preview-renderers';
import { type DriveItem } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { lazy, type ReactNode, Suspense, useEffect, useRef, useState } from 'react';

const PreviewRenderer = lazy(() => import('@/components/drive/preview-renderers'));

type PreviewItem = Pick<DriveItem, 'id' | 'type' | 'mime_type' | 'updated_at'>;

/** What a card can show of an item: its contents drawn from a preview, a picture, or only its icon. */
export function previewSource(item: PreviewItem): 'contents' | 'image' | 'page' | null {
    if (item.type === 'document' || item.type === 'spreadsheet' || item.type === 'presentation') return 'contents';
    if (item.type !== 'file') return null;
    if (/^image\/(png|jpeg|gif|webp)$/.test(item.mime_type ?? '')) return 'image';
    if (item.mime_type === 'application/pdf') return 'page';
    return null;
}

/** Previews already fetched on this page, so cards that render again don't ask again. */
const fetched = new Map<string, Promise<Preview | null>>();

function fetchPreview(url: string): Promise<Preview | null> {
    let request = fetched.get(url);
    if (!request) {
        request = fetch(url, { headers: { Accept: 'application/json' } })
            .then((response) => (response.ok ? (response.json() as Promise<Preview | null>) : null))
            .catch(() => null);
        fetched.set(url, request);
    }
    return request;
}

/** The card's width once it scrolls into view (or comes near), and null before. */
function useVisibleWidth(element: React.RefObject<HTMLElement | null>): number | null {
    const [width, setWidth] = useState<number | null>(null);
    useEffect(() => {
        const node = element.current;
        if (!node) return;
        let seen = false;
        const resize = new ResizeObserver(([entry]) => seen && setWidth(Math.round(entry.contentRect.width)));
        const intersect = new IntersectionObserver(
            ([entry]) => {
                if (!entry.isIntersecting || seen) return;
                seen = true;
                setWidth(Math.round(node.getBoundingClientRect().width));
                resize.observe(node);
                intersect.disconnect();
            },
            { rootMargin: '200px' },
        );
        intersect.observe(node);
        return () => {
            intersect.disconnect();
            resize.disconnect();
        };
    }, [element]);
    return width;
}

/**
 * A card's thumbnail: the first page of a document, the top-left of a
 * spreadsheet, the first slide, the image itself or a PDF's first page. Fetched only once the card
 * is in view, and only by people who may open the item; everything else shows the fallback (its icon).
 */
export function FilePreview({ item, fallback, className }: { item: PreviewItem; fallback: ReactNode; className?: string }) {
    const box = useRef<HTMLDivElement>(null);
    const width = useVisibleWidth(box);
    const source = previewSource(item);
    const [preview, setPreview] = useState<Preview | null>(null);
    const [failed, setFailed] = useState(false);

    // The address changes with every change to the item, so the browser keeps each preview until then.
    const url = source ? route(source === 'contents' ? 'drive.items.preview' : 'drive.items.thumbnail', { item: item.id, v: item.updated_at }) : null;

    useEffect(() => {
        if (source !== 'contents' || !url || width === null) return;
        let current = true;
        fetchPreview(url).then((result) => current && (result ? setPreview(result) : setFailed(true)));
        return () => {
            current = false;
        };
    }, [source, url, width]);

    const fallbackView = <div className="flex size-full items-center justify-center">{fallback}</div>;

    return (
        <div ref={box} className={cn('relative size-full overflow-hidden', className)}>
            {width === null || !source || failed ? (
                fallbackView
            ) : source === 'contents' ? (
                preview ? (
                    <Suspense fallback={fallbackView}>
                        <div className="pointer-events-none size-full select-none" inert aria-hidden>
                            <PreviewRenderer preview={preview} width={width} />
                        </div>
                    </Suspense>
                ) : (
                    fallbackView
                )
            ) : (
                <img
                    src={url!}
                    alt=""
                    draggable={false}
                    onError={() => setFailed(true)}
                    className={cn('size-full object-cover', source === 'page' && 'bg-white object-top')}
                />
            )}
        </div>
    );
}
