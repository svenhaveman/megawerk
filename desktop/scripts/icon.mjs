/** Draws the app icon (build/icon.png, 1024×1024) from the MegaWerk cloud, with Electron itself: npm run icon. */
import { app, BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';

// macOS leaves a margin of 100 around an icon of 824.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(222 85% 57%)"/><stop offset="1" stop-color="hsl(224 78% 42%)"/></linearGradient></defs>
<rect x="100" y="100" width="824" height="824" rx="185" fill="url(#g)"/>
<path fill="#fff" transform="translate(222.4 209) scale(18.1)" d="M9.5 25.5a7 7 0 0 1-.9-13.94A9 9 0 0 1 26 12.8a6.4 6.4 0 0 1-1.5 12.7z"/></svg>`;

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
    const window = new BrowserWindow({
        width: 1024,
        height: 1024,
        useContentSize: true,
        show: false,
        frame: false,
        transparent: true,
        webPreferences: { offscreen: true },
    });
    await window.loadURL(`data:text/html,${encodeURIComponent(`<body style="margin:0;overflow:hidden">${svg}</body>`)}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const image = await window.webContents.capturePage();
    writeFileSync(new URL('../build/icon.png', import.meta.url), image.resize({ width: 1024, height: 1024 }).toPNG());
    console.log('build/icon.png', image.getSize());
    app.quit();
});
