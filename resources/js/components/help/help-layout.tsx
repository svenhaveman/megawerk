import AppLogo from '@/components/app-logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { Search } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

export interface HelpPage {
    slug: string;
    title: string;
    description: string;
    section: string;
    order: number;
    headings: { id: string; text: string; level: number }[];
}

/** The help pages' frame: MegaWerk's header, the contents (searchable) on the left, the page in the middle. */
export function HelpLayout({ pages, current, aside, children }: { pages: HelpPage[]; current?: string; aside?: ReactNode; children: ReactNode }) {
    const { auth } = usePage<SharedData>().props;
    const [query, setQuery] = useState('');
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    // Search titles, descriptions and headings; a match on a heading links straight to it.
    const results = useMemo(
        () =>
            words.length
                ? pages.flatMap((page) => {
                      const text = (value: string) => words.every((word) => value.toLowerCase().includes(word));
                      return [
                          ...(text(`${page.title} ${page.description}`)
                              ? [{ href: route('help.show', page.slug), title: page.title, under: page.section }]
                              : []),
                          ...page.headings
                              .filter((heading) => text(heading.text))
                              .map((heading) => ({ href: `${route('help.show', page.slug)}#${heading.id}`, title: heading.text, under: page.title })),
                      ];
                  })
                : [],
        [query, pages], // eslint-disable-line react-hooks/exhaustive-deps
    );
    const sections = [...new Set(pages.map((page) => page.section))];

    return (
        <div className="bg-background text-foreground min-h-svh">
            <header className="bg-background/90 sticky top-0 z-20 border-b backdrop-blur">
                <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-3">
                    <Link href={route('home')} className="flex items-center gap-2">
                        <AppLogo />
                    </Link>
                    <Link href={route('help.index')} className="text-muted-foreground hover:text-foreground text-sm font-medium">
                        Help
                    </Link>
                    <div className="ml-auto flex items-center gap-2">
                        {auth?.user ? (
                            <Button asChild className="rounded-full px-5">
                                <Link href={route('drive.index')}>Open MegaWerk</Link>
                            </Button>
                        ) : (
                            <>
                                <Button variant="ghost" asChild>
                                    <Link href={route('login')}>Log in</Link>
                                </Button>
                                <Button asChild className="rounded-full px-5">
                                    <Link href={route('register')}>Start free</Link>
                                </Button>
                            </>
                        )}
                    </div>
                </div>
            </header>
            <div className="mx-auto flex max-w-7xl gap-10 px-6 py-8">
                <nav className="hidden w-60 shrink-0 lg:block" aria-label="Help contents">
                    <div className="sticky top-20 max-h-[calc(100svh-6rem)] space-y-5 overflow-y-auto pb-8">
                        <div className="relative">
                            <Search className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
                            <Input
                                aria-label="Search help"
                                placeholder="Search help"
                                className="pl-8"
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                            />
                        </div>
                        {words.length ? (
                            <ul className="space-y-1 text-sm" aria-label="Search results">
                                {results.length === 0 && <li className="text-muted-foreground">Nothing found.</li>}
                                {results.slice(0, 30).map((result) => (
                                    <li key={result.href}>
                                        <Link href={result.href} className="hover:bg-muted block rounded-md px-2 py-1">
                                            <span className="block">{result.title}</span>
                                            <span className="text-muted-foreground block text-xs">{result.under}</span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            sections.map((section) => (
                                <section key={section}>
                                    <p className="text-muted-foreground mb-1 px-2 text-xs font-medium tracking-wide uppercase">{section}</p>
                                    <ul className="space-y-0.5 text-sm">
                                        {pages
                                            .filter((page) => page.section === section)
                                            .map((page) => (
                                                <li key={page.slug}>
                                                    <Link
                                                        href={route('help.show', page.slug)}
                                                        aria-current={current === page.slug ? 'page' : undefined}
                                                        className={cn(
                                                            'block rounded-md px-2 py-1',
                                                            current === page.slug ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-muted',
                                                        )}
                                                    >
                                                        {page.title}
                                                    </Link>
                                                </li>
                                            ))}
                                    </ul>
                                </section>
                            ))
                        )}
                    </div>
                </nav>
                <main className="min-w-0 flex-1">{children}</main>
                {aside}
            </div>
        </div>
    );
}
