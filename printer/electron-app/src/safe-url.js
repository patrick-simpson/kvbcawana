// Whether a link is safe to hand to shell.openExternal: a plain http(s) address with no
// control characters, no sign-in part and a sane length (the OS opens whatever scheme it is
// given, so a non-http scheme could launch a local program). Used by main.js, the display and
// the Cast desk. Local on purpose: it can run before the print server has loaded.
'use strict';

function isSafeExternalUrl(value) {
  const s = String(value == null ? '' : value).trim();
  if (!s || s.length > 2048) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return false;
  }
  try {
    const url = new URL(s);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (url.username || url.password) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens a link in the browser only if it is safe; never throws, never leaves a rejected promise.
 * @param {{ openExternal?: (u: string) => any }} shell @param {unknown} url
 */
function openExternalIfSafe(shell, url) {
  if (!isSafeExternalUrl(url)) return false;
  try {
    const p = shell.openExternal(String(url).trim());
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch { /* best effort */ }
  return true;
}

module.exports = { isSafeExternalUrl, openExternalIfSafe };
