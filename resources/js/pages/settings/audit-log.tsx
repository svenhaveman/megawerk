import HeadingSmall from '@/components/heading-small';
import { Button } from '@/components/ui/button';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { Head, Link, router } from '@inertiajs/react';
import { Download } from 'lucide-react';

interface AuditEvent {
    id: string;
    action: string;
    details: Record<string, string | number | boolean | null> | null;
    ip: string | null;
    created_at: string;
    actor: { name: string; email: string } | null;
}

interface Props {
    events: AuditEvent[];
    more: boolean;
    kinds: Record<string, string>;
    people: { id: number; name: string; email: string }[];
    filters: { kind?: string; person?: string; before?: string };
}

const gb = (bytes: unknown) => `${Math.round((Number(bytes) / 1024 ** 3) * 100) / 100} GB`;

/** What each event was, in words. */
export function describe(event: AuditEvent): string {
    const d = event.details ?? {};
    switch (event.action) {
        case 'auth.login':
            return 'Signed in';
        case 'auth.login_failed':
            return 'Failed to sign in (wrong password)';
        case 'auth.logout':
            return 'Signed out';
        case 'auth.password_changed':
            return 'Changed their password';
        case 'auth.password_reset':
            return 'Reset their password';
        case 'organization.renamed':
            return `Renamed the organization from “${d.from}” to “${d.to}”`;
        case 'member.invited':
            return `Invited ${d.email} as ${d.role}`;
        case 'member.invitation_revoked':
            return `Withdrew the invitation for ${d.email}`;
        case 'member.joined':
            return `Joined the organization as ${d.role}`;
        case 'member.removed':
            return `Removed ${d.name} (${d.email})`;
        case 'mail_domain.added':
            return `Added the mail domain ${d.domain}`;
        case 'mail_domain.default':
            return `Made ${d.domain} the default mail domain`;
        case 'mail_domain.removed':
            return `Removed the mail domain ${d.domain}`;
        case 'app_password.created':
            return `Made an app password “${d.name}”`;
        case 'app_password.revoked':
            return `Revoked the app password “${d.name}”`;
        case 'room.created':
            return `Added the room “${d.name}”`;
        case 'room.removed':
            return `Removed the room “${d.name}”`;
        case 'drive.public_link_on':
            return `Shared “${d.name}” with anyone who has the link`;
        case 'drive.public_link_off':
            return `Stopped sharing “${d.name}” publicly`;
        case 'admin.role_changed':
            return `Made ${d.name} ${d.role === 'admin' ? 'an admin' : 'a member'}`;
        case 'admin.user_suspended':
            return `Suspended ${d.name} (${d.email})`;
        case 'admin.user_restored':
            return `Restored ${d.name} (${d.email})`;
        case 'admin.user_deleted':
            return `Deleted ${d.name} (${d.email}); ${d.files} files went to ${d.files_to}`;
        case 'admin.data_exported':
            return `Downloaded the data of ${d.name}`;
        case 'security.data_exported':
            return 'Downloaded their own data';
        case 'group.created':
            return `Made the group “${d.name}”${d.address ? ` (${d.address})` : ''}`;
        case 'group.members_changed':
            return `Changed who's in “${d.name}” (${d.members} now)`;
        case 'group.deleted':
            return `Deleted the group “${d.name}”`;
        case 'auth.two_factor_on':
            return 'Turned on 2-step verification';
        case 'auth.two_factor_off':
            return 'Turned off 2-step verification';
        case 'auth.two_factor_failed':
            return 'Typed a wrong 2-step verification code';
        case 'auth.recovery_code_used':
            return 'Signed in with a recovery code';
        case 'security.settings_changed':
            return `Changed security settings: ${Object.entries(d)
                .map(([key, value]) => `${key.replace(/_/g, ' ')} ${value === true ? 'on' : value === false ? 'off' : value}`)
                .join(', ')}`;
        case 'auth.signed_out_others':
            return `Signed out of ${d.sessions} other devices`;
        case 'admin.signed_out':
            return `Signed ${d.name} out everywhere`;
        case 'admin.storage_limit':
            return d.limit === null ? `Removed the storage limit for ${d.name}` : `Set ${d.name}’s storage limit to ${gb(d.limit)}`;
        case 'admin.organization_storage_limit':
            return d.limit === null ? 'Removed the organization’s storage limit' : `Set the organization’s storage limit to ${gb(d.limit)}`;
        default:
            return [event.action, ...Object.entries(d).map(([key, value]) => `${key}: ${value}`)].join(' · ');
    }
}

/** Settings → Audit log: sign-ins, members, settings and public sharing, newest first, for the organization's admins. */
export default function AuditLog({ events, more, kinds, people, filters }: Props) {
    const filter = (change: Partial<Props['filters']>) =>
        router.get(
            route('audit-log.index'),
            Object.fromEntries(Object.entries({ ...filters, before: undefined, ...change }).filter(([, value]) => value)),
            { preserveScroll: true },
        );

    return (
        <AppLayout>
            <Head title="Audit log" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Audit log"
                        description="What happened in your organization over the last 400 days. Only owners and admins see this."
                    />
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            aria-label="Kind of event"
                            className="border-input h-9 rounded-md border bg-transparent px-2 text-sm"
                            value={filters.kind ?? ''}
                            onChange={(event) => filter({ kind: event.target.value || undefined })}
                        >
                            <option value="">All events</option>
                            {Object.entries(kinds).map(([key, name]) => (
                                <option key={key} value={key}>
                                    {name}
                                </option>
                            ))}
                        </select>
                        <select
                            aria-label="Person"
                            className="border-input h-9 rounded-md border bg-transparent px-2 text-sm"
                            value={filters.person ?? ''}
                            onChange={(event) => filter({ person: event.target.value || undefined })}
                        >
                            <option value="">Everyone</option>
                            {people.map((person) => (
                                <option key={person.id} value={person.id}>
                                    {person.name}
                                </option>
                            ))}
                        </select>
                        <Button variant="outline" size="sm" className="ml-auto" asChild>
                            <a href={route('audit-log.export', { kind: filters.kind, person: filters.person })}>
                                <Download /> Download CSV
                            </a>
                        </Button>
                    </div>
                    {events.length === 0 ? (
                        <p className="text-muted-foreground text-sm">Nothing yet.</p>
                    ) : (
                        <div className="overflow-x-auto rounded-xl border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">When</th>
                                        <th className="px-3 py-2 font-medium">Who</th>
                                        <th className="px-3 py-2 font-medium">What</th>
                                        <th className="px-3 py-2 font-medium">IP address</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {events.map((event) => (
                                        <tr key={event.id}>
                                            <td className="px-3 py-2 whitespace-nowrap">
                                                {new Date(event.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                                            </td>
                                            <td className="px-3 py-2">
                                                {event.actor ? (
                                                    <span title={event.actor.email}>{event.actor.name}</span>
                                                ) : (
                                                    <span className="text-muted-foreground">—</span>
                                                )}
                                            </td>
                                            <td className="px-3 py-2">{describe(event)}</td>
                                            <td className="text-muted-foreground px-3 py-2 font-mono text-xs">{event.ip ?? ''}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {more && (
                        <Button variant="outline" size="sm" asChild>
                            <Link href={route('audit-log.index', { ...filters, before: events.at(-1)?.id })} preserveScroll>
                                Older
                            </Link>
                        </Button>
                    )}
                </div>
            </AdminLayout>
        </AppLayout>
    );
}
