// The one window's whole bridge (static/window/index.html, docs/rules/printer-app.md "The window"):
// window.kvbc, these names and nothing else. Sandboxed, so CommonJS. The page shows what it is told and
// sends the NAME of what was pressed; src/app-window.js answers only this window's own top page, and every
// value is checked there as if a stranger sent it.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => { ipcRenderer.on(channel, (_event, value) => fn(value)); };

contextBridge.exposeInMainWorld('kvbc', {
  ready: () => ipcRenderer.send('window:ready'),
  onState: on('window:state'),
  onPage: on('window:page'),
  act: (name, value) => ipcRenderer.invoke('window:act', name, value),
  setup: {
    state: () => ipcRenderer.invoke('window:setup-state'),
    printers: () => ipcRenderer.invoke('window:setup-printers'),
    signIn: (passphrase) => ipcRenderer.invoke('window:setup-sign-in', passphrase),
    identify: () => ipcRenderer.invoke('window:setup-identify'),
    save: (patch) => ipcRenderer.invoke('window:setup-save', patch),
    finish: (choices) => ipcRenderer.invoke('window:setup-finish', choices),
  },
  owner: () => ipcRenderer.invoke('window:owner'),
  close: () => ipcRenderer.send('window:close'),
});
