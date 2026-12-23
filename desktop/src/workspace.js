import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, nativeTheme, session, shell, systemPreferences, WebContentsView } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contextMenu } from './menu.js';
import { appFor, APPS, freeName, isAppStart, isMeeting, isSignedOut, opensOutside, sameServer } from './routes.js';
import { remember, settings } from './store.js';

const RAIL = 76;
const BAR = 40;
const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const IN_CALL = `Boolean(document.querySelector('[aria-label="Leave call"]'))`;
// The rail takes the place of the web's own app menus.
const CSS = 'button[aria-label="Apps"], button[aria-label="Main menu"] { display: none !important; }';

/**
 * One server, and its apps side by side: each has a page of its own that stays open, so a meeting goes on while you
 * read mail. While nobody is signed in there's a single page, for signing in.
 */
export class Workspace {
    constructor(window, show) {
        this.window = window;
        this.show = show;
        this.server = null;
        this.views = new Map(); // app key → WebContentsView; 'signin' while signed out
        this.active = null;
        this.unread = 0;
        this.inCall = false;
        this.error = null;
        this.dark = nativeTheme.shouldUseDarkColors;
        this.downloads = new Map();
        this.sessions = new Set();

        window.on('resize', () => this.layout());
        window.on('enter-full-screen', () => this.layout());
        window.on('leave-full-screen', () => this.layout());
        nativeTheme.on('updated', () => {
            if (!this.views.size) this.dark = nativeTheme.shouldUseDarkColors;
            this.tell();
        });
        setInterval(() => void this.checkCall(), 3000);

        ipcMain.on('page:open', (event, url) => this.from(event) && void this.open(url));
        ipcMain.on('page:activate', (event) => {
            const key = this.from(event);
            if (!key) return;
            this.show();
            this.activate(key);
        });
        ipcMain.on('page:unread', (event, count) => {
            if (this.from(event) !== 'mail') return;
            this.unread = count;
            app.setBadgeCount(count);
            this.tell();
        });
        ipcMain.on('page:dark', (event, dark) => {
            if (this.from(event) !== this.active) return;
            this.dark = dark;
            this.tell();
        });
    }

    /** The app a message came from: only the main frame of one of our views, on this server. */
    from(event) {
        const key = this.keyOf(event.sender);
        const frame = event.senderFrame;
        return key && frame && !frame.parent && sameServer(frame.url, this.server) ? key : null;
    }

    keyOf(contents) {
        for (const [key, view] of this.views) if (view.webContents === contents) return key;
        return null;
    }

    get signedIn() {
        return this.views.size > 0 && !this.views.has('signin');
    }

    connect(server) {
        this.server = server;
        this.session = session.fromPartition(`persist:${new URL(server).host}`);
        this.guard(this.session);
        const last = settings().app;
        // Signed in still? Then this opens the app; otherwise the server sends it to the sign-in page.
        this.view('signin', `${server}/${APPS.some((each) => each.key === last) ? last : 'mail'}`);
        this.activate('signin');
    }

    disconnect() {
        this.dropAll();
        this.server = null;
        this.dark = nativeTheme.shouldUseDarkColors;
        this.tell();
    }

    // --- Pages ------------------------------------------------------------------------------------------------------

    view(key, url) {
        const view = new WebContentsView({
            webPreferences: {
                session: this.session,
                preload: here('./preload.cjs'),
                additionalArguments: [`--megawerk-view=${key === 'signin' ? '' : key}`],
                sandbox: true,
                contextIsolation: true,
                nodeIntegration: false,
                spellcheck: true,
                // A meeting goes on at full speed behind another app.
                backgroundThrottling: key !== 'meet',
            },
        });
        view.setBackgroundColor(this.dark ? '#121417' : '#f0f4fa');
        view.setVisible(false);
        this.views.set(key, view);
        this.window.contentView.addChildView(view);
        this.watch(view.webContents, key);
        void view.webContents.loadURL(url).catch(() => undefined); // did-fail-load tells
        return view;
    }

    watch(contents, key) {
        contents.on('did-finish-load', () => void contents.insertCSS(CSS));
        contents.on('did-navigate', (_event, url) => this.navigated(contents, url));
        contents.on('did-navigate-in-page', (_event, url, mainFrame) => mainFrame && this.navigated(contents, url));
        contents.on('page-title-updated', () => this.tell());
        contents.on('did-start-loading', () => this.tell());
        contents.on('did-stop-loading', () => this.tell());
        contents.on('did-fail-load', (_event, code, description, _url, mainFrame) => {
            // -3: something else took over, such as a download or another click.
            if (!mainFrame || code === -3) return;
            this.failed = this.failed ?? new Set();
            this.failed.add(contents);
            this.error = description;
            this.layout();
        });
        contents.on('render-process-gone', () => {
            if (this.views.get(key)?.webContents === contents && !contents.isDestroyed()) contents.reload();
        });
        contents.on('will-navigate', (event) => {
            if (!event.isMainFrame) return;
            if (sameServer(event.url, this.server)) {
                const target = appFor(event.url, this.server);
                if (key === 'signin' || !target || target === key) return;
                event.preventDefault();
                void this.open(event.url);
            } else if (key !== 'signin' || !event.url.startsWith('https:')) {
                // Signing in may lead past the organization's own sign-in page; from anywhere else, links go to the browser.
                event.preventDefault();
                this.outside(event.url);
            }
        });
        contents.on('will-prevent-unload', (event) => {
            const choice = dialog.showMessageBoxSync(this.window, {
                type: 'warning',
                message: 'Your last changes aren’t saved yet.',
                detail: 'MegaWerk saves by itself within a few seconds, when there’s a connection.',
                buttons: ['Stay', 'Leave without saving'],
                defaultId: 0,
                cancelId: 0,
            });
            if (choice === 1) event.preventDefault();
            else this.stay?.();
        });
        contents.setWindowOpenHandler(({ url, disposition }) => {
            // Slides' presenter view, which the page fills itself.
            if (!url || url === 'about:blank') return this.popup();
            if (!sameServer(url, this.server)) {
                this.outside(url);
                return { action: 'deny' };
            }
            const target = appFor(url, this.server);
            // Printing, and ⌘-click: a window of its own.
            if (new URL(url).pathname.endsWith('/print') || (target && disposition === 'background-tab')) return this.popup();
            if (target) void this.open(url);
            else this.outside(url);
            return { action: 'deny' };
        });
        contents.on('did-create-window', (child) => this.watchPopup(child));
        contents.on('context-menu', (_event, params) => contextMenu(contents, params, this.window));
    }

    popup() {
        return {
            action: 'allow',
            overrideBrowserWindowOptions: {
                width: 1100,
                height: 760,
                autoHideMenuBar: true,
                titleBarStyle: 'default',
                webPreferences: { session: this.session, preload: undefined, sandbox: true, contextIsolation: true, nodeIntegration: false },
            },
        };
    }

    watchPopup(child) {
        const { webContents: contents } = child;
        contents.setWindowOpenHandler(({ url }) => {
            this.outside(url);
            return { action: 'deny' };
        });
        contents.on('will-navigate', (event) => {
            if (sameServer(event.url, this.server)) return;
            event.preventDefault();
            this.outside(event.url);
        });
        contents.on('context-menu', (_event, params) => contextMenu(contents, params, child));
    }

    outside(url) {
        if (opensOutside(url)) void shell.openExternal(url);
    }

    /** A page went somewhere: signed in, signed out, or on to another app (a new document made in Drive). */
    navigated(contents, url) {
        const key = this.keyOf(contents);
        if (!key) return;
        this.failed?.delete(contents);
        const target = appFor(url, this.server);
        if (key === 'signin') {
            if (target) this.enter(target, url);
        } else if (isSignedOut(url, this.server)) {
            this.leave();
        } else if (target && target !== key) {
            const history = contents.navigationHistory;
            if (history.canGoBack()) history.goBack();
            else void contents.loadURL(this.server + APPS.find((each) => each.key === key).path);
            void this.open(url);
        }
        this.layout();
    }

    /** Signed in: the rail appears. Mail opens too, behind the rest, because it's what tells about new mail and events. */
    enter(key, url) {
        this.dropAll();
        this.view(key, url);
        this.activate(key);
        if (key !== 'mail') this.view('mail', `${this.server}/mail`);
    }

    leave() {
        this.dropAll();
        this.view('signin', `${this.server}/login`);
        this.activate('signin');
    }

    dropAll() {
        for (const view of this.views.values()) {
            this.window.contentView.removeChildView(view);
            view.webContents.close();
        }
        this.views.clear();
        this.failed?.clear();
        this.active = null;
        this.unread = 0;
        this.inCall = false;
        app.setBadgeCount(0);
    }

    // --- Getting around ---------------------------------------------------------------------------------------------

    activate(key) {
        if (!this.views.has(key)) return;
        this.active = key;
        if (key !== 'signin') remember({ app: key });
        this.layout();
        this.views.get(key).webContents.focus();
    }

    /** From the rail or the menu: show the app; a second click goes to its start page. */
    pick(key) {
        const chosen = APPS.find((each) => each.key === key);
        if (!chosen || !this.signedIn) return;
        const view = this.views.get(key);
        if (!view) this.view(key, this.server + chosen.path);
        else if (this.active === key && !this.inCallHere(key)) void view.webContents.loadURL(this.server + chosen.path).catch(() => undefined);
        this.activate(key);
    }

    /** A link to a page in MegaWerk, in the app it belongs to. */
    async open(url) {
        const key = appFor(url, this.server);
        if (!key || !this.signedIn) return this.outside(url);
        if (key === 'meet') await this.checkCall();
        const contents = this.views.get(key)?.webContents;
        if (!contents) {
            this.view(key, url);
        } else if (!isAppStart(url) && contents.getURL() !== url) {
            if (this.inCallHere(key)) return this.beside(url); // another meeting: don't hang up this one
            void contents.loadURL(url).catch(() => undefined);
        }
        this.show();
        this.activate(key);
    }

    beside(url) {
        const child = new BrowserWindow(this.popup().overrideBrowserWindowOptions);
        this.watchPopup(child);
        void child.loadURL(url);
    }

    get page() {
        return this.views.get(this.active)?.webContents ?? null;
    }

    back() {
        this.page?.navigationHistory.goBack();
    }

    forward() {
        this.page?.navigationHistory.goForward();
    }

    reload() {
        this.page?.reload();
    }

    retry() {
        for (const contents of this.failed ?? []) if (!contents.isDestroyed()) contents.reload();
        this.failed?.clear();
        this.layout();
    }

    // --- Meetings ---------------------------------------------------------------------------------------------------

    inCallHere(key) {
        return key === 'meet' && this.inCall;
    }

    async checkCall() {
        const contents = this.views.get('meet')?.webContents;
        const inCall = Boolean(
            contents && isMeeting(contents.getURL() || 'about:blank') && (await contents.executeJavaScript(IN_CALL).catch(() => false)),
        );
        if (inCall === this.inCall) return;
        this.inCall = inCall;
        this.tell();
    }

    /** Close every page, letting each save first. False when someone chose to stay. */
    async close() {
        await this.checkCall();
        if (this.inCall) {
            const { response } = await dialog.showMessageBox(this.window, {
                message: 'You’re in a meeting. Leave it?',
                buttons: ['Leave the meeting', 'Stay'],
                cancelId: 1,
            });
            if (response !== 0) return false;
        }
        for (const [key, view] of [...this.views]) {
            const { webContents: contents } = view;
            const closed = await new Promise((resolve) => {
                this.stay = () => resolve(false);
                contents.once('destroyed', () => resolve(true));
                contents.close({ waitForBeforeUnload: true });
            });
            this.stay = null;
            if (!closed) {
                this.activate(key);
                return false;
            }
            this.window.contentView.removeChildView(view);
            this.views.delete(key);
        }
        await this.session?.cookies.flushStore();
        this.session?.flushStorageData();
        this.active = null;
        return true;
    }

    // --- What pages may do ------------------------------------------------------------------------------------------

    guard(target) {
        if (this.sessions.has(target)) return;
        this.sessions.add(target);
        const allowed = ['media', 'display-capture', 'notifications', 'fullscreen', 'clipboard-sanitized-write', 'speaker-selection'];
        target.setPermissionCheckHandler((_contents, permission, origin) => allowed.includes(permission) && sameServer(origin, this.server));
        target.setPermissionRequestHandler(async (contents, permission, answer, details) => {
            if (!allowed.includes(permission) || !sameServer(details.requestingUrl || contents.getURL(), this.server)) return answer(false);
            if (permission === 'media' && process.platform === 'darwin') {
                // macOS asks too, once, for the app as a whole.
                for (const type of details.mediaTypes ?? []) {
                    if (!(await systemPreferences.askForMediaAccess(type === 'video' ? 'camera' : 'microphone'))) return answer(false);
                }
            }
            answer(true);
        });
        // Sharing your screen: macOS has its own picker, elsewhere we show ours.
        target.setDisplayMediaRequestHandler(
            async (request, answer) => {
                if (!sameServer(request.securityOrigin, this.server)) return answer({});
                const source = await this.pickScreen();
                answer(source ? { video: source, ...(request.audioRequested && process.platform === 'win32' ? { audio: 'loopback' } : {}) } : {});
            },
            { useSystemPicker: true },
        );
        target.on('will-download', (_event, item) => this.download(item));
    }

    async pickScreen() {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } });
        const picker = new BrowserWindow({
            parent: this.window,
            modal: true,
            width: 760,
            height: 560,
            title: 'Share your screen',
            webPreferences: { preload: here('./picker-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
        });
        await picker.loadFile(here('./shell/picker.html'));
        picker.webContents.send(
            'picker:sources',
            sources.map(({ id, name, thumbnail }) => ({ id, name, image: thumbnail.toDataURL() })),
        );
        return new Promise((resolve) => {
            const choose = (event, id) => event.sender === picker.webContents && done(sources.find((source) => source.id === id));
            const done = (source) => {
                ipcMain.off('picker:choose', choose);
                resolve(source ?? null);
                if (!picker.isDestroyed()) picker.destroy();
            };
            ipcMain.on('picker:choose', choose);
            picker.once('closed', () => done(null));
        });
    }

    /** Downloads go straight to the Downloads folder, under a name that isn't taken. */
    download(item) {
        const folder = process.env.MEGAWERK_DOWNLOADS || app.getPath('downloads');
        const busy = new Set([...this.downloads.values()].filter((each) => each.state === 'busy').map((each) => each.path));
        const path = join(
            folder,
            freeName(item.getFilename(), (name) => existsSync(join(folder, name)) || busy.has(join(folder, name))),
        );
        const id = String(this.downloads.size + 1);
        item.setSavePath(path);
        const report = (state) => {
            this.downloads.set(id, { path, state });
            const progress = { id, name: path.slice(folder.length + 1), state, received: item.getReceivedBytes(), total: item.getTotalBytes() };
            this.window.webContents.send('shell:download', progress);
        };
        report('busy');
        item.on('updated', () => report('busy'));
        item.once('done', (_event, state) => {
            report(state === 'completed' ? 'done' : 'failed');
            if (state === 'completed' && process.platform === 'darwin') app.dock?.downloadFinished(path);
        });
    }

    reveal(id) {
        const path = this.downloads.get(id)?.path;
        if (path) shell.showItemInFolder(path);
    }

    // --- The window around it ---------------------------------------------------------------------------------------

    layout() {
        const [width, height] = this.window.getContentSize();
        const left = this.signedIn ? RAIL : 0;
        const broken = this.page && this.failed?.has(this.page);
        for (const [key, view] of this.views) {
            view.setBounds({ x: left, y: BAR, width: Math.max(0, width - left), height: Math.max(0, height - BAR) });
            view.setVisible(key === this.active && !broken);
        }
        this.tell();
    }

    tell() {
        if (this.window.isDestroyed()) return;
        const { page } = this;
        const url = page?.getURL() ?? '';
        this.window.webContents.send('shell:state', {
            screen: !this.server ? 'connect' : page && this.failed?.has(page) ? 'error' : this.signedIn ? 'apps' : 'signin',
            // While signing in elsewhere, say where: that's where a password goes.
            host: url && !sameServer(url, this.server) && url.startsWith('https:') ? new URL(url).host : this.server ? new URL(this.server).host : '',
            error: this.error,
            active: this.active,
            unread: this.unread,
            inCall: this.inCall,
            dark: this.dark,
            loading: page?.isLoadingMainFrame() ?? false,
            back: page?.navigationHistory.canGoBack() ?? false,
            forward: page?.navigationHistory.canGoForward() ?? false,
            mac: process.platform === 'darwin' && !this.window.isFullScreen(),
        });
    }
}
