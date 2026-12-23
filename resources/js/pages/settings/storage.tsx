import HeadingSmall from '@/components/heading-small';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/drive';
import { type SharedData } from '@/types';
import { Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';

interface Person {
    id: number;
    name: string;
    email: string;
    used: number;
    limit: number | null;
}

interface Props {
    pool: number | null;
    used: number;
    /** The demo's limits aren't an admin's to change. */
    demo: boolean;
    perPerson: number;
    people: Person[];
}

const GB = 1024 ** 3;
const toGb = (bytes: number | null) => (bytes === null ? '' : String(Math.round((bytes / GB) * 100) / 100));
const fromGb = (value: string) => (value.trim() === '' ? null : Math.round(Number(value) * GB));

function Bar({ used, of }: { used: number; of: number | null }) {
    const share = of ? Math.min(1, used / of) : 0;
    return (
        <div className="bg-muted h-2 w-full overflow-hidden rounded-full" role="meter" aria-valuemin={0} aria-valuemax={of ?? 0} aria-valuenow={used}>
            <div className={share > 0.9 ? 'h-full bg-red-600' : 'bg-primary h-full'} style={{ width: `${share * 100}%` }} />
        </div>
    );
}

/** Settings → Storage: the organization's pooled storage, each person's use, and limits. */
export default function Storage({ pool, used, demo, perPerson, people }: Props) {
    const { notice } = usePage<SharedData>().props;
    const [orgLimit, setOrgLimit] = useState(toGb(pool));
    const [limits, setLimits] = useState<Record<number, string>>(() => Object.fromEntries(people.map((person) => [person.id, toGb(person.limit)])));

    return (
        <AppLayout>
            <Head title="Storage" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Storage"
                        description={
                            demo
                                ? `In the demo everyone has ${formatBytes(perPerson)}. You can give one person less.`
                                : 'Everyone’s files count towards the organization’s storage. Set a limit for the organization, or for one person.'
                        }
                    />
                    {notice && (
                        <p className="text-sm font-medium" role="status">
                            {notice}
                        </p>
                    )}
                    <section className="space-y-2 rounded-xl border p-4">
                        <p className="text-sm">
                            <span className="text-lg font-medium">{formatBytes(used)}</span>{' '}
                            <span className="text-muted-foreground">{pool !== null ? `of ${formatBytes(pool)} used` : 'used, no limit'}</span>
                        </p>
                        {pool !== null && <Bar used={used} of={pool} />}
                        {!demo && (
                            <form
                                className="flex items-center gap-2 pt-2 text-sm"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    router.put(route('storage.organization'), { limit: fromGb(orgLimit) }, { preserveScroll: true });
                                }}
                            >
                                Limit for the organization
                                <Input
                                    type="number"
                                    min={0}
                                    step={0.5}
                                    className="w-28"
                                    placeholder="No limit"
                                    aria-label="Organization limit in GB"
                                    value={orgLimit}
                                    onChange={(event) => setOrgLimit(event.target.value)}
                                />
                                GB
                                <Button size="sm" variant="outline">
                                    Save
                                </Button>
                            </form>
                        )}
                    </section>
                    <div className="overflow-x-auto rounded-xl border">
                        <table className="w-full text-sm">
                            <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
                                <tr>
                                    <th className="px-3 py-2 font-medium">Person</th>
                                    <th className="px-3 py-2 font-medium">Used</th>
                                    <th className="px-3 py-2 font-medium">Limit (GB)</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {people.map((person) => (
                                    <tr key={person.id}>
                                        <td className="px-3 py-2">
                                            {person.name}
                                            <span className="text-muted-foreground block text-xs">{person.email}</span>
                                        </td>
                                        <td className="w-48 px-3 py-2">
                                            {formatBytes(person.used)}
                                            <Bar used={person.used} of={person.limit ?? perPerson} />
                                        </td>
                                        <td className="px-3 py-2">
                                            <form
                                                className="flex items-center gap-2"
                                                onSubmit={(event) => {
                                                    event.preventDefault();
                                                    router.put(
                                                        route('storage.person', person.id),
                                                        { limit: fromGb(limits[person.id] ?? '') },
                                                        { preserveScroll: true },
                                                    );
                                                }}
                                            >
                                                <Input
                                                    type="number"
                                                    min={0}
                                                    step={0.5}
                                                    className="w-24"
                                                    placeholder={toGb(perPerson)}
                                                    aria-label={`Limit for ${person.name} in GB`}
                                                    value={limits[person.id] ?? ''}
                                                    onChange={(event) => setLimits((current) => ({ ...current, [person.id]: event.target.value }))}
                                                />
                                                <Button size="sm" variant="ghost">
                                                    Save
                                                </Button>
                                            </form>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </AdminLayout>
        </AppLayout>
    );
}
