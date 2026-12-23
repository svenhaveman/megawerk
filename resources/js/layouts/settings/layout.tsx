import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { type ReactNode } from 'react';

export interface PaneItem {
    title: string;
    url: string;
    /** The demo has no domains of a team's own. */
    notOnDemo?: boolean;
    adminOnly?: boolean;
}

/** Your own settings; the organization's are in the Admin console. */
const personal: PaneItem[] = [
    { title: 'Profile', url: '/settings/profile' },
    { title: 'Password and security', url: '/settings/password' },
    { title: 'Appearance', url: '/settings/appearance' },
    { title: 'Mail apps', url: '/settings/mail-apps' },
    { title: 'Connected apps', url: '/settings/connected-apps' },
];

/** A settings pane: a heading, its pages down the side, and the page. */
export function SettingsPane({
    title,
    description,
    items,
    footer,
    wide = false,
    children,
}: {
    title: string;
    description: string;
    items: PaneItem[];
    footer?: ReactNode;
    /** For tables that need the room (the platform console), instead of a column of settings. */
    wide?: boolean;
    children: ReactNode;
}) {
    const currentPath = window.location.pathname;
    const { demo, auth } = usePage<SharedData>().props;

    return (
        <div className="bg-background mx-4 mb-4 min-w-0 flex-1 rounded-2xl px-6 py-8 md:px-10">
            <Heading title={title} description={description} />

            <div className="flex flex-col space-y-8 lg:flex-row lg:space-y-0 lg:space-x-12">
                <aside className="w-full max-w-xl lg:w-48">
                    <nav className="flex flex-col space-y-1 space-x-0">
                        {items
                            .filter((item) => (!item.notOnDemo || !demo) && (!item.adminOnly || auth.organization?.admin))
                            .map((item) => (
                                <Button
                                    key={item.url}
                                    size="sm"
                                    variant="ghost"
                                    asChild
                                    className={cn('w-full justify-start', { 'bg-muted': currentPath === item.url })}
                                >
                                    <Link href={item.url} prefetch>
                                        {item.title}
                                    </Link>
                                </Button>
                            ))}
                    </nav>
                    {footer}
                </aside>

                <Separator className="my-6 md:hidden" />

                <div className={cn('min-w-0 flex-1', !wide && 'md:max-w-2xl')}>
                    <section className={cn('space-y-12', !wide && 'max-w-xl')}>{children}</section>
                </div>
            </div>
        </div>
    );
}

export default function SettingsLayout({ children }: { children: ReactNode }) {
    const { auth } = usePage<SharedData>().props;

    return (
        <SettingsPane
            title="Settings"
            description="Your account"
            items={personal}
            footer={
                auth.organization && (
                    <Link href="/admin/organization" className="text-primary mt-6 block px-3 text-sm hover:underline">
                        {auth.organization.admin ? 'Admin console →' : 'Your organization →'}
                    </Link>
                )
            }
        >
            {children}
        </SettingsPane>
    );
}
