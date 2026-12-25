// The small card's only bridge (src/corner-card.js): the words to show in, a press out, and how tall
// the card is. Sandboxed, so CommonJS. It sends names of buttons, never anything else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('corner', {
  onShow: (fn) => ipcRenderer.on('corner:show', (_event, card) => fn(card)),
  press: (which) => ipcRenderer.send('corner:press', which === 'main' ? 'main' : 'later'),
  size: (height) => ipcRenderer.send('corner:size', Number(height)),
});
