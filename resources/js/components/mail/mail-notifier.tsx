import { requestJson } from '@/lib/drive';
import { router } from '@inertiajs/react';
import { useEffect } from 'react';

export type DesktopNotifications = 'off' | 'all' | 'important';

const PREFERENCE = 'mail.desktop-notifications';
const SINCE = 'mail.desktop-notifications.since';

/** Desktop notifications are per browser, like the permission they need. */
export function desktopNotifications(): DesktopNotifications {
    try {
        const value = localStorage.getItem(PREFERENCE);
        return value === 'all' || value === 'important' ? value : 'off';
    } catch {
        return 'off';
    }
}

export function setDesktopNotifications(value: DesktopNotifications) {
    try {
        localStorage.setItem(PREFERENCE, value);
        localStorage.setItem(SINCE, new Date().toISOString());
    } catch {
        // Private windows may refuse; notifications then stay off.
    }
}

interface Arrival {
    id: string;
    thread_id: string;
    from: string;
    subject: string;
    snippet: string;
    important: boolean;
}

/**
 * In every app: once a minute, new mail in the inbox as a desktop notification (or only important mail), when this
 * browser allows it. Tabs share where they got to, and each conversation notifies once (its tag).
 */
export function MailNotifier() {
    useEffect(() => {
        if (!('Notification' in window)) return;
        let stopped = false;
        const check = () => {
            const preference = desktopNotifications();
            if (stopped || preference === 'off' || Notification.permission !== 'granted') return;
            let since: string;
            try {
                since = localStorage.getItem(SINCE) ?? new Date().toISOString();
            } catch {
                return;
            }
            requestJson<{ now: string; messages: Arrival[] }>('GET', route('mail.new', { since })).then(
                ({ now, messages }) => {
                    try {
                        localStorage.setItem(SINCE, now);
                    } catch {
                        // Nothing to remember it in; the server only looks back ten minutes anyway.
                    }
                    // Reading mail right now: no need to be told.
                    if (document.visibilityState === 'visible' && window.location.pathname.startsWith('/mail')) return;
                    for (const message of messages) {
                        if (preference === 'important' && !message.important) continue;
                        const notification = new Notification(message.from, {
                            body: [message.subject || '(no subject)', message.snippet].filter(Boolean).join('\n'),
                            tag: `mail:${message.thread_id}`,
                            icon: '/favicon.ico',
                        });
                        notification.onclick = () => {
                            window.focus();
                            router.visit(route('mail.index', { folder: 'inbox', thread: message.thread_id }));
                            notification.close();
                        };
                    }
                },
                // No mailbox (no organization yet), or offline: stop until the next page.
                (error: { status?: number }) => {
                    if (error?.status === 409 || error?.status === 403) stopped = true;
                },
            );
        };
        const timer = window.setInterval(check, 60_000);
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
    }, []);

    return null;
}
