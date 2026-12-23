import { type HelpPage, HelpLayout } from '@/components/help/help-layout';
import { Head, Link } from '@inertiajs/react';

/** One help page: the article, and on wide screens what's on it. */
export default function HelpShow({ page, pages }: { page: HelpPage & { html: string }; pages: HelpPage[] }) {
    const index = pages.findIndex((each) => each.slug === page.slug);
    const next = pages[index + 1];
    const contents = page.headings.filter((heading) => heading.level === 2);

    return (
        <HelpLayout
            pages={pages}
            current={page.slug}
            aside={
                contents.length > 1 && (
                    <nav className="hidden w-52 shrink-0 xl:block" aria-label="On this page">
                        <div className="sticky top-20 space-y-1 text-sm">
                            <p className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">On this page</p>
                            {contents.map((heading) => (
                                <a key={heading.id} href={`#${heading.id}`} className="text-muted-foreground hover:text-foreground block py-0.5">
                                    {heading.text}
                                </a>
                            ))}
                        </div>
                    </nav>
                )
            }
        >
            <Head title={`${page.title} - Help`}>
                <meta name="description" content={page.description} />
            </Head>
            <p className="text-muted-foreground text-sm">{page.section}</p>
            <h1 className="mt-1 text-3xl font-normal">{page.title}</h1>
            {page.description && <p className="text-muted-foreground mt-2 text-lg">{page.description}</p>}
            {/* Our own Markdown, rendered on the server with raw HTML stripped. */}
            <article className="help-prose mt-8" dangerouslySetInnerHTML={{ __html: page.html }} />
            {next && (
                <Link href={route('help.show', next.slug)} className="hover:bg-muted/40 mt-12 block rounded-xl border p-4">
                    <span className="text-muted-foreground block text-xs">Next</span>
                    <span className="font-medium">{next.title}</span>
                </Link>
            )}
        </HelpLayout>
    );
}
