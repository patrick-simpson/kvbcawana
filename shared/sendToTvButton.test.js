// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { SEND_TO_TV_MAX_WIDTH, SEND_TO_TV_ROOM, TV_FRAME, mountSendToTvButton, sendToTvEnv, sendToTvHref, sendToTvInMenu, sendToTvWanted, tvFrameFit } from './sendToTvButton.js';
import { TV_SCREENS } from './sendToTv.js';

const PHONE = {
  coarse: true,
  width: 412,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  search: '',
  framed: false,
  settingsPage: false,
  castHost: false,
};
const APP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) KVBC Awana/12.5.0 Chrome/130.0.6723.191 Electron/33.4.0 Safari/537.36';

describe('Send to a TV: the screens\' phone button (docs/SEND-TO-TV.md)', () => {
  it('shows on a phone: a coarse pointer and a narrow window', () => {
    expect(sendToTvWanted(PHONE)).toBe(true);
    expect(sendToTvWanted({ ...PHONE, width: SEND_TO_TV_MAX_WIDTH })).toBe(true);
    expect(SEND_TO_TV_MAX_WIDTH).toBe(900);
  });

  it('never on the real TVs: a fine pointer, a wide window, the KVBC Awana app', () => {
    // The lobby computer, a projector, the classroom PC, a Journey kiosk: a mouse, 1080p, Electron.
    expect(sendToTvWanted({ ...PHONE, coarse: false, width: 1920, userAgent: APP_UA })).toBe(false);
    expect(sendToTvWanted({ ...PHONE, coarse: false })).toBe(false);
    expect(sendToTvWanted({ ...PHONE, width: 1920 })).toBe(false);   // a touch TV or a tablet sideways
    expect(sendToTvWanted({ ...PHONE, width: 901 })).toBe(false);
    expect(sendToTvWanted({ ...PHONE, userAgent: APP_UA })).toBe(false);   // the app on a touch screen
    expect(sendToTvWanted({ ...PHONE, castHost: true })).toBe(false);
  });

  it('never framed, in configure mode or on the settings page', () => {
    expect(sendToTvWanted({ ...PHONE, framed: true })).toBe(false);
    expect(sendToTvWanted({ ...PHONE, search: '?configure=1' })).toBe(false);
    expect(sendToTvWanted({ ...PHONE, search: '?club=sparks&configure=1' })).toBe(false);
    expect(sendToTvWanted({ ...PHONE, search: '?club=sparks' })).toBe(true);
    expect(sendToTvWanted({ ...PHONE, settingsPage: true })).toBe(false);
  });

  it('unknown facts mean no button', () => {
    expect(sendToTvWanted({})).toBe(false);
    expect(sendToTvWanted(/** @type {any} */ (null))).toBe(false);
    expect(sendToTvWanted({ ...PHONE, width: 0 })).toBe(false);
    expect(sendToTvWanted({ ...PHONE, framed: undefined })).toBe(false);
  });

  it('links each screen to the phone page with that screen picked', () => {
    for (const s of TV_SCREENS) expect(sendToTvHref(s.id)).toBe(`/tv/send/?screen=${s.id}`);
    expect(sendToTvHref('<x>')).toBe('');
    expect(sendToTvHref('')).toBe('');
    expect(sendToTvHref(undefined)).toBe('');
  });

  /** A stand-in window: jsdom's document with the facts a test picks. */
  const fakeWin = (o = {}) => {
    const listeners = {};
    const win = {
      document,
      innerWidth: 412,
      navigator: { userAgent: PHONE.userAgent },
      location: { search: '' },
      matchMedia: () => ({ matches: true }),
      addEventListener: (type, fn) => { listeners[type] = fn; },
      listeners,
      ...o,
    };
    if (!('top' in o)) win.top = win;
    return win;
  };

  it('reads the page: framed, the settings page meta, Cast\'s bridge', () => {
    const win = fakeWin();
    expect(sendToTvEnv(win)).toMatchObject({ coarse: true, width: 412, framed: false, settingsPage: false, castHost: false });
    expect(sendToTvEnv(fakeWin({ top: {} })).framed).toBe(true);
    expect(sendToTvEnv(fakeWin({ awanaCastHost: {} })).castHost).toBe(true);
    const meta = document.createElement('meta');
    meta.name = 'awana-page';
    meta.content = 'settings';
    document.head.appendChild(meta);
    try { expect(sendToTvEnv(win).settingsPage).toBe(true); } finally { meta.remove(); }
  });

  it('adds one link on a phone, follows the width, and nothing on a TV', () => {
    document.body.textContent = '';
    expect(mountSendToTvButton('lobby', fakeWin({ innerWidth: 1920, matchMedia: () => ({ matches: false }) }))).toBeNull();
    expect(mountSendToTvButton('lobby', fakeWin({ navigator: { userAgent: APP_UA } }))).toBeNull();
    expect(mountSendToTvButton('lobby', fakeWin({ top: {} }))).toBeNull();
    expect(mountSendToTvButton('lobby', fakeWin({ location: { search: '?configure=1' } }))).toBeNull();
    expect(document.getElementById('send-to-tv')).toBeNull();

    const win = fakeWin();
    const a = mountSendToTvButton('classroom', win);
    expect(a).not.toBeNull();
    expect(document.querySelectorAll('#send-to-tv')).toHaveLength(1);
    expect(a?.getAttribute('href')).toBe('/tv/send/?screen=classroom');
    expect(a?.textContent).toBe('Send to a TV');
    expect(a?.style.display).toBe('block');
    win.innerWidth = 915;
    win.listeners.resize();
    expect(a?.style.display).toBe('none');
    win.innerWidth = 412;
    win.listeners.resize();
    expect(a?.style.display).toBe('block');
    document.body.textContent = '';
  });

  it('sits as low as its page asks (under the page\'s own panels and menus)', () => {
    document.body.textContent = '';
    expect(mountSendToTvButton('lobby', fakeWin(), { zIndex: 20 })?.style.zIndex).toBe('20');
    document.body.textContent = '';
    expect(mountSendToTvButton('journey', fakeWin())?.style.zIndex).toBe('20');
    document.body.textContent = '';
  });

  it('a touch menu lists the link on any touch device outside the app, never on a TV', () => {
    expect(sendToTvInMenu('projector', fakeWin({ innerWidth: 1366 }))).toBe('/tv/send/?screen=projector');
    expect(sendToTvInMenu('projector', fakeWin({ navigator: { userAgent: APP_UA } }))).toBe('');
    expect(sendToTvInMenu('projector', fakeWin({ matchMedia: () => ({ matches: false }) }))).toBe('');
    expect(sendToTvInMenu('projector', fakeWin({ location: { search: '?configure=1' } }))).toBe('');
    expect(sendToTvInMenu('projector', null)).toBe('');
  });
});

describe('Send to a TV: the TV picture on a phone, and the button beside it (owner 2026-12-09)', () => {
  it('fits the 1920x1080 TV inside the window, contained', () => {
    expect(TV_FRAME).toEqual({ width: 1920, height: 1080 });
    for (const [w, h] of [[412, 839], [390, 664], [863, 360], [750, 340], [1024, 1366], [1366, 1024]]) {
      const { scale } = tvFrameFit(w, h);
      expect(1920 * scale).toBeLessThanOrEqual(w + 1e-9);
      expect(1080 * scale).toBeLessThanOrEqual(h + 1e-9);
      expect(Math.max(1920 * scale / w, 1080 * scale / h)).toBeCloseTo(1, 9);
    }
    expect(tvFrameFit(0, 0).scale).toBe(1);
  });

  it('leaves the button a letterbox bar: under the picture when tall, beside it when wide', () => {
    // A phone upright: the bar under the picture, the picture as wide as the phone.
    const up = tvFrameFit(412, 839, true);
    expect(up.bar).toBe('bottom');
    expect(up.scale).toBeCloseTo(412 / 1920, 9);
    expect(up.room).toBeGreaterThanOrEqual(SEND_TO_TV_ROOM);
    // Sideways: the bar beside it, the picture as tall as the phone.
    for (const [w, h] of [[750, 340], [863, 360]]) {
      const side = tvFrameFit(w, h, true);
      expect(side.bar).toBe('side');
      expect(side.scale).toBeCloseTo(h / 1080, 9);
      expect(side.room).toBeGreaterThanOrEqual(SEND_TO_TV_ROOM);
    }
    // A window close to 16:9: the picture gives up just enough for the bar.
    const tight = tvFrameFit(640, 360, true);
    expect(tight.room).toBeCloseTo(SEND_TO_TV_ROOM, 6);
    expect(1920 * tight.scale).toBeLessThanOrEqual(640);
  });

  it('a framed page puts the button in that bar, never over the picture', () => {
    document.body.textContent = '';
    const listeners = {};
    const win = {
      document, innerWidth: 412, innerHeight: 839, navigator: { userAgent: PHONE.userAgent }, location: { search: '' },
      matchMedia: () => ({ matches: true }), addEventListener: (type, fn) => { listeners[type] = fn; },
    };
    win.top = win;
    const a = mountSendToTvButton('lobby', win, { frame: true });
    expect(a?.style.left).toBe('50%');
    expect(a?.style.whiteSpace).toBe('nowrap');
    win.innerWidth = 750;
    win.innerHeight = 340;
    listeners.resize();
    const room = tvFrameFit(750, 340, true).room;
    expect(a?.style.left).toBe('auto');
    const width = Number.parseFloat(a?.style.width || '');
    const right = Number.parseFloat(a?.style.right || '');
    expect(width + right).toBeLessThanOrEqual(room);
    expect(width).toBeGreaterThanOrEqual(44);
    win.innerWidth = 412;
    win.innerHeight = 839;
    listeners.resize();
    expect(a?.style.left).toBe('50%');
    document.body.textContent = '';
  });
});
