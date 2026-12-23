import { FilePreview } from '@/components/drive/file-preview';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import { formatDate } from '@/lib/drive';
import { Head, Link, router } from '@inertiajs/react';
import { Plus, Search, Sheet, Star } from 'lucide-react';
import { useState } from 'react';

interface Props {
    spreadsheets: { id: string; name: string; starred: boolean; updated_at: string; owner_name: string | null }[];
    query: string;
}

/** A tiny grid standing in for a thumbnail. */
const GridPreview = () => (
    <span className="bg-muted-foreground/15 grid size-full grid-cols-4 grid-rows-6 gap-px p-px">
        {Array.from({ length: 24 }, (_, index) => (
            <span key={index} className={index < 4 ? 'bg-emerald-100 dark:bg-emerald-900/40' : 'bg-background'} />
        ))}
    </span>
);

export default function SheetsHome({ spreadsheets, query }: Props) {
    const [search, setSearch] = useState(query);

    const searchBox = (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                router.get(route('sheets.index'), search.trim() ? { q: search.trim() } : {}, { preserveState: true });
            }}
            className="relative max-w-3xl"
        >
            <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
            <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search spreadsheets"
                className="focus-visible:bg-background dark:bg-muted h-12 rounded-full border-transparent bg-[hsl(216,45%,92%)] pl-11 text-base shadow-none focus-visible:shadow-md"
            />
        </form>
    );

    return (
        <AppLayout app="sheets" search={searchBox}>
            <Head title="Sheets" />
            <div className="flex-1 overflow-auto">
                {!query && (
                    <section className="px-4 pt-2 pb-8">
                        <div className="mx-auto max-w-5xl">
                            <h2 className="mb-4 text-base">Start a new spreadsheet</h2>
                            <button type="button" onClick={() => router.post(route('sheets.store'))} className="group w-36 text-left">
                                <span className="bg-background flex aspect-[3/4] items-center justify-center rounded-md border transition group-hover:border-emerald-600 group-focus-visible:border-emerald-600">
                                    <Plus className="size-14 text-emerald-600" strokeWidth={1.25} />
                                </span>
                                <span className="mt-2 block text-sm font-medium">Blank spreadsheet</span>
                            </button>
                        </div>
                    </section>
                )}

                <section className="bg-background min-h-full rounded-t-2xl px-4 py-6">
                    <div className="mx-auto max-w-5xl">
                        <h2 className="mb-4 text-base font-medium">{query ? `Results for “${query}”` : 'Recent spreadsheets'}</h2>
                        {spreadsheets.length === 0 ? (
                            <p className="text-muted-foreground py-16 text-center">
                                {query ? 'No spreadsheets match your search.' : 'Spreadsheets you create will show up here.'}
                            </p>
                        ) : (
                            <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
                                {spreadsheets.map((spreadsheet) => (
                                    <li key={spreadsheet.id}>
                                        <Link
                                            href={route('sheets.show', spreadsheet.id)}
                                            className="block overflow-hidden rounded-lg border transition hover:border-emerald-600 focus-visible:border-emerald-600"
                                        >
                                            <FilePreview
                                                item={{ ...spreadsheet, type: 'spreadsheet', mime_type: null }}
                                                className="bg-background h-36 border-b"
                                                fallback={<GridPreview />}
                                            />
                                            <span className="block p-3">
                                                <span className="block truncate text-sm font-medium">{spreadsheet.name}</span>
                                                <span className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
                                                    <Sheet className="size-3.5 text-emerald-600" />
                                                    {formatDate(spreadsheet.updated_at)}
                                                    {spreadsheet.owner_name && <span className="truncate">· {spreadsheet.owner_name}</span>}
                                                    {spreadsheet.starred && <Star className="ml-auto size-3.5 fill-current" />}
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
