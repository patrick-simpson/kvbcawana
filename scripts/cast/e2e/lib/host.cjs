// The main-process half of KVBC Awana's Cast bridge, for the click-through. The pages get
// the REAL preload (printer/electron-app/static/display/cast-preload.cjs, unchanged); its
// IPC channels are answered here the way display.js answers them, with the REAL modules
// doing the work: screens.js castHostAllowed checks every caller (the TV window only on
// /screen/, the desk window only on /desk/, top frames only), slides-local.js and
// deck-import.js drive this computer's own PowerPoint, cast-preview.js rate-limits the TV
// miniature. display.js itself is not loaded: it needs the whole app (tray, config, the
// lobby window); what it adds around these handlers is "is Cast the chosen screen", which
// is always true here.
const path = require('path');
const { ipcMain } = require('electron');
const { REPO } = require('./worker.cjs');

const APP = path.join(REPO, 'printer', 'electron-app');
const { castHostAllowed, CAST_ORIGIN } = require(path.join(APP, 'src', 'display', 'screens.js'));
const { createSlidesLocal } = require(path.join(APP, 'src', 'display', 'slides-local.js'));
const { createDeckImport } = require(path.join(APP, 'src', 'display', 'deck-import.js'));
const { createCastPreview } = require(path.join(APP, 'src', 'display', 'cast-preview.js'));

const PRELOAD = path.join(APP, 'static', 'display', 'cast-preload.cjs');
const CONV_ID_RE = /^[a-z0-9]{8,40}$/i;

/**
 * @param {{ session: () => string, workerBase: string, log: Function }} o
 */
function createHost({ session, workerBase, log }) {
  const wins = { tv: null, desk: null };
  const calls = []; // [{ channel, from, allowed }]
  const idle = [];
  // slides-local reads a phone's upload from Cast's own /api: here that is the local Worker.
  const fetchLocal = (url, init) => globalThis.fetch(String(url).replace(`${CAST_ORIGIN}/api`, workerBase), init);
  const slides = createSlidesLocal({ log: (...a) => log('slides-local:', ...a), fetch: fetchLocal });
  const deckImport = createDeckImport({ log: (...a) => log('deck-import:', ...a), powerPointAvailable: () => slides.powerPointAvailable(), ...(slides.queued ? { queued: slides.queued } : {}) });
  const preview = createCastPreview({
    now: Date.now,
    capture: async () => {
      const tv = wins.tv;
      if (!tv || tv.isDestroyed()) return null;
      const img = await tv.webContents.capturePage();
      const s = img.getSize();
      const small = s.width > 640 ? img.resize({ width: 640 }) : img;
      return `data:image/jpeg;base64,${small.toJPEG(70).toString('base64')}`;
    },
  });

  const who = (event, kind) => {
    const frame = event.senderFrame;
    const isTv = Boolean(wins.tv && !wins.tv.isDestroyed() && event.sender === wins.tv.webContents);
    const isDesk = Boolean(wins.desk && !wins.desk.isDestroyed() && event.sender === wins.desk.webContents);
    const args = { isTopFrame: Boolean(frame && !frame.parent), frameUrl: frame ? frame.url : '' };
    if (kind === 'tv') return castHostAllowed({ fromCastWindow: isTv, fromDeskWindow: false, ...args });
    if (kind === 'desk') return castHostAllowed({ fromCastWindow: false, fromDeskWindow: isDesk, ...args });
    return castHostAllowed({ fromCastWindow: isTv, fromDeskWindow: false, ...args }) || castHostAllowed({ fromCastWindow: false, fromDeskWindow: isDesk, ...args });
  };
  const note = (channel, ok) => { calls.push({ channel, allowed: ok, at: Date.now() }); return ok; };

  const handlers = {
    'cast:session': (e) => (note('cast:session', who(e, 'either')) ? session() : null),
    'cast:preview': async (e) => (note('cast:preview', who(e, 'desk')) ? preview.get() : null),
    'cast:idle': (e) => { if (!note('cast:idle', who(e, 'tv'))) return false; idle.push(Date.now()); return true; },
    'cast:slides': async (e) => {
      if (!note('cast:slides', who(e, 'either'))) return { local: false };
      try { return { local: (await slides.powerPointAvailable()) === true }; } catch { return { local: false }; }
    },
    'cast:convert-slides': async (e, bytes, name) => (note('cast:convert-slides', who(e, 'desk')) ? slides.convertSlides(bytes, name) : { ok: false, reason: 'refused' }),
    'cast:convert-remote': async (e, id) => {
      if (!note('cast:convert-remote', who(e, 'tv')) || typeof id !== 'string' || !CONV_ID_RE.test(id)) return { ok: false };
      const r = await slides.convertRemote(id, { base: `${CAST_ORIGIN}/api`, session: session() });
      return { ok: r.ok === true };
    },
    'cast:import-deck': async (e, bytes, name) => {
      if (!note('cast:import-deck', who(e, 'desk'))) return { ok: false, reason: 'refused' };
      const t0 = Date.now();
      const r = await deckImport.importDeck(bytes, name);
      log('host: import-deck', name, r.ok ? `ok, ${r.deck.slides.length} slides` : `failed: ${r.reason}`, `${Date.now() - t0} ms`);
      if (!r.ok) return { ok: false, reason: r.reason };
      return { ok: true, deck: r.deck, report: r.report, backgrounds: r.backgrounds.map((b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength)) };
    },
    'cast:monitors': (e) => (note('cast:monitors', who(e, 'desk')) ? { monitors: [], tv: null, desk: 'auto' } : null),
    'cast:set-monitors': (e) => (note('cast:set-monitors', who(e, 'desk')) ? { ok: false } : null),
    'cast:identify': (e) => note('cast:identify', who(e, 'desk')),
  };
  for (const [ch, fn] of Object.entries(handlers)) ipcMain.handle(ch, fn);

  return { wins, calls, idle, PRELOAD, deckImport, slides };
}

module.exports = { createHost, PRELOAD };
