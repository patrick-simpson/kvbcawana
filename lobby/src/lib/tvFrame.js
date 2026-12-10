// @ts-check
// The TV picture on a phone or tablet (owner 2026-12-09: "the real TV picture,
// fitted cleanly ... exactly like the TV, only smaller"). On a touch screen
// app.css draws the stage at the TV's own 1920x1080 and scales it down to fit,
// centred and letterboxed (the `(pointer: coarse)` block), so every rule sized
// in px, vw/vh, u or a container query lays out as it does on a 1920x1080 TV.
// This keeps the one number CSS cannot work out, the scale, on <html> as
// --tv-scale, and leaves room in a letterbox bar for the Send to a TV button
// (shared/sendToTvButton.js tvFrameFit). A TV (a fine pointer) never runs it.
import { TV_FRAME, sendToTvEnv, sendToTvWanted, tvFrameFit } from '../../../shared/sendToTvButton.js';

/** The stage's unit inside the frame: 1% of the TV's 1920 px. */
export const TV_FRAME_U = TV_FRAME.width / 100;

/**
 * Keep --tv-scale on <html> for this window, from now on. Returns whether it runs.
 * @param {any} [win]
 */
export function startTvFrame(win = typeof window === 'undefined' ? null : window) {
  if (!win?.document?.documentElement || !win.matchMedia) return false;
  let coarse;
  try { coarse = win.matchMedia('(pointer: coarse)').matches === true; } catch { coarse = false; }
  if (!coarse) return false;
  // Never the KVBC Awana app (a church TV on a touch screen keeps the stage it
  // had), configure mode or the settings page: only a phone or tablet's browser.
  const env = sendToTvEnv(win);
  if (/\bElectron\//.test(env.userAgent) || env.castHost || env.settingsPage) return false;
  try {
    if (new URLSearchParams(env.search).get('configure') === '1') return false;
  } catch { return false; }
  const root = win.document.documentElement;
  root.classList.add('tv-frame');
  const update = () => {
    const button = sendToTvWanted(sendToTvEnv(win));
    const { scale } = tvFrameFit(Number(win.innerWidth) || 0, Number(win.innerHeight) || 0, button);
    root.style.setProperty('--tv-scale', String(Math.round(scale * 1e5) / 1e5));
  };
  update();
  win.addEventListener('resize', update);
  win.visualViewport?.addEventListener?.('resize', update);
  return true;
}
