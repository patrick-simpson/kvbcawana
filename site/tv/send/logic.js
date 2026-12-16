// The phone page (awana.kvbchurch.org/tv/send/?screen=<id>, owner 2026-12-09;
// docs/SEND-TO-TV.md): its pure parts. No imports: the page hands in the screens
// table (shared/sendToTv.js), so this file is tested as it is (site/test/tv.test.mjs).

/** DashCast, the free public Chromecast receiver (a third party: no secret ever goes in its address). */
export const DASHCAST_APP_ID = '84912283';
export const DASHCAST_NAMESPACE = 'urn:x-cast:com.madmod.dashcast';
/** Google's Cast sender for web pages (Chrome on Android or a computer only). */
export const CAST_SENDER_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';

/**
 * The screen the address picks (`?screen=journey`), else the first one.
 * @param {string} search  location.search
 * @param {readonly {id: string}[]} screens  shared/sendToTv.js TV_SCREENS
 */
export function pickedScreen(search, screens) {
  let id = '';
  try { id = new URLSearchParams(String(search || '')).get('screen') || ''; } catch { id = ''; }
  return screens.some((s) => s.id === id) ? id : screens[0].id;
}

/** The screen's words ("Lobby TV"). @param {string} id @param {readonly {id: string, words: string}[]} screens */
export function screenWords(id, screens) {
  const s = screens.find((x) => x.id === id);
  return s ? s.words : 'screen';
}

/**
 * The screen in a sentence: "the Lobby TV", "the Projector", but "Journey" (a name).
 * @param {string} id @param {readonly {id: string, words: string}[]} screens
 */
export function screenPhrase(id, screens) {
  const words = screenWords(id, screens);
  return id === 'journey' ? words : `the ${words}`;
}

/**
 * The church TVs: this account's KVBC Awana computers with the display role, from
 * GET /v1/screens (the list /settings reads) and each one's own settings
 * (GET /v1/screens/<id>/settings; a computer whose settings could not be read is
 * kept: better listed than missing). On now first, then by name.
 * @param {any} body  GET /v1/screens
 * @param {Record<string, any>} settingsById  id -> that answer's body, or undefined
 * @returns {{id: string, name: string, online: boolean}[]}
 */
export function churchTvs(body, settingsById = {}) {
  const list = Array.isArray(body?.screens) ? body.screens : [];
  return list
    .filter((s) => s && s.kind === 'computer' && typeof s.id === 'string')
    .filter((s) => settingsById[s.id]?.settings?.settings?.displayRole !== false)
    .map((s) => ({ id: s.id, name: String(s.name || 'Computer').slice(0, 60), online: s.online === true }))
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
}

/** "On now" / "Off". @param {{online: boolean}} tv */
export function tvStateWords(tv) {
  return tv.online ? 'On now' : 'Off';
}

/** The words while no list is shown. @param {{id: string}[] | null} tvs @param {string} [error] */
export function tvListWords(tvs, error = '') {
  if (error) return error;
  if (tvs === null) return 'Looking for the church TVs…';
  if (tvs.length === 0) return 'No church TV is set up yet. A TV running KVBC Awana shows up here once it is signed in and its display is turned on.';
  return '';
}

/**
 * After a church TV's tap (POST /v1/screens/<id>/action show-screen).
 * @param {{ok: boolean, status: number, body: any}} res
 * @param {{name: string, online: boolean}} tv
 */
export function sentWords(res, tv) {
  if (res.ok) return tv.online ? 'Sent. The TV switches in a few seconds.' : `Sent. ${tv.name} is off right now. It switches if it is turned on in the next 10 minutes.`;
  if (res.status === 401) return 'Signed out. Sign in again.';
  if (res.status === 429) return 'Too many presses. Wait a moment, then try again.';
  if (res.status === 0) return 'Could not reach the church’s service. Check your phone’s internet and try again.';
  if (res.status === 404) return 'That TV is no longer set up. Refresh the list.';
  return 'Not sent. Try again in a minute.';
}

/**
 * A code as it is typed: digits only, at most six, shown "123 456".
 * @param {unknown} raw
 * @returns {{digits: string, shown: string, ready: boolean}}
 */
export function typedCode(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '').slice(0, 6);
  return { digits, shown: digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits, ready: digits.length === 6 };
}

/** The second question when the TV paired from another network (409 different-network, IP-20261216-05). */
export const DIFFERENT_NETWORK_QUESTION = 'This TV is on a different network from your phone. Send the screen to it anyway?';

/**
 * After the code box's Send (POST /v1/tv/approve). `ask` = the TV is on another
 * network: ask DIFFERENT_NETWORK_QUESTION, and on yes send again with confirmNetwork.
 * @param {{ok: boolean, status: number, body: any}} res
 * @param {string} phrase  the screen in a sentence ("the Lobby TV", screenPhrase)
 * @returns {{ok: boolean, words: string, ask?: boolean}}
 */
export function approveWords(res, phrase) {
  const b = res.body || {};
  if (res.ok) return { ok: true, words: `Paired. The TV is opening ${phrase}. You can close this page.` };
  if (res.status === 409 && b.reason === 'different-network') return { ok: false, ask: true, words: 'Not sent. The TV is on a different network from your phone.' };
  if (res.status === 404) return { ok: false, words: 'That code did not work or has run out. Type the code the TV shows now (it changes every 10 minutes).' };
  if (res.status === 429) {
    const min = Math.max(1, Math.ceil((Number(b.retryAfterSec) || 600) / 60));
    return { ok: false, words: `Too many wrong codes. Wait ${min} minute${min === 1 ? '' : 's'}, then try again.` };
  }
  if (res.status === 400) return { ok: false, words: 'Pick a screen at the top first.' };
  if (res.status === 401) return { ok: false, words: 'Signed out. Sign in again.' };
  if (res.status === 0) return { ok: false, words: 'Could not reach the church’s service. Check your phone’s internet and try again.' };
  return { ok: false, words: 'Not paired. Try again in a minute.' };
}

/**
 * The message DashCast loads: the TV page with the screen in its fragment, never a secret.
 * @param {string} origin  this site's https origin
 * @param {string} screen
 */
export function dashcastMessage(origin, screen) {
  return { url: `${origin}/tv/#screen=${encodeURIComponent(screen)}`, force: true, reload: false, reload_time: 0 };
}
