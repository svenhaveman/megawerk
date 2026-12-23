import HeadingSmall from '@/components/heading-small';
import AppLayout from '@/layouts/app-layout';
import PlatformLayout from '@/layouts/platform/layout';
import { formatBytes } from '@/lib/drive';
import { ago, formatDay } from '@/lib/platform';
import { Head, Link } from '@inertiajs/react';

interface Props {
    organization: {
        id: number;
        name: string;
        created_at: string;
    };
    storage: { used: number; pool: number | null };
    usage: { mail: { sent: number; received: number }; meetings: number };
    members: {
        id: number;
        name: string;
        email: string;
        role: string;
        joined_at: string | null;
        suspended: boolean;
        storage: number;
        last_active_at: string | null;
    }[];
    mailDomains: { domain: string; is_default: boolean; verified_at: string | null }[];
    webAddresses: { host: string; verified_at: string | null }[];
    invitations: number;
}

/** Platform console → one organization: its people, domains and use of the service. */
export default function Organization({ organization, storage, usage, members, mailDomains, webAddresses, invitations }: Props) {
    const tiles: [string, string][] = [
        ['Signed up', formatDay(organization.created_at)],
        ['People', `${members.length}${invitations ? ` (${invitations} invited)` : ''}`],
        ['Storage', storage.pool !== null ? `${formatBytes(storage.used)} of ${formatBytes(storage.pool)}` : formatBytes(storage.used)],
        ['Mail sent', usage.mail.sent.toLocaleString()],
        ['Mail received', usage.mail.received.toLocaleString()],
        ['Meetings held', usage.meetings.toLocaleString()],
    ];

    return (
        <AppLayout>
            <Head title={organization.name} />
            <PlatformLayout>
                <div className="max-w-4xl space-y-8">
                    <div className="space-y-1">
                        <Link href={route('platform.organizations.index')} className="text-primary text-sm hover:underline">
                            ← Organizations
                        </Link>
                        <h2 className="text-xl font-semibold">{organization.name}</h2>
                    </div>

                    <section className="space-y-3">
                        <HeadingSmall title="Use" description="Mail and meetings over the last 30 days." />
                        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            {tiles.map(([label, value]) => (
                                <div key={label} className="rounded-lg border p-3">
                                    <dt className="text-muted-foreground text-xs">{label}</dt>
                                    <dd className="text-lg font-medium tabular-nums">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>

                    <section className="space-y-3">
                        <HeadingSmall title="People" />
                        <div className="overflow-x-auto rounded-xl border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">Person</th>
                                        <th className="px-3 py-2 font-medium">Role</th>
                                        <th className="px-3 py-2 text-right font-medium">Storage</th>
                                        <th className="px-3 py-2 font-medium">Joined</th>
                                        <th className="px-3 py-2 font-medium">Last active</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {members.map((member) => (
                                        <tr key={member.id}>
                                            <td className="px-3 py-2">
                                                {member.name}
                                                <span className="text-muted-foreground block text-xs">{member.email}</span>
                                            </td>
                                            <td className="px-3 py-2 capitalize">
                                                {member.role}
                                                {member.suspended && <span className="text-destructive block text-xs normal-case">Suspended</span>}
                                            </td>
                                            <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatBytes(member.storage)}</td>
                                            <td className="px-3 py-2 whitespace-nowrap">{formatDay(member.joined_at)}</td>
                                            <td className="px-3 py-2 whitespace-nowrap" title={member.last_active_at ?? undefined}>
                                                {ago(member.last_active_at)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    <section className="grid gap-6 sm:grid-cols-2">
                        <div className="space-y-3">
                            <HeadingSmall title="Mail domains" />
                            <DomainList
                                empty="No mail yet."
                                rows={mailDomains.map((domain) => ({
                                    name: domain.domain,
                                    note: [domain.is_default && 'Primary', domain.verified_at ? 'Verified' : 'Not verified']
                                        .filter(Boolean)
                                        .join(' · '),
                                }))}
                            />
                        </div>
                        <div className="space-y-3">
                            <HeadingSmall title="Web addresses" />
                            <DomainList
                                empty="None of its own."
                                rows={webAddresses.map((address) => ({
                                    name: address.host,
                                    note: address.verified_at ? 'Verified' : 'Not verified',
                                }))}
                            />
                        </div>
                    </section>
                </div>
            </PlatformLayout>
        </AppLayout>
    );
}

function DomainList({ rows, empty }: { rows: { name: string; note: string }[]; empty: string }) {
    if (rows.length === 0) return <p className="text-muted-foreground text-sm">{empty}</p>;

    return (
        <ul className="divide-y rounded-xl border text-sm">
            {rows.map((row) => (
                <li key={row.name} className="px-3 py-2">
                    {row.name}
                    <span className="text-muted-foreground block text-xs">{row.note}</span>
                </li>
            ))}
        </ul>
    );
}
