import { AppIcon } from '@/components/app-icon';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { appByKey, type AppKey } from '@/lib/apps';
import { requestJson } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { router, usePage } from '@inertiajs/react';
import { Bell } from 'lucide-react';
import { useEffect, useState } from 'react';

interface Notification {
    id: string;
    kind: string;
    title: string;
    body: string | null;
    url: string;
    app: AppKey;
    actor: string | null;
    read: boolean;
    created_at: string;
}

const ago = (iso: string) => {
    const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/** The bell in the top bar: things shared with you, comments and mentions, invitations and bookings. */
export function NotificationBell() {
    const { unreadNotifications } = usePage<SharedData>().props;
    const [unread, setUnread] = useState(unreadNotifications ?? 0);
    const [items, setItems] = useState<Notification[] | null>(null);
    const [open, setOpen] = useState(false);

    useEffect(() => setUnread(unreadNotifications ?? 0), [unreadNotifications]);
    // Keep the count fresh while a page stays open.
    useEffect(() => {
        const timer = window.setInterval(() => {
            if (document.visibilityState === 'visible')
                requestJson<{ unread: number }>('GET', route('notifications.index')).then(
                    (data) => setUnread(data.unread),
                    () => undefined,
                );
        }, 60_000);
        return () => window.clearInterval(timer);
    }, []);

    const load = () =>
        requestJson<{ notifications: Notification[]; unread: number }>('GET', route('notifications.index')).then(
            (data) => {
                setItems(data.notifications);
                setUnread(data.unread);
            },
            () => setItems([]),
        );

    const markRead = (ids?: string[]) =>
        requestJson<{ unread: number }>('POST', route('notifications.read'), ids ? { ids } : {}).then((data) => {
            setUnread(data.unread);
            setItems((current) => current?.map((item) => (!ids || ids.includes(item.id) ? { ...item, read: true } : item)) ?? null);
        });

    const follow = (item: Notification) => {
        if (!item.read) void markRead([item.id]);
        setOpen(false);
        const url = new URL(item.url, window.location.origin);
        if (url.origin === window.location.origin) router.visit(url.pathname + url.search + url.hash);
        else window.location.href = item.url;
    };

    return (
        <DropdownMenu
            open={open}
            onOpenChange={(value) => {
                setOpen(value);
                if (value) void load();
            }}
        >
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="relative size-10 rounded-full"
                    aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
                >
                    <Bell className="size-5" />
                    {unread > 0 && (
                        <span className="bg-destructive absolute top-1.5 right-1.5 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-4 font-medium text-white">
                            {unread > 99 ? '99+' : unread}
                        </span>
                    )}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-96 rounded-2xl p-0">
                <div className="flex items-center justify-between border-b px-4 py-3">
                    <h2 className="text-sm font-semibold">Notifications</h2>
                    {unread > 0 && (
                        <button type="button" className="text-primary text-xs hover:underline" onClick={() => void markRead()}>
                            Mark all as read
                        </button>
                    )}
                </div>
                <div className="max-h-[28rem] overflow-y-auto">
                    {items === null ? (
                        <p className="text-muted-foreground px-4 py-8 text-center text-sm">Loading…</p>
                    ) : items.length === 0 ? (
                        <p className="text-muted-foreground px-4 py-8 text-center text-sm">
                            Nothing new. Shares, comments, mentions and invitations show up here.
                        </p>
                    ) : (
                        <ul aria-label="Notifications">
                            {items.map((item) => (
                                <li key={item.id}>
                                    <button
                                        type="button"
                                        onClick={() => follow(item)}
                                        className={cn(
                                            'hover:bg-muted flex w-full items-start gap-3 px-4 py-3 text-left',
                                            !item.read && 'bg-primary/5',
                                        )}
                                    >
                                        <AppIcon app={appByKey(item.app) ?? appByKey('drive')} className="mt-0.5 size-7 shrink-0" />
                                        <span className="min-w-0 flex-1">
                                            <span className={cn('block text-sm', !item.read && 'font-medium')}>{item.title}</span>
                                            {item.body && <span className="text-muted-foreground line-clamp-2 block text-xs">{item.body}</span>}
                                            <span className="text-muted-foreground mt-0.5 block text-xs">{ago(item.created_at)}</span>
                                        </span>
                                        {!item.read && <span className="bg-primary mt-2 size-2 shrink-0 rounded-full" aria-label="Unread" />}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
