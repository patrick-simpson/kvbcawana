// Driving the pages: offscreen windows (never shown, never the screen captured), muted,
// on the real origin through the harness's session, and small helpers to wait, read,
// click, type, point and photograph (capturePage only).
const fs = require('fs');
const path = require('path');
const { BrowserWindow, session: electronSession } = require('electron');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ORIGIN = 'https://cast.kvbchurch.org';

/** A session (partition) that trusts only our certificate for cast.kvbchurch.org and never reaches the church's real services. */
function partition(name, blocked) {
  const ses = electronSession.fromPartition(name);
  ses.setCertificateVerifyProc((req, cb) => cb(req.hostname === 'cast.kvbchurch.org' ? 0 : -3));
  ses.webRequest.onBeforeRequest((d, cb) => {
    let host = '';
    try { host = new URL(d.url).hostname; } catch { /* data: and blob: */ }
    const prod = (host.endsWith('kvbchurch.org') && host !== 'cast.kvbchurch.org') || host.endsWith('workers.dev') || host.endsWith('pages.dev');
    if (prod) blocked.push(d.url);
    cb({ cancel: prod });
  });
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  return ses;
}

/**
 * An offscreen window on the real Cast preload.
 * @param {{ w: number, h: number, part: string, preload?: string, log: Function, name: string, errors: string[] }} o
 */
function open({ w, h, part, preload, log, name, errors }) {
  const bw = new BrowserWindow({
    show: false, width: w, height: h, useContentSize: true, enableLargerThanScreen: true, paintWhenInitiallyHidden: true,
    webPreferences: { partition: part, preload, contextIsolation: true, sandbox: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false },
  });
  bw.setContentSize(w, h);
  bw.webContents.setFrameRate(30);
  bw.webContents.setAudioMuted(true);
  bw.webContents.on('console-message', (e) => {
    const level = e.level || '';
    if ((level === 'error' || level === 'warning') && !String(e.message).includes('Electron Security Warning')) {
      const line = `${name}: ${e.message}`;
      errors.push(line);
      log('  page', line.slice(0, 300));
    }
  });
  bw.webContents.on('render-process-gone', (_e, d) => { errors.push(`${name}: renderer gone ${d.reason}`); log(`  ${name}: renderer gone`, d.reason); });
  bw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return bw;
}

function pageApi(bw, { shots, log }) {
  const js = (code) => bw.webContents.executeJavaScript(code, true);
  const api = {
    bw,
    js,
    async until(code, { ms = 15000, every = 150, what = code } = {}) {
      const end = Date.now() + ms;
      let last;
      while (Date.now() < end) {
        try { last = await js(code); if (last) return last; } catch (e) { last = e.message; }
        await wait(every);
      }
      throw new Error(`timed out (${ms} ms) waiting for: ${String(what).slice(0, 200)} (last: ${JSON.stringify(last)})`);
    },
    click: (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.click(); return true; })()`),
    clickText: (sel, words) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => b.offsetParent !== null && b.textContent.trim().includes(${JSON.stringify(words)})); if (!e) throw new Error('no ' + ${JSON.stringify(sel)} + ' saying ' + ${JSON.stringify(words)}); e.click(); return true; })()`),
    text: (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`),
    key: (key, mods = {}) => js(`(() => { const t = document.activeElement || document.body; const o = { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ctrlKey: ${Boolean(mods.ctrl)}, shiftKey: ${Boolean(mods.shift)}, altKey: ${Boolean(mods.alt)} }; t.dispatchEvent(new KeyboardEvent('keydown', o)); t.dispatchEvent(new KeyboardEvent('keyup', o)); return true; })()`),
    /** Real input events (Chromium's own), for typing into an editable box. */
    async type(words) {
      for (const ch of words) {
        bw.webContents.sendInputEvent({ type: 'char', keyCode: ch });
        await wait(8);
      }
    },
    async sendKey(keyCode, modifiers = []) {
      bw.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      bw.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await wait(30);
    },
    /** Synthetic pointer events on whatever is at (x, y) (offscreen windows take no real mouse). */
    pointer: (type, x, y, mods = {}) => js(`(() => {
      const at = document.elementFromPoint(${x}, ${y});
      const t = ${JSON.stringify(type)} === 'pointerdown' || ${JSON.stringify(type)} === 'dblclick' || ${JSON.stringify(type)} === 'click' ? at : (window.__ptrTarget || at);
      if (${JSON.stringify(type)} === 'pointerdown') window.__ptrTarget = at;
      const E = ${JSON.stringify(type)}.startsWith('pointer') ? PointerEvent : MouseEvent;
      t.dispatchEvent(new E(${JSON.stringify(type)}, { bubbles: true, cancelable: true, composed: true, clientX: ${x}, clientY: ${y}, button: 0, buttons: ${type === 'pointerup' || type === 'click' ? 0 : 1}, pointerId: 1, pointerType: 'mouse', isPrimary: true, detail: ${type === 'dblclick' ? 2 : 1}, shiftKey: ${Boolean(mods.shift)}, altKey: ${Boolean(mods.alt)} }));
      return at ? at.className || at.tagName : null;
    })()`),
    async drag(from, to, { steps = 8, mods = {} } = {}) {
      await api.pointer('pointerdown', from.x, from.y, mods);
      for (let i = 1; i <= steps; i += 1) {
        await api.pointer('pointermove', Math.round(from.x + ((to.x - from.x) * i) / steps), Math.round(from.y + ((to.y - from.y) * i) / steps), mods);
        await wait(16);
      }
      await api.pointer('pointerup', to.x, to.y, mods);
    },
    /** Chromium's own mouse input (pointer capture, hit testing, focus all real). */
    async mouse(type, x, y, { clickCount = 1, modifiers = [] } = {}) {
      bw.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount, modifiers });
      await wait(type === 'mouseMove' ? 16 : 40);
    },
    async realClick(x, y, { count = 1, modifiers = [] } = {}) {
      await api.mouse('mouseMove', x, y, { modifiers });
      for (let c = 1; c <= count; c += 1) {
        await api.mouse('mouseDown', x, y, { clickCount: c, modifiers });
        await api.mouse('mouseUp', x, y, { clickCount: c, modifiers });
      }
    },
    async realDrag(from, to, { steps = 10, modifiers = [] } = {}) {
      await api.mouse('mouseMove', from.x, from.y, { modifiers });
      await api.mouse('mouseDown', from.x, from.y, { modifiers });
      for (let i = 1; i <= steps; i += 1) await api.mouse('mouseMove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps, { modifiers: [...modifiers, 'leftButtonDown'] });
      await wait(60);
      await api.mouse('mouseUp', to.x, to.y, { modifiers });
    },
    rect: (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, l: r.x, t: r.y, w: r.width, h: r.height }; })()`),
    /** The page's next file picker answers with these harness files (/__e2e/<name>), no dialog ever opens. */
    async queueFiles(...files) {
      await js(`(async () => {
        if (!window.__e2eFiles) {
          window.__e2eFiles = [];
          const click = HTMLInputElement.prototype.click;
          HTMLInputElement.prototype.click = function () {
            if (this.type !== 'file') return click.call(this);
            const f = window.__e2eFiles.shift();
            if (!f) { this.dispatchEvent(new Event('cancel')); return undefined; }
            const dt = new DataTransfer(); dt.items.add(f); this.files = dt.files;
            this.dispatchEvent(new Event('input', { bubbles: true }));
            this.dispatchEvent(new Event('change', { bubbles: true }));
            return undefined;
          };
          HTMLInputElement.prototype.showPicker = function () { this.click(); };
        }
        for (const [name, type] of ${JSON.stringify(files.map((f) => [f.name, f.type]))}) {
          const b = await (await fetch('/__e2e/' + encodeURIComponent(name))).blob();
          window.__e2eFiles.push(new File([b], name, { type }));
        }
        return window.__e2eFiles.length;
      })()`);
    },
    async snap(name) {
      try { await js('document.getAnimations().forEach((a) => { try { a.finish(); } catch {} })'); } catch { /* none */ }
      bw.webContents.invalidate();
      await wait(350);
      const img = await bw.webContents.capturePage();
      const file = path.join(shots, `${name}.png`);
      fs.writeFileSync(file, img.toPNG());
      log('  shot', file);
      return file;
    },
    /** A capture as a NativeImage (for comparing pixels). */
    async capture(rect) {
      bw.webContents.invalidate();
      await wait(250);
      return bw.webContents.capturePage(rect);
    },
    load: (url) => bw.loadURL(`${ORIGIN}${url}`),
  };
  return api;
}

module.exports = { wait, partition, open, pageApi, ORIGIN };
