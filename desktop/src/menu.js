import { app, clipboard, Menu, shell } from 'electron';
import { APPS, opensOutside } from './routes.js';

const mac = process.platform === 'darwin';

export function buildMenu(workspace, changeServer) {
    const appItems = APPS.map(({ key, name }, index) => ({
        label: key === 'settings' ? 'Settings' : name,
        accelerator: key === 'settings' ? 'CmdOrCtrl+,' : `CmdOrCtrl+${index + 1}`,
        click: () => {
            workspace.show();
            if (workspace.active !== key) workspace.pick(key);
        },
    }));
    Menu.setApplicationMenu(
        Menu.buildFromTemplate([
            ...(mac
                ? [
                      {
                          label: app.name,
                          submenu: [
                              { role: 'about' },
                              { type: 'separator' },
                              { label: 'Change Server…', click: changeServer },
                              { type: 'separator' },
                              { role: 'services' },
                              { type: 'separator' },
                              { role: 'hide' },
                              { role: 'hideOthers' },
                              { role: 'unhide' },
                              { type: 'separator' },
                              { role: 'quit' },
                          ],
                      },
                  ]
                : [{ label: 'File', submenu: [{ label: 'Change Server…', click: changeServer }, { type: 'separator' }, { role: 'quit' }] }]),
            { role: 'editMenu' },
            {
                label: 'Go',
                submenu: [
                    { label: 'Back', accelerator: 'CmdOrCtrl+Left', registerAccelerator: false, click: () => workspace.back() },
                    { label: 'Forward', accelerator: 'CmdOrCtrl+Right', registerAccelerator: false, click: () => workspace.forward() },
                    { type: 'separator' },
                    ...appItems,
                ],
            },
            {
                label: 'View',
                submenu: [
                    { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => workspace.reload() },
                    { type: 'separator' },
                    { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => workspace.page?.setZoomLevel(0) },
                    {
                        label: 'Zoom In',
                        accelerator: 'CmdOrCtrl+Plus',
                        click: () => workspace.page?.setZoomLevel(workspace.page.getZoomLevel() + 0.5),
                    },
                    { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => workspace.page?.setZoomLevel(workspace.page.getZoomLevel() - 0.5) },
                    { type: 'separator' },
                    { role: 'togglefullscreen' },
                    ...(app.isPackaged
                        ? []
                        : [
                              {
                                  label: 'Developer Tools',
                                  accelerator: 'Alt+CmdOrCtrl+I',
                                  click: () => workspace.page?.openDevTools({ mode: 'detach' }),
                              },
                          ]),
                ],
            },
            { role: 'windowMenu' },
            {
                role: 'help',
                submenu: [
                    { label: 'MegaWerk Help', click: () => workspace.server && shell.openExternal(`${workspace.server}/help`) },
                    { label: 'Source Code', click: () => shell.openExternal('https://github.com/svenhaveman/megawerk') },
                ],
            },
        ]),
    );
}

/** Right-clicking text, a link or a picture, where the page has no menu of its own. */
export function contextMenu(contents, params, window) {
    const items = [];
    for (const suggestion of params.dictionarySuggestions.slice(0, 4))
        items.push({ label: suggestion, click: () => contents.replaceMisspelling(suggestion) });
    if (params.misspelledWord)
        items.push(
            { label: 'Add to Dictionary', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
            { type: 'separator' },
        );
    if (params.linkURL && opensOutside(params.linkURL))
        items.push({ label: 'Copy Link', click: () => clipboard.writeText(params.linkURL) }, { type: 'separator' });
    if (params.mediaType === 'image')
        items.push({ label: 'Copy Image', click: () => contents.copyImageAt(params.x, params.y) }, { type: 'separator' });
    if (params.isEditable)
        items.push(
            { role: 'cut', enabled: params.editFlags.canCut },
            { role: 'copy', enabled: params.editFlags.canCopy },
            { role: 'paste' },
            { role: 'pasteAndMatchStyle' },
            { role: 'selectAll' },
        );
    else if (params.selectionText.trim()) items.push({ role: 'copy' });
    if (items.at(-1)?.type === 'separator') items.pop();
    if (items.length) Menu.buildFromTemplate(items).popup({ window });
}
