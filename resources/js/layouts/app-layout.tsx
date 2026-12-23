import { AccountMenu } from '@/components/account-menu';
import { AppDrawer } from '@/components/app-drawer';
import { AppIcon } from '@/components/app-icon';
import { AppLauncher } from '@/components/app-launcher';
import AppLogo from '@/components/app-logo';
import { ReminderToasts } from '@/components/calendar/reminder-toasts';
import { DemoBar } from '@/components/demo-bar';
import { MailNotifier } from '@/components/mail/mail-notifier';
import { NotificationBell } from '@/components/notification-bell';
import { appByKey, type AppKey } from '@/lib/apps';
import { type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { Search } from 'lucide-react';
import { type ReactNode } from 'react';

interface AppLayoutProps {
    children: ReactNode;
    /** The app whose name and icon the top bar shows; omit for account pages. */
    app?: AppKey;
    /** Centre slot of the top bar, usually the app's search box. */
    search?: ReactNode;
}

export default function AppLayout({ children, app, search }: AppLayoutProps) {
    const { auth } = usePage<SharedData>().props;
    const current = app ? appByKey(app) : null;

    return (
        <div className="bg-shell flex min-h-svh flex-col">
            <DemoBar />
            <header className="flex h-16 shrink-0 items-center gap-2 px-3 sm:gap-4 sm:px-4">
                <div className="-ml-2 flex w-auto shrink-0 items-center gap-1 md:w-62">
                    <AppDrawer current={app} />
                    {current?.route ? (
                        <Link href={route(current.route)} className="flex items-center gap-2.5 rounded-lg sm:pr-2">
                            <AppIcon app={current} className="size-9" />
                            <span className="text-[22px] font-normal tracking-tight">{current.name}</span>
                        </Link>
                    ) : (
                        <Link href={route('drive.index')}>
                            <AppLogo />
                        </Link>
                    )}
                </div>
                <div className="min-w-0 flex-1">{search}</div>
                <div className="flex shrink-0 items-center gap-1">
                    {auth.organization && <span className="text-muted-foreground mr-2 hidden text-sm lg:inline">{auth.organization.name}</span>}
                    <Link
                        href={route('search')}
                        className="hover:bg-muted flex size-10 items-center justify-center rounded-full"
                        aria-label="Search all apps"
                        title="Search all apps"
                    >
                        <Search className="size-5" />
                    </Link>
                    <NotificationBell />
                    <AppLauncher />
                    <AccountMenu />
                </div>
            </header>
            <div className="flex min-h-0 flex-1">{children}</div>
            <ReminderToasts />
            <MailNotifier />
        </div>
    );
}
