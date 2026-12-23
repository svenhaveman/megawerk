import { SlideView, textHtml } from '@/components/slides/slide-view';
import { Button } from '@/components/ui/button';
import { SLIDE_H, SLIDE_W, type SlideJSON } from '@/lib/slides/model';
import { type Theme } from '@/lib/slides/themes';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight, MonitorSpeaker, RotateCcw, X } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface Props {
    slides: SlideJSON[];
    theme: Theme;
    /** The slide to start on. */
    start: string;
    /** Open the presenter view (notes, next slide, timer) in its own window. */
    presenter: boolean;
    title: string;
    onExit: (at: string) => void;
    /** Each slide's number, when slide numbers are on. */
    numberOf?: (id: string) => number | null;
}

const useWindowSize = (view: Window) => {
    const [size, setSize] = useState({ width: view.innerWidth, height: view.innerHeight });
    useEffect(() => {
        const update = () => setSize({ width: view.innerWidth, height: view.innerHeight });
        view.addEventListener('resize', update);
        return () => view.removeEventListener('resize', update);
    }, [view]);
    return size;
};

const fit = (width: number, height: number) => Math.min(width, (height * SLIDE_W) / SLIDE_H);

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Presenting: full screen, one slide at a time, skipped slides left out. */
export function Slideshow({ slides, theme, start, presenter, title, onExit, numberOf }: Props) {
    const shown = slides.filter((slide) => !slide.hidden || slide.id === start);
    const [index, setIndex] = useState(() =>
        Math.max(
            0,
            shown.findIndex((slide) => slide.id === start),
        ),
    );
    const [blank, setBlank] = useState<'black' | 'white' | null>(null);
    const [typed, setTyped] = useState('');
    const [popup, setPopup] = useState<Window | null>(null);
    const root = useRef<HTMLDivElement>(null);
    const size = useWindowSize(window);
    const current = shown[Math.min(index, shown.length - 1)];
    const exit = useCallback(() => onExit(current?.id ?? start), [onExit, current, start]);

    const go = useCallback(
        (to: number) => {
            setBlank(null);
            setIndex(Math.max(0, Math.min(shown.length - 1, to)));
        },
        [shown.length],
    );

    const openPresenter = useCallback(() => {
        const view = window.open('', 'megawerk-presenter', 'width=1100,height=700');
        if (!view) return;
        view.document.title = `Presenter view – ${title}`;
        view.document.head.innerHTML = '';
        document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => view.document.head.appendChild(node.cloneNode(true)));
        view.document.body.innerHTML = '';
        view.document.body.className = document.body.className;
        view.addEventListener('pagehide', () => setPopup(null));
        setPopup(view);
    }, [title]);

    useEffect(() => {
        root.current?.requestFullscreen?.().catch(() => {});
        if (presenter) openPresenter();
        const left = () => !document.fullscreenElement && exit();
        // Leaving full screen (Esc) ends the slideshow, once it got there.
        const watch = window.setTimeout(() => document.addEventListener('fullscreenchange', left), 500);
        return () => {
            window.clearTimeout(watch);
            document.removeEventListener('fullscreenchange', left);
            if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => () => popup?.close(), [popup]);

    useEffect(() => {
        const keydown = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const key = event.key;
            if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'n', 'N'].includes(key) || (key === 'Enter' && !typed)) go(index + 1);
            else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(key)) go(index - 1);
            else if (key === 'Home') go(0);
            else if (key === 'End') go(shown.length - 1);
            else if (key === 'Enter' && typed) {
                go(Number(typed) - 1);
                setTyped('');
            } else if (/^\d$/.test(key)) setTyped((value) => value + key);
            else if (key === 'b' || key === '.') setBlank((value) => (value === 'black' ? null : 'black'));
            else if (key === 'w' || key === ',') setBlank((value) => (value === 'white' ? null : 'white'));
            else if (key === 's' || key === 'S') openPresenter();
            else if (key === 'Escape') exit();
            else return;
            event.preventDefault();
        };
        window.addEventListener('keydown', keydown);
        popup?.addEventListener('keydown', keydown);
        return () => {
            window.removeEventListener('keydown', keydown);
            popup?.removeEventListener('keydown', keydown);
        };
    }, [index, typed, shown.length, go, exit, openPresenter, popup]);

    if (!current) return null;
    const width = fit(size.width, size.height);
    const animation =
        current.transition === 'fade'
            ? 'animate-in fade-in duration-500'
            : current.transition === 'slide'
              ? 'animate-in slide-in-from-right duration-500'
              : '';

    return (
        <div
            ref={root}
            className="group fixed inset-0 z-50 flex items-center justify-center bg-black select-none"
            role="dialog"
            aria-label="Slideshow"
            onClick={(event) => {
                if ((event.target as HTMLElement).closest('a, button')) return;
                go(index + 1);
            }}
        >
            {blank ? (
                <div className={cn('absolute inset-0', blank === 'white' ? 'bg-white' : 'bg-black')} />
            ) : (
                <div key={current.id} className={animation}>
                    <SlideView slide={current} theme={theme} width={width} number={numberOf?.(current.id)} />
                </div>
            )}
            <div className="absolute bottom-4 left-4 flex items-center gap-1 rounded-lg bg-neutral-900/90 p-1 text-sm text-white opacity-0 shadow transition-opacity group-hover:opacity-100">
                <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-white hover:bg-white/10 hover:text-white"
                    aria-label="Previous slide"
                    onClick={() => go(index - 1)}
                >
                    <ChevronLeft />
                </Button>
                <span className="px-1 tabular-nums">
                    {index + 1} / {shown.length}
                </span>
                <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-white hover:bg-white/10 hover:text-white"
                    aria-label="Next slide"
                    onClick={() => go(index + 1)}
                >
                    <ChevronRight />
                </Button>
                <Button variant="ghost" size="sm" className="text-white hover:bg-white/10 hover:text-white" onClick={openPresenter}>
                    <MonitorSpeaker /> Presenter view
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-white hover:bg-white/10 hover:text-white"
                    aria-label="Exit slideshow"
                    onClick={exit}
                >
                    <X />
                </Button>
            </div>
            {popup &&
                createPortal(
                    <PresenterView view={popup} slides={shown} theme={theme} index={index} onGo={go} onExit={exit} numberOf={numberOf} />,
                    popup.document.body,
                )}
        </div>
    );
}

function PresenterView({
    view,
    slides,
    theme,
    index,
    onGo,
    onExit,
    numberOf,
}: {
    view: Window;
    slides: SlideJSON[];
    theme: Theme;
    index: number;
    onGo: (to: number) => void;
    onExit: () => void;
    numberOf?: (id: string) => number | null;
}) {
    const [seconds, setSeconds] = useState(0);
    const [running, setRunning] = useState(true);
    const size = useWindowSize(view);
    const current = slides[index];
    const next = slides[index + 1];

    useEffect(() => {
        if (!running) return;
        const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
        return () => window.clearInterval(timer);
    }, [running]);

    const panel = (label: string, body: ReactNode) => (
        <section className="flex min-h-0 flex-col gap-2">
            <h2 className="text-xs font-medium tracking-wide text-neutral-400 uppercase">{label}</h2>
            {body}
        </section>
    );
    const main = Math.min(size.width * 0.58, (size.height - 120) * (SLIDE_W / SLIDE_H));

    return (
        <div className="flex h-svh flex-col gap-4 bg-neutral-900 p-4 text-white">
            <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => onGo(index - 1)}>
                    <ChevronLeft /> Previous
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onGo(index + 1)}>
                    Next <ChevronRight />
                </Button>
                <span className="ml-2 tabular-nums">
                    Slide {index + 1} of {slides.length}
                </span>
                <span className="ml-auto font-mono text-2xl tabular-nums">{clock(seconds)}</span>
                <Button
                    variant="ghost"
                    size="sm"
                    className="text-white hover:bg-white/10 hover:text-white"
                    onClick={() => setRunning((value) => !value)}
                >
                    {running ? 'Pause' : 'Resume'}
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-white hover:bg-white/10 hover:text-white"
                    aria-label="Reset timer"
                    onClick={() => setSeconds(0)}
                >
                    <RotateCcw />
                </Button>
                <Button variant="destructive" size="sm" onClick={onExit}>
                    End slideshow
                </Button>
            </div>
            <div className="flex min-h-0 flex-1 gap-4">
                {panel('Current slide', <SlideView slide={current} theme={theme} width={main} className="rounded" number={numberOf?.(current.id)} />)}
                <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
                    {panel(
                        'Next',
                        next ? (
                            <SlideView slide={next} theme={theme} width={Math.min(320, size.width * 0.3)} className="rounded" />
                        ) : (
                            <p className="text-neutral-400">End of slideshow</p>
                        ),
                    )}
                    {panel(
                        'Speaker notes',
                        <div className="slide-text min-h-0 flex-1 overflow-y-auto rounded bg-neutral-800 p-3 text-lg leading-relaxed">
                            {current.notes ? (
                                <div dangerouslySetInnerHTML={{ __html: textHtml(current.notes) }} />
                            ) : (
                                <p className="text-neutral-500">No notes for this slide.</p>
                            )}
                        </div>,
                    )}
                </div>
            </div>
        </div>
    );
}
