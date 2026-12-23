import { type HelpPage, HelpLayout } from '@/components/help/help-layout';
import { Head, Link } from '@inertiajs/react';

/** /help: every page, by section. */
export default function HelpIndex({ pages }: { pages: HelpPage[] }) {
    const sections = [...new Set(pages.map((page) => page.section))];

    return (
        <HelpLayout pages={pages}>
            <Head title="Help">
                <meta
                    name="description"
                    content="How MegaWerk works: Drive, Docs, Sheets, Slides, Mail, Calendar, Meet, Contacts and Tasks, your settings and the Admin console."
                />
            </Head>
            <h1 className="text-3xl font-normal">How can we help?</h1>
            <p className="text-muted-foreground mt-2 max-w-2xl">
                Everything about MegaWerk: the apps, your own settings, and the Admin console for the people who run an organization.
            </p>
            {sections.map((section) => (
                <section key={section} className="mt-10">
                    <h2 className="mb-3 text-lg font-medium">{section}</h2>
                    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {pages
                            .filter((page) => page.section === section)
                            .map((page) => (
                                <li key={page.slug}>
                                    <Link
                                        href={route('help.show', page.slug)}
                                        className="hover:border-primary/50 hover:bg-muted/40 block h-full rounded-xl border p-4 transition"
                                    >
                                        <span className="block font-medium">{page.title}</span>
                                        <span className="text-muted-foreground mt-1 block text-sm">{page.description}</span>
                                    </Link>
                                </li>
                            ))}
                    </ul>
                </section>
            ))}
        </HelpLayout>
    );
}
