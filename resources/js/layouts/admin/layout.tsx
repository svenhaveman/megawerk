import { type PaneItem, SettingsPane } from '@/layouts/settings/layout';
import { type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { type ReactNode } from 'react';

/** The organization's settings, for its owner and admins (members see the organization page only). */
const items: PaneItem[] = [
    { title: 'Organization', url: '/admin/organization' },
    { title: 'Users', url: '/admin/users', adminOnly: true },
    { title: 'Groups', url: '/admin/groups', adminOnly: true },
    { title: 'Security', url: '/admin/security', adminOnly: true },
    { title: 'Single sign-on', url: '/admin/sso', adminOnly: true },
    { title: 'Storage', url: '/admin/storage', adminOnly: true },
    { title: 'Web address', url: '/admin/web-address', adminOnly: true, notOnDemo: true },
    { title: 'Mail domains', url: '/admin/mail-domains', adminOnly: true, notOnDemo: true },
    { title: 'Meet', url: '/admin/meet', adminOnly: true },
    { title: 'Rooms', url: '/admin/rooms' },
    { title: 'Audit log', url: '/admin/audit-log', adminOnly: true },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
    const { auth } = usePage<SharedData>().props;

    return (
        <SettingsPane
            title={auth.organization?.admin ? 'Admin console' : 'Organization'}
            description={auth.organization?.name ?? ''}
            items={items}
            footer={
                <Link href="/settings/profile" className="text-primary mt-6 block px-3 text-sm hover:underline">
                    ← Your settings
                </Link>
            }
        >
            {children}
        </SettingsPane>
    );
}
