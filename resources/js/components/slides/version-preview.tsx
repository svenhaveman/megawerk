import { SlideView } from '@/components/slides/slide-view';
import { type PresentationJSON } from '@/lib/slides/model';
import { themeByKey } from '@/lib/slides/themes';

/** A version's slides, with the ones changed since the version before marked. */
export function SlidesVersionPreview({ content, previous }: { content: PresentationJSON; previous: PresentationJSON | null }) {
    const theme = themeByKey(content.theme);
    const before = new Map(previous?.slides.map((slide) => [slide.id, JSON.stringify(slide)]));
    return (
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5 p-6">
            {content.slides.map((slide, index) => {
                const change = !previous ? null : !before.has(slide.id) ? 'New' : before.get(slide.id) !== JSON.stringify(slide) ? 'Edited' : null;
                return (
                    <li key={slide.id}>
                        <SlideView slide={slide} theme={theme} width={240} className={change ? 'ring-2 ring-emerald-500' : 'ring-1 ring-black/10'} />
                        <p className="text-muted-foreground mt-1 flex justify-between text-xs">
                            <span>{index + 1}</span>
                            {change && <span className="font-medium text-emerald-700">{change}</span>}
                        </p>
                    </li>
                );
            })}
        </ol>
    );
}
