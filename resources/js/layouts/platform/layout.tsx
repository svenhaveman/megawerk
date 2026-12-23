import { type PaneItem, SettingsPane } from '@/layouts/settings/layout';
import { Link } from '@inertiajs/react';
import { type ReactNode } from 'react';

/** The platform console, for the people who run the service (not organizations' admins). */
const items: PaneItem[] = [
    { title: 'Overview', url: '/platform' },
    { title: 'Organizations', url: '/platform/organizations' },
];

export default function PlatformLayout({ children }: { children: ReactNode }) {
    return (
        <SettingsPane
            title="Platform console"
            description="Every organization on this install, and how the service is used"
            items={items}
            wide
            footer={
                <Link href="/drive" className="text-primary mt-6 block px-3 text-sm hover:underline">
                    ← Back to MegaWerk
                </Link>
            }
        >
            {children}
        </SettingsPane>
    );
}
