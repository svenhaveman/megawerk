import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, screen, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import { buildMenu } from './menu.js';
import { serverAddress } from './routes.js';
import { remember, settings } from './store.js';
import { Workspace } from './workspace.js';

const DEMO = 'https://megawerk.eu';
const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// Tests use a folder of their own, so they never touch someone's settings or sign-in.
if (process.env.MEGAWERK_USER_DATA) app.setPath('userData', process.env.MEGAWERK_USER_DATA);

let window = null;
let workspace = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', show);
    app.whenReady().then(start);
}

function show() {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
}

function start() {
    const saved = settings().bounds;
    // Only where it was if that screen is still there.
    const visible =
        saved &&
        screen
            .getAllDisplays()
            .some(
                ({ workArea: area }) =>
                    saved.x < area.x + area.width - 80 &&
                    saved.x + saved.width > area.x + 80 &&
                    saved.y >= area.y - 10 &&
                    saved.y < area.y + area.height - 80,
            );
    window = new BrowserWindow({
        width: 1360,
        height: 880,
        ...(visible ? saved : {}),
        minWidth: 820,
        minHeight: 640,
        title: 'MegaWerk',
        show: false,
        titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
        trafficLightPosition: { x: 14, y: 12 },
        backgroundColor: nativeTheme.shouldUseDarkColors ? '#121417' : '#f0f4fa',
        webPreferences: { preload: here('./shell-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    window.once('ready-to-show', () => window.show());
    // The shell is one page of ours; nothing may take its place.
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    workspace = new Workspace(window, show);
    buildMenu(workspace, changeServer);

    window.on('close', (event) => {
        remember({ bounds: window.getNormalBounds() });
        if (quitting) return;
        event.preventDefault();
        // On a Mac, closing the window leaves the app running, so new mail and reminders keep coming.
        if (process.platform === 'darwin') {
            if (window.isFullScreen()) window.once('leave-full-screen', () => window.hide()).setFullScreen(false);
            else window.hide();
        } else {
            app.quit();
        }
    });
    void window.loadFile(here('./shell/index.html'));
}

app.on('activate', show);

app.on('before-quit', (event) => {
    if (quitting || !workspace) return;
    event.preventDefault();
    void workspace.close().then((closed) => {
        if (!closed) return;
        quitting = true;
        app.quit();
    });
});

async function changeServer() {
    show();
    const { response } = await dialog.showMessageBox(window, {
        message: 'Connect to another MegaWerk?',
        detail: `You’re connected to ${new URL(settings().server).host}. You stay signed in there, for when you come back.`,
        buttons: ['Change server', 'Cancel'],
        cancelId: 1,
    });
    if (response !== 0 || !(await workspace.close())) return;
    remember({ server: null });
    workspace.disconnect();
}

/** Is there a MegaWerk at this address? Its sign-in page answers Inertia requests, whatever its version. */
async function check(server) {
    let response;
    try {
        response = await net.fetch(`${server}/login`, {
            headers: { 'X-Inertia': 'true', 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
            signal: AbortSignal.timeout(15_000),
        });
    } catch (error) {
        const reason = String(error);
        if (reason.includes('ERR_CERT')) throw new Error('The connection to that server isn’t secure: its certificate isn’t right.');
        if (reason.includes('NAME_NOT_RESOLVED')) throw new Error('That address doesn’t exist. Check it for typing mistakes.');
        throw new Error('Can’t reach that server. Check the address and your connection.');
    }
    if (!response.headers.get('x-inertia') && !response.headers.get('x-inertia-location'))
        throw new Error('There’s a website there, but it isn’t MegaWerk.');
    // The address may lead on to another one, such as from www to without.
    return serverAddress(response.url || server);
}

const fromShell = (event) => window && event.sender === window.webContents;

ipcMain.on('shell:ready', (event) => {
    if (!fromShell(event)) return;
    const { server } = settings();
    if (server) workspace.connect(server);
    else workspace.disconnect();
});

ipcMain.handle('shell:connect', async (event, address) => {
    if (!fromShell(event)) return null;
    try {
        const server = await check(serverAddress(address || DEMO));
        remember({ server });
        workspace.connect(server);
        return null;
    } catch (error) {
        return error.message;
    }
});

ipcMain.on('shell:act', (event, action, value) => {
    if (!fromShell(event)) return;
    if (action === 'app') workspace.pick(value);
    else if (action === 'back') workspace.back();
    else if (action === 'forward') workspace.forward();
    else if (action === 'reload') workspace.reload();
    else if (action === 'retry') workspace.retry();
    else if (action === 'server') void changeServer();
    else if (action === 'reveal') workspace.reveal(value);
    else if (action === 'website') void shell.openExternal('https://github.com/svenhaveman/megawerk#quick-install');
});
