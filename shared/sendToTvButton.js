// @ts-check
// Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md): the small "Send to a TV"
// button the four screens (lobby, projector, classroom, Journey) show on a PHONE,
// linking to the phone page awana.kvbchurch.org/tv/send/?screen=<id>. ONE copy:
// the lobby bundles it (src/main.jsx, src/presentation/main.jsx); the classroom
// and Journey load a byte copy beside their scripts (scripts/family-assets.mjs).
// No imports, so a copy is one file. The projector has its own touch menu, so it
// lists the link there (sendToTvInMenu) instead of a button over the wall. The screen ids are shared/sendToTv.js's;
// this file only carries the one its page hands it.
//
// It shows ONLY on a phone-like device: a coarse pointer AND a narrow window,
// never in the KVBC Awana app (Electron's user agent, or Cast's bridge), never in
// configure mode (?configure=1), never framed (Journey and the classroom frame
// the lobby; the home page frames the showcase twins), never on the settings
// page. The real TVs are fine pointers and wide windows, so they never see it.

/** Wider than this is not a phone. */
export const SEND_TO_TV_MAX_WIDTH = 900;

/**
 * Whether this page shows the button. Pure.
 * @param {{ coarse?: boolean, width?: number, userAgent?: string, search?: string, framed?: boolean, settingsPage?: boolean, castHost?: boolean }} env
 */
export function sendToTvWanted(env) {
  const e = env || {};
  if (e.coarse !== true) return false;
  if (!(typeof e.width === 'number' && e.width > 0 && e.width <= SEND_TO_TV_MAX_WIDTH)) return false;
  if (/\bElectron\//.test(String(e.userAgent || ''))) return false;
  if (e.castHost === true || e.framed !== false || e.settingsPage === true) return false;
  try {
    if (new URLSearchParams(String(e.search || '')).get('configure') === '1') return false;
  } catch { return false; }
  return true;
}

/**
 * The TV picture on a phone (owner 2026-12-09: "the real TV picture, fitted cleanly"):
 * a page that frames itself draws the 1920x1080 TV at its own size and scales it down
 * to fit, letterboxed, so the phone shows exactly what the TV shows, only smaller.
 */
export const TV_FRAME = Object.freeze({ width: 1920, height: 1080 });
/** The letterbox room the button needs beside or under a framed picture, px a side. */
export const SEND_TO_TV_ROOM = 64;

/**
 * How a 1920x1080 TV picture fits a `width` x `height` window: `scale` (centred), and,
 * when the button is shown (`button`), which letterbox bar holds it ('bottom' or 'side')
 * and how deep that bar is (`room`, px). The picture shrinks only when no bar has room
 * for the button (a window close to 16:9), so the button never covers it. Pure.
 * @param {number} width
 * @param {number} height
 * @param {boolean} [button]
 * @returns {{ scale: number, bar: 'bottom'|'side'|null, room: number }}
 */
export function tvFrameFit(width, height, button = false) {
  const W = TV_FRAME.width;
  const H = TV_FRAME.height;
  if (!(width > 0 && height > 0)) return { scale: 1, bar: null, room: 0 };
  if (!button) return { scale: Math.min(width / W, height / H), bar: null, room: 0 };
  const under = Math.max(0, Math.min(width / W, (height - 2 * SEND_TO_TV_ROOM) / H));
  const beside = Math.max(0, Math.min((width - 2 * SEND_TO_TV_ROOM) / W, height / H));
  if (under >= beside) return { scale: under, bar: 'bottom', room: (height - H * under) / 2 };
  return { scale: beside, bar: 'side', room: (width - W * beside) / 2 };
}

/** The phone page for this screen, or '' for an id that is not a plain word. @param {unknown} screen */
export function sendToTvHref(screen) {
  return typeof screen === 'string' && /^[a-z]{1,20}$/.test(screen) ? `/tv/send/?screen=${screen}` : '';
}

/**
 * This page's facts, read once. Never throws.
 * @param {any} win
 */
export function sendToTvEnv(win) {
  /** @param {() => boolean} read @param {boolean} fallback */
  const fact = (read, fallback) => { try { return read(); } catch { return fallback; } };
  const framed = fact(() => win.top !== win, true);
  const coarse = fact(() => !!win.matchMedia && win.matchMedia('(pointer: coarse)').matches === true, false);
  const settingsPage = fact(() => win.document.querySelector('meta[name="awana-page"]')?.getAttribute('content') === 'settings', false);
  return {
    coarse,
    width: Number(win.innerWidth) || 0,
    userAgent: String(win.navigator?.userAgent || ''),
    search: String(win.location?.search || ''),
    framed,
    settingsPage,
    castHost: !!win.awanaCastHost,
  };
}

/**
 * The link for a page's own touch menu (the projector's Projector menu): '' unless
 * the page is a touch device outside the app, a frame and configure mode. Any width:
 * a menu covers nothing.
 * @param {string} screen
 * @param {any} [win]
 */
export function sendToTvInMenu(screen, win = typeof window === 'undefined' ? null : window) {
  if (!win) return '';
  return sendToTvWanted({ ...sendToTvEnv(win), width: SEND_TO_TV_MAX_WIDTH }) ? sendToTvHref(screen) : '';
}

/**
 * Add the button for `screen` when this page is a phone's; it follows the window's
 * width (a phone turned sideways may pass 900 px). Returns the link, or null.
 * It sits low in the page's stacking order (`zIndex`, each page picks one under its own
 * panels, cards, menus and toasts), so it never covers or steals a tap from them.
 * @param {string} screen  one of shared/sendToTv.js TV_SCREENS' ids
 * @param {any} [win]
 * A page that draws the TV picture letterboxed (`frame: true`, tvFrameFit) has the
 * button in a letterbox bar, under the picture or beside it, never over it.
 * @param {{ zIndex?: number, frame?: boolean }} [opts]
 */
export function mountSendToTvButton(screen, win = typeof window === 'undefined' ? null : window, { zIndex = 20, frame = false } = {}) {
  const href = sendToTvHref(screen);
  if (!win || !href || !win.document?.body) return null;
  // Everything but the width is decided once (a TV, the app, a frame, configure mode:
  // nothing is added); the width is followed below.
  if (!sendToTvWanted({ ...sendToTvEnv(win), width: SEND_TO_TV_MAX_WIDTH })) return null;
  const doc = win.document;
  const a = doc.createElement('a');
  a.id = 'send-to-tv';
  a.href = href;
  a.textContent = 'Send to a TV';
  a.setAttribute('aria-label', 'Send this screen to a TV');
  // Inline styles through the style object (allowed by the pages' policies), flat:
  // charcoal on cream with a hard edge, bottom centre, under the page's own controls, no motion.
  const s = a.style;
  s.position = 'fixed';
  s.left = '50%';
  s.bottom = 'max(12px, env(safe-area-inset-bottom))';
  s.transform = 'translateX(-50%)';
  s.zIndex = String(Math.max(0, Math.floor(Number(zIndex) || 0)));
  s.padding = '12px 18px';
  s.minHeight = '44px';
  s.boxSizing = 'border-box';
  s.borderRadius = '999px';
  s.border = '2px solid #3A332A';
  s.background = '#F6F2EA';
  s.color = '#3A332A';
  s.font = '600 16px/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  s.textDecoration = 'none';
  s.whiteSpace = 'nowrap';
  s.boxShadow = '2px 2px 0 #3A332A';
  doc.body.appendChild(a);
  const bottomCentre = () => {
    s.left = '50%';
    s.right = 'auto';
    s.bottom = 'max(12px, env(safe-area-inset-bottom))';
    s.transform = 'translateX(-50%)';
    s.width = 'auto';
    s.padding = '12px 18px';
    s.font = '600 16px/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    s.whiteSpace = 'nowrap';
    s.textAlign = 'center';
  };
  const fit = () => {
    const wanted = sendToTvWanted(sendToTvEnv(win));
    s.display = wanted ? 'block' : 'none';
    if (!frame || !wanted) return;
    const { bar, room } = tvFrameFit(Number(win.innerWidth) || 0, Number(win.innerHeight) || 0, true);
    if (bar !== 'side') { bottomCentre(); return; }
    // Beside the picture: in the right-hand bar, its words on two lines.
    const w = Math.max(44, Math.floor(room - 8));
    s.left = 'auto';
    s.right = `${Math.max(0, Math.floor((room - w) / 2))}px`;
    s.bottom = '12px';
    s.transform = 'none';
    s.width = `${w}px`;
    s.padding = '6px 4px';
    s.font = '600 13px/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    s.whiteSpace = 'normal';
    s.textAlign = 'center';
  };
  fit();
  win.addEventListener('resize', fit);
  return a;
}
