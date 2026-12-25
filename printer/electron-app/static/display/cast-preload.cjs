// The Cast windows' one bridge (11.0.0, owner 2026-11-09): Cast lives on its own site,
// https://cast.kvbchurch.org, and the lobby's sign-in does not cross origins, so the TV
// page (site/cast/screen/screen.js) and the Cast desk (site/cast/desk/desk.js, the
// back-of-house window, cast-desk.js) ask the app for this computer's own sign-in with
// window.awanaCastHost.session(), and the TV page says it went unused an hour with
// window.awanaCastHost.idle() (11.6.0); both may have a PowerPoint made into slides here
// (slides, convertSlides for the desk, convertRemote for the TV; owner 2026-11-29). Exposed on Cast's own origin only; the main process
// checks the caller again (display.js castSession, screens.js castHostAllowed: the TV
// window only on /screen/, the desk window only on /desk/) and answers nothing to any
// other window, frame or page. Sandboxed, so CommonJS.
const { contextBridge, ipcRenderer } = require('electron');

if (window.location.origin === 'https://cast.kvbchurch.org') {
  contextBridge.exposeInMainWorld('awanaCastHost', {
    session: () => ipcRenderer.invoke('cast:session'),
    // A JPEG data URL snapshot of the Cast TV (the desk window only), or null.
    preview: () => ipcRenderer.invoke('cast:preview'),
    // Cast unused an hour (the TV page only, 11.6.0): the app turns Cast off as the tray does.
    idle: () => ipcRenderer.invoke('cast:idle'),
    // PowerPoint made into slides on this computer (owner 2026-11-29; slides-local.js):
    // whether it can ({local}, the TV and the desk), the desk's own file ({ok, pdf} or
    // {ok: false, reason}; the desk only), a phone's upload the Worker rang about ({ok}; the TV only).
    slides: () => ipcRenderer.invoke('cast:slides'),
    convertSlides: (bytes, name) => ipcRenderer.invoke('cast:convert-slides', bytes, name),
    convertRemote: (id) => ipcRenderer.invoke('cast:convert-remote', id),
    // A PowerPoint imported as editable slides (KVBC Awana 12; deck-import.js; the desk only):
    // {ok, deck, backgrounds: Uint8Array[] (PNG, one a slide), report} or {ok: false, reason}.
    importDeck: (bytes, name) => ipcRenderer.invoke('cast:import-deck', bytes, name),
    // The desk's Monitors page (the desk window only, 11.7.0): every monitor, set the TV
    // picture's or the controls' ({tv: id} / {desk: id | 'auto'}), flash each one's number.
    monitors: () => ipcRenderer.invoke('cast:monitors'),
    setMonitors: (patch) => ipcRenderer.invoke('cast:set-monitors', patch),
    identify: () => ipcRenderer.invoke('cast:identify'),
    // Clicker mode (owner 2026-12-02, the desk window only; cast-clicker.js): the church's
    // clicker drives Next / Back / Black whichever window has focus. clicker(true | false) ->
    // {ok, on} or {ok: false, reason}; onClicker(fn) hears each press ('next' | 'back' | 'black').
    clicker: (on) => ipcRenderer.invoke('cast:clicker', on === true),
    onClicker: (fn) => {
      if (typeof fn !== 'function') return;
      ipcRenderer.removeAllListeners('cast:clicker-key');
      ipcRenderer.on('cast:clicker-key', (_event, press) => { if (press === 'next' || press === 'back' || press === 'black') fn(press); });
    },
    // Clicker mode ended by the app (the tray, or 30 minutes with no press): fn('tray' | 'idle').
    onClickerOff: (fn) => {
      if (typeof fn !== 'function') return;
      ipcRenderer.removeAllListeners('cast:clicker-off');
      ipcRenderer.on('cast:clicker-off', (_event, why) => fn(why === 'idle' ? 'idle' : 'tray'));
    },
    // 'mica' when the desk window has the Mica material, else ''.
    material: (process.argv.find((a) => a.startsWith('--awana-cast-material=')) || '').slice('--awana-cast-material='.length) === 'mica' ? 'mica' : '',
  });
}
