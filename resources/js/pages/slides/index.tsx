import { FilePreview } from '@/components/drive/file-preview';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import { formatDate } from '@/lib/drive';
import { Head, Link, router } from '@inertiajs/react';
import { Plus, Presentation, Search, Star } from 'lucide-react';
import { useState } from 'react';

interface Props {
    presentations: {
        id: string;
        name: string;
        starred: boolean;
        updated_at: string;
        owner_name: string | null;
    }[];
    query: string;
}

export default function SlidesHome({ presentations, query }: Props) {
    const [search, setSearch] = useState(query);

    const searchBox = (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                router.get(route('slides.index'), search.trim() ? { q: search.trim() } : {}, { preserveState: true });
            }}
            className="relative max-w-3xl"
        >
            <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
            <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search presentations"
                className="focus-visible:bg-background dark:bg-muted h-12 rounded-full border-transparent bg-[hsl(216,45%,92%)] pl-11 text-base shadow-none focus-visible:shadow-md"
            />
        </form>
    );

    return (
        <AppLayout app="slides" search={searchBox}>
            <Head title="Slides" />
            <div className="flex-1 overflow-auto">
                {!query && (
                    <section className="px-4 pt-2 pb-8">
                        <div className="mx-auto max-w-5xl">
                            <h2 className="mb-4 text-base">Start a new presentation</h2>
                            <button type="button" onClick={() => router.post(route('slides.store'))} className="group w-48 text-left">
                                <span className="bg-background flex aspect-video items-center justify-center rounded-md border transition group-hover:border-orange-500 group-focus-visible:border-orange-500">
                                    <Plus className="size-14 text-orange-500" strokeWidth={1.25} />
                                </span>
                                <span className="mt-2 block text-sm font-medium">Blank presentation</span>
                            </button>
                        </div>
                    </section>
                )}

                <section className="bg-background min-h-full rounded-t-2xl px-4 py-6">
                    <div className="mx-auto max-w-5xl">
                        <h2 className="mb-4 text-base font-medium">{query ? `Results for “${query}”` : 'Recent presentations'}</h2>
                        {presentations.length === 0 ? (
                            <p className="text-muted-foreground py-16 text-center">
                                {query ? 'No presentations match your search.' : 'Presentations you create will show up here.'}
                            </p>
                        ) : (
                            <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
                                {presentations.map((presentation) => (
                                    <li key={presentation.id}>
                                        <Link
                                            href={route('slides.show', presentation.id)}
                                            className="block overflow-hidden rounded-lg border transition hover:border-orange-500 focus-visible:border-orange-500"
                                        >
                                            <FilePreview
                                                item={{ ...presentation, type: 'presentation', mime_type: null }}
                                                className="bg-muted aspect-video border-b"
                                                fallback={<Presentation className="size-10 text-orange-500/60" strokeWidth={1.25} />}
                                            />
                                            <span className="block p-3">
                                                <span className="block truncate text-sm font-medium">{presentation.name}</span>
                                                <span className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
                                                    <Presentation className="size-3.5 text-orange-500" />
                                                    {formatDate(presentation.updated_at)}
                                                    {presentation.owner_name && <span className="truncate">· {presentation.owner_name}</span>}
                                                    {presentation.starred && <Star className="ml-auto size-3.5 fill-current" />}
                                                </span>
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </section>
            </div>
        </AppLayout>
    );
}
