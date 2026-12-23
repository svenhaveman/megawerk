import { SlideView } from '@/components/slides/slide-view';
import { type SlideJSON } from '@/lib/slides/model';
import { type Theme } from '@/lib/slides/themes';
import { cn } from '@/lib/utils';
import { EyeOff, MessageSquareText } from 'lucide-react';
import { type DragEvent, type MouseEvent, useEffect, useRef, useState } from 'react';

interface Props {
    slides: SlideJSON[];
    theme: Theme;
    current: string;
    selected: string[];
    readOnly: boolean;
    /** Colours of the people on each slide. */
    presence: Map<string, { name: string; color: string }[]>;
    comments: Map<string, number>;
    onSelect: (id: string, how: 'only' | 'toggle' | 'range') => void;
    onMove: (ids: string[], to: number) => void;
    onContextMenu: (event: MouseEvent, id: string) => void;
    /** Each slide's number, when slide numbers are on. */
    numberOf?: (id: string) => number | null;
}

/** The slides down the left: pick, select several, drag to reorder. */
export function Filmstrip({ slides, theme, current, selected, readOnly, presence, comments, onSelect, onMove, onContextMenu, numberOf }: Props) {
    const [dropAt, setDropAt] = useState<number | null>(null);
    const list = useRef<HTMLOListElement>(null);

    // Keep the current slide in view when moving through slides with the keyboard.
    useEffect(() => {
        list.current?.querySelector(`[data-slide="${current}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [current]);

    const over = (event: DragEvent, index: number) => {
        if (readOnly || !event.dataTransfer.types.includes('application/x-megawerk-slide')) return;
        event.preventDefault();
        const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
        setDropAt(event.clientY < rect.top + rect.height / 2 ? index : index + 1);
    };

    return (
        <ol ref={list} className="w-52 shrink-0 space-y-1 overflow-y-auto py-2 pr-2 pl-1" aria-label="Slides" onDragLeave={() => setDropAt(null)}>
            {slides.map((slide, index) => {
                const people = presence.get(slide.id) ?? [];
                return (
                    <li
                        key={slide.id}
                        data-slide={slide.id}
                        className="relative flex items-start gap-1.5"
                        draggable={!readOnly}
                        onDragStart={(event) => {
                            event.dataTransfer.setData('application/x-megawerk-slide', slide.id);
                            event.dataTransfer.effectAllowed = 'move';
                            if (!selected.includes(slide.id)) onSelect(slide.id, 'only');
                        }}
                        onDragOver={(event) => over(event, index)}
                        onDrop={(event) => {
                            event.preventDefault();
                            if (dropAt !== null) onMove(selected.includes(slide.id) || selected.length ? selected : [slide.id], dropAt);
                            setDropAt(null);
                        }}
                        onDragEnd={() => setDropAt(null)}
                    >
                        {dropAt === index && <span className="bg-primary absolute -top-1 right-0 left-6 h-0.5 rounded" />}
                        {dropAt === index + 1 && index === slides.length - 1 && (
                            <span className="bg-primary absolute right-0 -bottom-1 left-6 h-0.5 rounded" />
                        )}
                        <span className="text-muted-foreground w-5 pt-1 text-right text-xs tabular-nums">{index + 1}</span>
                        <button
                            type="button"
                            aria-label={`Slide ${index + 1}`}
                            aria-current={slide.id === current ? 'true' : undefined}
                            onClick={(event) => onSelect(slide.id, event.shiftKey ? 'range' : event.metaKey || event.ctrlKey ? 'toggle' : 'only')}
                            onContextMenu={(event) => onContextMenu(event, slide.id)}
                            className={cn(
                                'relative overflow-hidden rounded-md border-2 transition-colors',
                                slide.id === current
                                    ? 'border-primary'
                                    : selected.includes(slide.id)
                                      ? 'border-primary/50'
                                      : 'hover:border-foreground/20 border-transparent',
                            )}
                        >
                            <SlideView
                                slide={slide}
                                theme={theme}
                                width={164}
                                className={cn(slide.hidden && 'opacity-40')}
                                number={numberOf?.(slide.id)}
                            />
                            {slide.hidden && <EyeOff className="bg-background/80 absolute top-1 left-1 size-4 rounded p-0.5" aria-label="Skipped" />}
                            {(comments.get(slide.id) ?? 0) > 0 && (
                                <span className="absolute right-1 bottom-1 flex items-center gap-0.5 rounded-full bg-amber-300 px-1 text-[10px] text-amber-950">
                                    <MessageSquareText className="size-3" />
                                    {comments.get(slide.id)}
                                </span>
                            )}
                            {people.length > 0 && (
                                <span className="absolute top-1 right-1 flex -space-x-1">
                                    {people.slice(0, 3).map((person) => (
                                        <span
                                            key={person.name}
                                            title={person.name}
                                            className="size-3 rounded-full ring-1 ring-white"
                                            style={{ background: person.color }}
                                        />
                                    ))}
                                </span>
                            )}
                        </button>
                    </li>
                );
            })}
        </ol>
    );
}
