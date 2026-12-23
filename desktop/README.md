# MegaWerk for your desktop

Every MegaWerk app in one window, connected to your own server (or to the demo on [megawerk.eu](https://megawerk.eu)). It's a small [Electron](https://www.electronjs.org) app around the web app, so there's nothing to update on the server and everything works the way it does in the browser.

What it adds:

- **Every app stays open.** Switch with the bar on the left or ⌘1 to ⌘9; a meeting goes on while you read your mail. A spreadsheet in Drive opens in Sheets, and Drive stays where it was.
- **Notifications** for new mail and events, and your unread mail on the app's icon, also when the window is closed (on a Mac).
- **Downloads** go straight to your Downloads folder. Links to other websites open in your own browser.
- **You stay signed in** per server: _Change Server…_ in the menu switches between them.

## Run it

You need Node.js 22 or newer.

```bash
cd desktop
npm install
npm start
```

## Make an app of it

```bash
npm run dist
```

This makes a `.dmg` on a Mac, an installer on Windows and an AppImage on Linux, in `desktop/dist`. So far only the Mac app (Apple silicon) has been tried.

It isn't signed with an Apple or Microsoft certificate. On the computer that built it, it just opens; on another Mac, allow it once under _System Settings → Privacy & Security → Open Anyway_. To sign it yourself, set `mac.identity` and `mac.hardenedRuntime` in `package.json` (see [electron-builder](https://www.electron.build/code-signing)).

## How it's put together

| File               | What it does                                                                           |
| ------------------ | -------------------------------------------------------------------------------------- |
| `src/main.js`      | Starts the app, makes the window, checks a server's address                            |
| `src/workspace.js` | The apps side by side: switching, links between them, meetings, downloads, permissions |
| `src/routes.js`    | Which page belongs to which app, and which addresses are allowed (tested: `npm test`)  |
| `src/preload.cjs`  | The only thing pages get from the app: open another app, unread mail, light or dark    |
| `src/shell/`       | The bar on the left, connecting, and the screen for when the server can't be reached   |

Pages run in Chromium's sandbox without access to Node.js. Only the server you connected to may use your camera, microphone, screen or notifications, and only `https://` addresses are accepted (except on this computer itself).

`npm run icon` draws `build/icon.png` again.
