import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import PlatformLayout from '@/layouts/platform/layout';
import { formatBytes } from '@/lib/drive';
import { ago, formatDay } from '@/lib/platform';
import { Head, Link, router } from '@inertiajs/react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type SortKey = 'name' | 'created_at' | 'members' | 'storage' | 'last_active_at';

interface Row {
    id: number;
    name: string;
    owner: { name: string; email: string } | null;
    created_at: string;
    members: number;
    mail_domain: string | null;
    storage: number;
    last_active_at: string | null;
}

interface Props {
    organizations: Row[];
    total: number;
    page: number;
    pages: number;
    filters: { q: string; sort: SortKey; direction: 'asc' | 'desc' };
}

const columns: { key: SortKey; title: string; numeric?: boolean }[] = [
    { key: 'name', title: 'Organization' },
    { key: 'members', title: 'People', numeric: true },
    { key: 'storage', title: 'Storage', numeric: true },
    { key: 'created_at', title: 'Signed up' },
    { key: 'last_active_at', title: 'Last active' },
];

/** Platform console → Organizations: everyone who signed up, searchable and sortable. */
export default function Organizations({ organizations, total, page, pages, filters }: Props) {
    const [search, setSearch] = useState(filters.q);
    const visit = (changes: Partial<Props['filters']> & { page?: number }) =>
        router.get(
            route('platform.organizations.index'),
            { ...filters, page: 1, ...changes },
            { preserveState: true, preserveScroll: true, replace: true },
        );

    // Search as you type, once typing pauses.
    const first = useRef(true);
    useEffect(() => {
        if (first.current) return void (first.current = false);
        const timer = window.setTimeout(() => visit({ q: search }), 300);
        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [search]);

    const sortBy = (key: SortKey) =>
        visit({ sort: key, direction: filters.sort === key ? (filters.direction === 'asc' ? 'desc' : 'asc') : key === 'name' ? 'asc' : 'desc' });

    return (
        <AppLayout>
            <Head title="Organizations" />
            <PlatformLayout>
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="relative w-full max-w-sm">
                            <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                            <Input
                                type="search"
                                className="pl-9"
                                placeholder="Search by name, owner or mail domain"
                                aria-label="Search organizations"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                            />
                        </div>
                        <p className="text-muted-foreground text-sm">
                            {total.toLocaleString()} {total === 1 ? 'organization' : 'organizations'}
                        </p>
                    </div>

                    {organizations.length === 0 ? (
                        <p className="text-muted-foreground rounded-xl border p-6 text-center text-sm">
                            {filters.q ? 'No organization matches your search.' : 'No organization has signed up yet.'}
                        </p>
                    ) : (
                        <div className="overflow-x-auto rounded-xl border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
                                    <tr>
                                        {columns.map((column) => (
                                            <th
                                                key={column.key}
                                                className={column.numeric ? 'px-3 py-2 text-right font-medium' : 'px-3 py-2 font-medium'}
                                                aria-sort={
                                                    filters.sort === column.key
                                                        ? filters.direction === 'asc'
                                                            ? 'ascending'
                                                            : 'descending'
                                                        : undefined
                                                }
                                            >
                                                <button
                                                    type="button"
                                                    className="hover:text-foreground inline-flex items-center gap-1"
                                                    onClick={() => sortBy(column.key)}
                                                >
                                                    {column.title}
                                                    {filters.sort === column.key &&
                                                        (filters.direction === 'asc' ? (
                                                            <ArrowUp className="size-3" />
                                                        ) : (
                                                            <ArrowDown className="size-3" />
                                                        ))}
                                                </button>
                                            </th>
                                        ))}
                                        <th className="px-3 py-2 font-medium">Mail domain</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {organizations.map((organization) => (
                                        <tr key={organization.id} className="hover:bg-muted/30">
                                            <td className="px-3 py-2">
                                                <Link
                                                    href={route('platform.organizations.show', organization.id)}
                                                    className="font-medium hover:underline"
                                                    prefetch
                                                >
                                                    {organization.name}
                                                </Link>
                                                {organization.owner && (
                                                    <span className="text-muted-foreground block text-xs">
                                                        {organization.owner.name} · {organization.owner.email}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-3 py-2 text-right tabular-nums">{organization.members}</td>
                                            <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                                                {formatBytes(organization.storage)}
                                            </td>
                                            <td className="px-3 py-2 whitespace-nowrap">{formatDay(organization.created_at)}</td>
                                            <td className="px-3 py-2 whitespace-nowrap" title={organization.last_active_at ?? undefined}>
                                                {ago(organization.last_active_at)}
                                            </td>
                                            <td className="text-muted-foreground px-3 py-2">{organization.mail_domain ?? '—'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {pages > 1 && (
                        <nav className="flex items-center justify-end gap-2 text-sm" aria-label="Pages">
                            <span className="text-muted-foreground">
                                Page {page} of {pages}
                            </span>
                            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => visit({ page: page - 1 })}>
                                Previous
                            </Button>
                            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => visit({ page: page + 1 })}>
                                Next
                            </Button>
                        </nav>
                    )}
                </div>
            </PlatformLayout>
        </AppLayout>
    );
}
