// @ts-check
// Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md): the small "Send to a TV"
// button the four screens (lobby, projector, classroom, Journey) show on a PHONE,
// linking to the phone page awana.kvbchurch.org/tv/send/?screen=<id>. ONE copy:
// the lobby bundles it (src/main.jsx, src/presentation/main.jsx); the classroom
// and Journey load a byte copy beside their scripts (scripts/family-assets.mjs).
// No imports, so a copy is one file. The screen ids are shared/sendToTv.js's;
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
 * Add the button for `screen` when this page is a phone's; it follows the window's
 * width (a phone turned sideways may pass 900 px). Returns the link, or null.
 * @param {string} screen  one of shared/sendToTv.js TV_SCREENS' ids
 * @param {any} [win]
 */
export function mountSendToTvButton(screen, win = typeof window === 'undefined' ? null : window) {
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
  // charcoal on cream with a hard edge, bottom centre, over everything, no motion.
  const s = a.style;
  s.position = 'fixed';
  s.left = '50%';
  s.bottom = 'max(12px, env(safe-area-inset-bottom))';
  s.transform = 'translateX(-50%)';
  s.zIndex = '2147483000';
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
  const fit = () => { s.display = sendToTvWanted(sendToTvEnv(win)) ? 'block' : 'none'; };
  fit();
  win.addEventListener('resize', fit);
  return a;
}
