import { FilePreview } from '@/components/drive/file-preview';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import { formatDate } from '@/lib/drive';
import { Head, Link, router } from '@inertiajs/react';
import { FileText, Plus, Search, Star } from 'lucide-react';
import { useState } from 'react';

interface Props {
    documents: { id: string; name: string; starred: boolean; updated_at: string }[];
    templates: { key: string; name: string }[];
    query: string;
}

function TemplateCard({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <button type="button" onClick={onClick} className="group w-36 shrink-0 text-left">
            <span className="bg-background group-hover:border-primary group-focus-visible:border-primary flex aspect-[3/4] items-center justify-center rounded-md border transition">
                {children}
            </span>
            <span className="mt-2 block truncate text-sm font-medium">{label}</span>
        </button>
    );
}

/** A miniature page with grey lines, standing in for a template thumbnail. */
const PagePreview = ({ heading }: { heading: string }) => (
    <span className="flex size-full flex-col gap-1.5 p-4 text-left">
        <span className="truncate text-[9px] font-medium">{heading}</span>
        {[90, 70, 85, 40, 75, 60].map((width, index) => (
            <span key={index} className="bg-muted-foreground/20 h-1 rounded-full" style={{ width: `${width}%` }} />
        ))}
    </span>
);

export default function DocsHome({ documents, templates, query }: Props) {
    const [search, setSearch] = useState(query);
    const create = (template?: string) => router.post(route('docs.store'), template ? { template } : {});

    const searchBox = (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                router.get(route('docs.index'), search.trim() ? { q: search.trim() } : {}, { preserveState: true });
            }}
            className="relative max-w-3xl"
        >
            <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
            <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search documents"
                className="focus-visible:bg-background dark:bg-muted h-12 rounded-full border-transparent bg-[hsl(216,45%,92%)] pl-11 text-base shadow-none focus-visible:shadow-md"
            />
        </form>
    );

    return (
        <AppLayout app="docs" search={searchBox}>
            <Head title="Docs" />
            <div className="flex-1 overflow-auto">
                {!query && (
                    <section className="px-4 pt-2 pb-8">
                        <div className="mx-auto max-w-5xl">
                            <h2 className="mb-4 text-base">Start a new document</h2>
                            <div className="flex gap-5 overflow-x-auto pb-2">
                                <TemplateCard label="Blank document" onClick={() => create()}>
                                    <Plus className="text-primary size-14" strokeWidth={1.25} />
                                </TemplateCard>
                                {templates.map((template) => (
                                    <TemplateCard key={template.key} label={template.name} onClick={() => create(template.key)}>
                                        <PagePreview heading={template.name} />
                                    </TemplateCard>
                                ))}
                            </div>
                        </div>
                    </section>
                )}

                <section className="bg-background min-h-full rounded-t-2xl px-4 py-6">
                    <div className="mx-auto max-w-5xl">
                        <h2 className="mb-4 text-base font-medium">{query ? `Results for “${query}”` : 'Recent documents'}</h2>
                        {documents.length === 0 ? (
                            <p className="text-muted-foreground py-16 text-center">
                                {query ? 'No documents match your search.' : 'Documents you create will show up here.'}
                            </p>
                        ) : (
                            <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
                                {documents.map((document) => (
                                    <li key={document.id}>
                                        <Link
                                            href={route('docs.show', document.id)}
                                            className="hover:border-primary focus-visible:border-primary block overflow-hidden rounded-lg border transition"
                                        >
                                            <FilePreview
                                                item={{ ...document, type: 'document', mime_type: null }}
                                                className="bg-muted/40 h-36 border-b"
                                                fallback={<PagePreview heading={document.name} />}
                                            />
                                            <span className="block p-3">
                                                <span className="block truncate text-sm font-medium">{document.name}</span>
                                                <span className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
                                                    <FileText className="size-3.5 text-blue-600" />
                                                    {formatDate(document.updated_at)}
                                                    {document.starred && <Star className="ml-auto size-3.5 fill-current" />}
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
