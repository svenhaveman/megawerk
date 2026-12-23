import { ItemIcon } from '@/components/drive/item-icon';
import { SlideView } from '@/components/slides/slide-view';
import { Slideshow } from '@/components/slides/slideshow';
import { Button } from '@/components/ui/button';
import { type DriveItem, formatBytes, formatDate } from '@/lib/drive';
import { type PresentationJSON, slideNumber } from '@/lib/slides/model';
import { themeByKey } from '@/lib/slides/themes';
import { Head, Link } from '@inertiajs/react';
import { ChevronRight, Download, MonitorPlay } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type Item = Pick<DriveItem, 'id' | 'name' | 'type' | 'mime_type' | 'size' | 'updated_at'>;

interface Props {
    token: string;
    root: { id: string; name: string };
    item: Item & { owner: string };
    path: { id: string; name: string }[];
    children?: Item[];
    html?: string;
    presentation?: PresentationJSON;
}

const href = (token: string, root: string, id: string) => (id === root ? route('public.show', token) : route('public.item', [token, id]));

/** A shared item for anyone with the link: read-only, no account needed. */
export default function PublicShow({ token, root, item, path, children, html, presentation }: Props) {
    const [presenting, setPresenting] = useState(false);
    const raw = (inline: boolean) => route('public.raw', { token, item: item.id, ...(inline ? { inline: 1 } : {}) });
    const mime = item.mime_type ?? '';
    const download =
        item.type === 'file'
            ? raw(false)
            : item.type === 'spreadsheet' || item.type === 'document'
              ? route('public.export', item.id === root.id ? { token } : { token, item: item.id })
              : null;

    if (presenting && presentation) {
        return (
            <Slideshow
                slides={presentation.slides}
                theme={themeByKey(presentation.theme)}
                start={presentation.slides[0]?.id ?? ''}
                presenter={false}
                title={item.name}
                onExit={() => setPresenting(false)}
                numberOf={(id) =>
                    slideNumber(
                        presentation,
                        presentation.slides.findIndex((slide) => slide.id === id),
                    )
                }
            />
        );
    }

    return (
        <div className="bg-muted/40 flex min-h-svh flex-col">
            <Head title={item.name} />
            <header className="bg-background flex items-center gap-3 border-b px-4 py-3">
                <ItemIcon item={item} className="size-6" />
                <div className="min-w-0 flex-1">
                    <h1 className="truncate font-medium">{item.name}</h1>
                    <p className="text-muted-foreground truncate text-xs">
                        Shared by {item.owner} · {formatDate(item.updated_at)}
                    </p>
                </div>
                {presentation && (
                    <Button variant="outline" onClick={() => setPresenting(true)}>
                        <MonitorPlay /> Present
                    </Button>
                )}
                {download && (
                    <Button asChild>
                        <a href={download}>
                            <Download /> Download
                        </a>
                    </Button>
                )}
            </header>

            {(path.length > 0 || item.id !== root.id) && (
                <nav className="text-muted-foreground flex items-center gap-1 px-4 py-2 text-sm" aria-label="Folders">
                    <Link className="hover:text-foreground" href={route('public.show', token)}>
                        {root.name}
                    </Link>
                    {path.map((folder) => (
                        <span key={folder.id} className="flex items-center gap-1">
                            <ChevronRight className="size-3.5" />
                            <Link className="hover:text-foreground" href={href(token, root.id, folder.id)}>
                                {folder.name}
                            </Link>
                        </span>
                    ))}
                    <ChevronRight className="size-3.5" />
                    <span className="text-foreground">{item.name}</span>
                </nav>
            )}

            <main className="flex flex-1 flex-col p-4">
                {children && (
                    <ul className="bg-background mx-auto w-full max-w-4xl divide-y rounded-xl border">
                        {children.length === 0 && <li className="text-muted-foreground p-6 text-center text-sm">This folder is empty.</li>}
                        {children.map((child) => (
                            <li key={child.id}>
                                <Link
                                    href={route('public.item', [token, child.id])}
                                    className="hover:bg-muted/60 flex items-center gap-3 px-4 py-2.5 text-sm"
                                >
                                    <ItemIcon item={child} />
                                    <span className="min-w-0 flex-1 truncate">{child.name}</span>
                                    <span className="text-muted-foreground hidden w-32 sm:block">{formatDate(child.updated_at)}</span>
                                    <span className="text-muted-foreground hidden w-20 text-right sm:block">
                                        {child.type === 'folder' ? '—' : formatBytes(child.size)}
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
                {html !== undefined && <Page html={html} />}
                {presentation && (
                    <ol className="mx-auto w-full max-w-4xl space-y-6">
                        {presentation.slides
                            .filter((slide) => !slide.hidden)
                            .map((slide) => (
                                <li key={slide.id} className="shadow-sm">
                                    <ResponsiveSlide slide={slide} presentation={presentation} />
                                </li>
                            ))}
                    </ol>
                )}
                {item.type === 'file' && (
                    <div className="flex flex-1 items-center justify-center">
                        {/^image\//.test(mime) ? (
                            <img src={raw(true)} alt={item.name} className="max-h-[80svh] max-w-full rounded-lg shadow" />
                        ) : mime === 'application/pdf' ? (
                            <iframe src={raw(true)} title={item.name} className="h-[80svh] w-full max-w-5xl rounded-lg border bg-white" />
                        ) : /^video\//.test(mime) ? (
                            <video src={raw(true)} controls className="max-h-[80svh] max-w-full rounded-lg" />
                        ) : /^audio\//.test(mime) ? (
                            <audio src={raw(true)} controls />
                        ) : (
                            <div className="text-muted-foreground flex flex-col items-center gap-3 text-sm">
                                <ItemIcon item={item} className="size-16" />
                                {formatBytes(item.size)} · No preview available
                            </div>
                        )}
                    </div>
                )}
            </main>
            <footer className="text-muted-foreground px-4 py-3 text-center text-xs">Shared with MegaWerk</footer>
        </div>
    );
}

/** A document or spreadsheet's HTML, in a frame that runs nothing. */
function Page({ html }: { html: string }) {
    return (
        <iframe sandbox="" srcDoc={html} title="Content" className="bg-background mx-auto min-h-[80svh] w-full max-w-5xl flex-1 rounded-xl border" />
    );
}

function ResponsiveSlide({ slide, presentation }: { slide: PresentationJSON['slides'][number]; presentation: PresentationJSON }) {
    const box = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(800);
    useEffect(() => {
        const element = box.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setWidth(element.clientWidth));
        observer.observe(element);
        setWidth(element.clientWidth);
        return () => observer.disconnect();
    }, []);
    return (
        <div ref={box}>
            <SlideView
                slide={slide}
                theme={themeByKey(presentation.theme)}
                width={width}
                number={slideNumber(
                    presentation,
                    presentation.slides.findIndex((each) => each.id === slide.id),
                )}
            />
        </div>
    );
}
