// In every MegaWerk page. The page gets four functions and nothing else of Electron or Node.
const { contextBridge, ipcRenderer } = require('electron');

const view = process.argv.find((argument) => argument.startsWith('--megawerk-view='))?.split('=')[1] ?? '';

contextBridge.exposeInMainWorld('megawerkDesktop', {
    open: (url) => ipcRenderer.send('page:open', String(url)),
    activate: () => ipcRenderer.send('page:activate'),
    unread: (count) => ipcRenderer.send('page:unread', Number(count) || 0),
    dark: (dark) => ipcRenderer.send('page:dark', Boolean(dark)),
});

// Runs in the page itself, before its own scripts.
contextBridge.executeInMainWorld({
    args: [view],
    func: (view) => {
        const desktop = window.megawerkDesktop;
        const appOf = (url) => {
            const segment = url.pathname.split('/')[1];
            return ['admin', 'platform', 'organization'].includes(segment) ? 'settings' : segment;
        };
        const apps = ['mail', 'calendar', 'drive', 'docs', 'sheets', 'slides', 'meet', 'contacts', 'tasks', 'settings', 'help'];

        // A link to another app (a file in Drive that opens in Docs) goes to that app's own view; this one stays put.
        document.addEventListener('inertia:before', (event) => {
            const { visit } = event.detail;
            if (!view || visit.method !== 'get' || visit.prefetch) return;
            const url = new URL(visit.url, window.location.href);
            const app = appOf(url);
            if (url.origin !== window.location.origin || app === view || !apps.includes(app)) return;
            event.preventDefault();
            desktop.open(url.href);
        });

        // Light or dark, chosen in one app's page, goes for all of them.
        window.addEventListener('storage', ({ key, newValue }) => {
            if (key !== 'appearance') return;
            const dark = newValue === 'dark' || (newValue !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
            document.documentElement.classList.toggle('dark', dark);
        });

        const theme = () => desktop.dark(document.documentElement.classList.contains('dark'));
        document.addEventListener('DOMContentLoaded', () => {
            theme();
            new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ['class'] });
        });

        if (view !== 'mail') {
            // Every page announces new mail and events. Here they're all open at once, so only Mail does.
            if (view && 'Notification' in window) {
                window.Notification = class extends EventTarget {
                    static permission = 'granted';
                    static requestPermission = async () => 'granted';
                    close() {}
                };
            }
            return;
        }

        // Clicking a notification asks for the window: show Mail in it too.
        const focus = window.focus.bind(window);
        window.focus = () => {
            desktop.activate();
            focus();
        };
        // On in the desktop app, until someone turns it off in Mail's settings.
        try {
            if (localStorage.getItem('mail.desktop-notifications') === null) {
                localStorage.setItem('mail.desktop-notifications', 'all');
                localStorage.setItem('mail.desktop-notifications.since', new Date().toISOString());
            }
        } catch {
            // No storage, no notifications.
        }

        // Unread mail, for the badge. The page counts while it's showing; behind another app we ask now and then.
        let page = null;
        const seen = (event) => {
            page = event.detail.page;
            const count = page.props.counts?.inbox;
            if (typeof count === 'number') desktop.unread(count);
        };
        document.addEventListener('inertia:navigate', seen);
        document.addEventListener('inertia:success', seen);
        setInterval(async () => {
            if (!document.hidden || !page?.component.startsWith('mail/')) return;
            try {
                const response = await fetch('/mail', {
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        'X-Inertia': 'true',
                        'X-Inertia-Version': page.version ?? '',
                        'X-Inertia-Partial-Component': page.component,
                        'X-Inertia-Partial-Data': 'counts',
                    },
                });
                const count = response.headers.get('X-Inertia') && (await response.json()).props.counts?.inbox;
                if (typeof count === 'number') desktop.unread(count);
            } catch {
                // Offline: the next round tries again.
            }
        }, 60_000);
    },
});
