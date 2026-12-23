// For the window around the pages (the rail, the bar, connecting). Only ever loaded with our own shell/index.html.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shell', {
    onState: (callback) => ipcRenderer.on('shell:state', (_event, state) => callback(state)),
    onDownload: (callback) => ipcRenderer.on('shell:download', (_event, download) => callback(download)),
    ready: () => ipcRenderer.send('shell:ready'),
    connect: (address) => ipcRenderer.invoke('shell:connect', String(address)),
    act: (action, value) => ipcRenderer.send('shell:act', String(action), value === undefined ? undefined : String(value)),
});
