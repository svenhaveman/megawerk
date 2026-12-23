import { AppIcon } from '@/components/app-icon';
import { ItemIcon } from '@/components/drive/item-icon';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import { appByKey, type AppKey } from '@/lib/apps';
import { type DriveItem } from '@/lib/drive';
import { dueLabel } from '@/lib/tasks';
import { Head, Link, router } from '@inertiajs/react';
import { CalendarDays, Circle, CircleCheck, Repeat, Search, UserRound } from 'lucide-react';
import { type ReactNode, useState } from 'react';

interface Result {
    id: string;
    title: string;
    subtitle?: string | null;
    excerpt?: string | null;
    url: string;
    when?: string | null;
    // Drive
    type?: DriveItem['type'];
    mime_type?: string | null;
    // Calendar
    all_day?: boolean;
    recurring?: boolean;
    // Tasks
    done?: boolean;
    due?: string | null;
}

type Results = Partial<Record<'drive' | 'mail' | 'calendar' | 'contacts' | 'tasks', Result[]>>;

const SECTIONS: { key: keyof Results; app: AppKey; more?: (query: string) => string }[] = [
    { key: 'drive', app: 'drive', more: (q) => route('drive.search', { q }) },
    { key: 'mail', app: 'mail', more: (q) => route('mail.index', { folder: 'all', q }) },
    { key: 'calendar', app: 'calendar' },
    { key: 'contacts', app: 'contacts' },
    { key: 'tasks', app: 'tasks' },
];

/** The words that matched, in bold. */
function Highlight({ text, query }: { text: string; query: string }) {
    const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
    if (at < 0) return <>{text}</>;
    return (
        <>
            {text.slice(0, at)}
            <mark className="bg-transparent font-semibold text-inherit">{text.slice(at, at + query.length)}</mark>
            {text.slice(at + query.length)}
        </>
    );
}

const dateOf = (iso: string, allDay = false) =>
    new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', ...(allDay ? { timeZone: 'UTC' } : {}) });

/** Search everything: files and documents, mail, calendar, contacts and tasks, in one place. */
export default function SearchPage({ query, results }: { query: string; results: Results }) {
    const [value, setValue] = useState(query);
    const total = Object.values(results).reduce((sum, each) => sum + (each?.length ?? 0), 0);

    const searchBox = (
        <form
            className="relative max-w-3xl"
            role="search"
            onSubmit={(event) => {
                event.preventDefault();
                router.get(route('search'), { q: value.trim() }, { preserveState: true });
            }}
        >
            <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
            <Input
                autoFocus
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="Search all apps"
                aria-label="Search all apps"
                className="bg-muted h-11 rounded-full pl-11"
            />
        </form>
    );

    const icon = (section: keyof Results, result: Result): ReactNode => {
        if (section === 'drive' && result.type) return <ItemIcon item={{ type: result.type, mime_type: result.mime_type ?? null }} />;
        if (section === 'calendar') return <CalendarDays className="size-5 text-sky-600" />;
        if (section === 'contacts') return <UserRound className="size-5 text-indigo-600" />;
        if (section === 'tasks')
            return result.done ? <CircleCheck className="text-primary size-5" /> : <Circle className="text-muted-foreground size-5" />;
        return <AppIcon app={appByKey('mail')} className="size-5" />;
    };

    return (
        <AppLayout search={searchBox}>
            <Head title={query ? `${query} - Search` : 'Search'} />
            <main className="bg-background mx-4 mb-4 flex-1 rounded-2xl p-6">
                <div className="mx-auto max-w-3xl">
                    {!query ? (
                        <p className="text-muted-foreground py-12 text-center">Search your files, documents, mail, calendar, contacts and tasks.</p>
                    ) : query.length < 2 ? (
                        <p className="text-muted-foreground py-12 text-center">Type at least two characters.</p>
                    ) : total === 0 ? (
                        <p className="text-muted-foreground py-12 text-center">Nothing matches “{query}”.</p>
                    ) : (
                        <div className="space-y-8">
                            {SECTIONS.filter((section) => results[section.key]?.length).map((section) => {
                                const app = appByKey(section.app);
                                return (
                                    <section key={section.key} aria-labelledby={`results-${section.key}`}>
                                        <div className="mb-2 flex items-center gap-2">
                                            <AppIcon app={app} className="size-6" />
                                            <h2 id={`results-${section.key}`} className="flex-1 text-base font-medium">
                                                {app.name}
                                            </h2>
                                            {section.more && results[section.key]!.length >= 8 && (
                                                <Link href={section.more(query)} className="text-primary text-sm hover:underline">
                                                    See all in {app.name}
                                                </Link>
                                            )}
                                        </div>
                                        <ul className="divide-y rounded-xl border">
                                            {results[section.key]!.map((result) => (
                                                <li key={result.id}>
                                                    <a href={result.url} className="hover:bg-muted/60 flex items-start gap-3 px-4 py-3">
                                                        <span className="mt-0.5">{icon(section.key, result)}</span>
                                                        <span className="min-w-0 flex-1">
                                                            <span
                                                                className={
                                                                    result.done
                                                                        ? 'text-muted-foreground block truncate text-sm line-through'
                                                                        : 'block truncate text-sm font-medium'
                                                                }
                                                            >
                                                                <Highlight text={result.title} query={query} />
                                                            </span>
                                                            {result.subtitle && (
                                                                <span className="text-muted-foreground block truncate text-xs">
                                                                    <Highlight text={result.subtitle} query={query} />
                                                                </span>
                                                            )}
                                                            {result.excerpt && (
                                                                <span className="text-muted-foreground mt-0.5 line-clamp-2 block text-xs">
                                                                    <Highlight text={result.excerpt} query={query} />
                                                                </span>
                                                            )}
                                                        </span>
                                                        <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs">
                                                            {result.recurring && <Repeat className="size-3" aria-label="Repeats" />}
                                                            {result.due
                                                                ? dueLabel(result.due, null)
                                                                : result.when
                                                                  ? dateOf(result.when, result.all_day)
                                                                  : null}
                                                        </span>
                                                    </a>
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                );
                            })}
                        </div>
                    )}
                </div>
            </main>
        </AppLayout>
    );
}
