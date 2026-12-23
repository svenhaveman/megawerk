/** Which page belongs to which app, and what someone typed as their server's address. No Electron in here: see test/. */

/** The apps in the rail, in order. `path` is where each one starts. */
export const APPS = [
    { key: 'mail', name: 'Mail', path: '/mail' },
    { key: 'calendar', name: 'Calendar', path: '/calendar' },
    { key: 'drive', name: 'Drive', path: '/drive' },
    { key: 'docs', name: 'Docs', path: '/docs' },
    { key: 'sheets', name: 'Sheets', path: '/sheets' },
    { key: 'slides', name: 'Slides', path: '/slides' },
    { key: 'meet', name: 'Meet', path: '/meet' },
    { key: 'contacts', name: 'Contacts', path: '/contacts' },
    { key: 'tasks', name: 'Tasks', path: '/tasks' },
    { key: 'settings', name: 'Settings', path: '/settings' },
];

/** Pages that share a view with an app of another name. */
const SHARED = { admin: 'settings', platform: 'settings', organization: 'settings' };

const firstSegment = (url) => new URL(url).pathname.split('/')[1] ?? '';

/** The app a page belongs to, or null (signing in, help, a shared link, another site). */
export function appFor(url, server) {
    if (!sameServer(url, server)) return null;
    const segment = firstSegment(url);
    const key = SHARED[segment] ?? segment;
    return APPS.some((app) => app.key === key) ? key : null;
}

export function sameServer(url, server) {
    try {
        return new URL(url).origin === new URL(server).origin;
    } catch {
        return false;
    }
}

/** Where someone lands who isn't signed in (any more): the home page after signing out, or the sign-in page. */
export function isSignedOut(url, server) {
    return sameServer(url, server) && ['', 'login'].includes(firstSegment(url));
}

/** An address that starts an app, such as /calendar: showing the app is enough, its page needn't load again. */
export function isAppStart(url) {
    const { pathname, search, hash } = new URL(url);
    return !search && !hash && APPS.some((app) => app.path === pathname.replace(/\/$/, ''));
}

export function isMeeting(url) {
    return /^\/meet\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(new URL(url).pathname);
}

/** Links that may open in the browser or mail app. Never file:, javascript: or another app's own scheme. */
export function opensOutside(url) {
    try {
        return ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(url).protocol);
    } catch {
        return false;
    }
}

/** What someone typed ("work.example.com", with or without https://) as an address; throws with what's wrong. */
export function serverAddress(typed) {
    const text = typed.trim();
    if (!text) throw new Error('Type the web address of your MegaWerk.');
    let url;
    try {
        url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
        throw new Error('That isn’t a web address. It looks like work.example.com.');
    }
    if (url.username || url.password) throw new Error('Leave the name and password out of the address.');
    // Without https, others on the network could read along. On this computer itself that isn't so.
    const here = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(here && url.protocol === 'http:')) throw new Error('MegaWerk needs a secure address, starting with https://.');
    return url.origin;
}

/** A name that isn't taken in a folder yet: "Report.pdf", "Report (1).pdf". */
export function freeName(name, taken) {
    const dot = name.lastIndexOf('.');
    const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    for (let count = 0; ; count++) {
        const candidate = count ? `${stem} (${count})${extension}` : name;
        if (!taken(candidate)) return candidate;
    }
}
