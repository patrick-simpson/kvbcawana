// Cast's words and choices, pure (no DOM, no network, no imports), so the tests can
// ask them anything (site/test/cast.test.mjs). The shared rules
// (shared/classroomRemote.js) are handed in as `R` where a choice needs them, so this
// file carries no copy of them.
//
// Cast (owner 2026-11-08: "set it up kind of like an air server ... present from
// their laptop but through a webpage that is controlling that computer"; "TV code
// only"): worker/src/routes.md 10.18.

export const CODE_DIGITS = 6;
export const TOKEN_KEY = 'awanaCastToken.v1';
/** A presenter's token: the Worker's shape (t + base36). */
export const TOKEN_RE = /^t[a-z0-9]{24,40}$/;

/** The digits of whatever was typed or pasted ("123 456", "123-456"), at most six. @param {unknown} text */
export function cleanCode(text) {
  return typeof text === 'string' ? text.replace(/\D/g, '').slice(0, CODE_DIGITS) : '';
}

/** Six digits, not starting with 0 (the Worker never makes one). @param {unknown} code */
export function codeReady(code) {
  return typeof code === 'string' && /^[1-9]\d{5}$/.test(code);
}

/** The code as the TV shows it: two groups of three. @param {unknown} code */
export function formatCode(code) {
  const d = cleanCode(typeof code === 'string' ? code : '');
  return d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
}

/** A placeholder button id (the Worker gives the real one): the shared rules' shape. */
export function placeholderId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `b${[...bytes].map((b) => (b % 36).toString(36)).join('')}`;
}

/** m:ss (or h:mm:ss). @param {number} s */
export function clock(s) {
  const n = Math.max(0, Math.floor(Number(s) || 0));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const sec = String(n % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** File sizes in words. @param {number} n */
export function size(n) {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** A title from a file name: no extension, underscores as spaces. @param {unknown} name */
export function titleFromName(name) {
  if (typeof name !== 'string') return '';
  return name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/**
 * A YouTube link (and an optional title) as an item press, or the problem in words.
 * @param {{ link: string, title?: string }} form @param {any} R
 */
export function videoPress(form, R) {
  const youtube = R.youtubeIdFrom(form.link);
  if (!youtube) return { ok: false, error: 'That does not look like a YouTube link. Copy it from the Share button on YouTube.' };
  const item = { id: placeholderId(), kind: 'video', youtube, start: R.youtubeStartFrom(form.link), title: R.oneLine(form.title, R.CLASSROOM_TITLE_MAX) || 'YouTube video' };
  return checked(item, R);
}

/**
 * Text (an optional heading, up to 8 lines) as an item press, or the problem in words.
 * @param {{ heading?: string, text: string, look?: string }} form @param {any} R
 */
export function textPress(form, R) {
  const text = R.cleanText(form.text);
  if (!text) return { ok: false, error: 'Type something to show first.' };
  const lines = String(form.text).replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim()).length;
  if (lines > 8) return { ok: false, error: 'Eight lines at most. Shorten it a little.' };
  if (String(form.text).trim().length > R.CLASSROOM_TEXT_MAX) return { ok: false, error: `That is too long for the TV (${R.CLASSROOM_TEXT_MAX} letters at most).` };
  const heading = R.oneLine(form.heading, R.CLASSROOM_HEADING_MAX);
  const look = form.look === 'board' ? 'board' : 'page';
  return checked({ id: placeholderId(), kind: 'text', title: heading || R.oneLine(text, R.CLASSROOM_TITLE_MAX), text, ...(heading ? { heading } : {}), look }, R);
}

/**
 * A finished upload (the Worker's answer: {id, type, kind}) as an item press.
 * @param {{ id: string, type: string, kind?: string }} file @param {string} title @param {any} R
 */
export function filePress(file, title, R) {
  const kind = R.kindOfType(file && file.type);
  if (!kind) return { ok: false, error: 'Only a picture, a PDF or a video can go on the TV.' };
  const fallback = { pdf: 'Slides', clip: 'Video' }[kind] || 'Picture';
  return checked({ id: placeholderId(), kind, file: file.id, type: file.type, title: R.oneLine(title, R.CLASSROOM_TITLE_MAX) || fallback }, R);
}

/**
 * A Facebook video link (and an optional title) as an item press, or the problem.
 * @param {{ link: string, title?: string }} form @param {any} R
 */
export function facebookPress(form, R) {
  const href = R.facebookVideoFrom(form.link);
  if (!href) return { ok: false, error: 'That does not look like a Facebook video link. On the video, tap Share, then Copy link.' };
  return checked({ id: placeholderId(), kind: 'facebook', href, title: R.oneLine(form.title, R.CLASSROOM_TITLE_MAX) || 'Facebook video' }, R);
}

/**
 * A YouTube search result ({youtube, title}) as an item press.
 * @param {{ youtube: string, title?: string }} result @param {any} R
 */
export function resultPress(result, R) {
  return videoPress({ link: result && result.youtube, title: result && result.title }, R);
}

/* ── A countdown and the clock (owner 2026-11-11) ── */

/**
 * A countdown as an item press, or the problem in words. Minutes and seconds as typed;
 * the shared rules hold the limits (15 s to 60 min, steps of 15 s). The Worker sets when
 * it ends, by its own clock, when it takes the press.
 * @param {{ minutes: unknown, seconds: unknown, title?: string }} form @param {any} R
 */
export function timerPress(form, R) {
  const whole = (v) => (/^\d{1,4}$/.test(String(v ?? '').trim() || '0') ? Number(String(v ?? '').trim() || '0') : NaN);
  const total = whole(form.minutes) * 60 + whole(form.seconds);
  const range = `Pick a time from ${R.CAST_TIMER_MIN_S} seconds to ${R.CAST_TIMER_MAX_S / 60} minutes.`;
  if (!Number.isFinite(total)) return { ok: false, error: 'Type the minutes as a number.' };
  if (total < R.CAST_TIMER_MIN_S || total > R.CAST_TIMER_MAX_S) return { ok: false, error: range };
  if (total % R.CAST_TIMER_STEP_S !== 0) return { ok: false, error: `Seconds go in steps of ${R.CAST_TIMER_STEP_S}.` };
  return checked({ id: placeholderId(), kind: 'timer', seconds: total, title: R.oneLine(form.title, R.CLASSROOM_TITLE_MAX) }, R);
}

/** The clock (the time of day) as an item press. @param {any} R */
export function clockPress(R) {
  return checked({ id: placeholderId(), kind: 'clock' }, R);
}

/**
 * Whole seconds left on a countdown, rounded UP (4:59.2 left reads 5:00; it reads 0:00
 * only once the time is up), never below 0.
 * @param {unknown} endsAt ms, the Worker's clock @param {number} now ms, the same clock
 */
export function timerLeft(endsAt, now) {
  if (typeof endsAt !== 'number' || !Number.isFinite(endsAt)) return 0;
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/** A countdown's figures: always m:ss, so the full hour reads 60:00 (never 1:00:00). @param {number} s whole seconds */
export function minSec(s) {
  const n = Math.max(0, Math.floor(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The time of day for the TV's clock, from the device's own local time: 12-hour, no
 * seconds ("6:05" + "pm"), and the date ("Wednesday, November 11"). Written out here
 * (not the browser's locale) so every computer draws the same words.
 * @param {Date} d
 */
export function clockWords(d) {
  const h = d.getHours();
  return {
    time: `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`,
    ampm: h < 12 ? 'am' : 'pm',
    date: `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`,
  };
}

/**
 * This device's clock against the Worker's: every timed answer that carries `serverNow`
 * is a sample, and the offset (server minus device) comes from the sample with the
 * TIGHTEST round trip among the last few (a short trip pins the server's time best).
 * The same idea as createClockSync in shared/scoreboard.js, kept here so Cast's pages
 * need no third shared file.
 * @param {{ max?: number }} [opts]
 */
export function createSkew({ max = 8 } = {}) {
  /** @type {{ offset: number, rtt: number }[]} */
  let samples = [];
  return {
    /** @param {number} sentAt @param {number} gotAt device ms @param {unknown} serverNow the Worker's ms */
    add(sentAt, gotAt, serverNow) {
      if (typeof serverNow !== 'number' || !Number.isFinite(serverNow) || !Number.isFinite(sentAt) || !Number.isFinite(gotAt) || gotAt < sentAt) return;
      // The Worker stamped its time somewhere inside the trip: take the middle.
      samples.push({ offset: serverNow - (sentAt + gotAt) / 2, rtt: gotAt - sentAt });
      samples = samples.slice(-max);
    },
    /** Server minus device, in ms; 0 before any sample. */
    offset() {
      if (!samples.length) return 0;
      return Math.round(samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset);
    },
  };
}

/* ── Scripture by reference (King James only; bible/reference.js reads the reference) ── */

/** The most characters on one page of Scripture on the TV (bible/reference.js pagesFor). */
/**
 * A looked-up passage (bible/lookup.js `look`: ref, version, pages) as an item press; the
 * shared rules make the label ("John 3:16 (ESV)").
 * @param {{ ok: boolean, ref?: string, version?: string, pages?: string[], error?: string }} found @param {any} R
 */
export function scriptureItem(found, R) {
  if (!found || !found.ok) return { ok: false, error: (found && found.error) || 'That passage did not load. Try again.' };
  return checked({ id: placeholderId(), kind: 'scripture', ref: found.ref, version: found.version, pages: found.pages }, R);
}

/** How many TV pages, in words. @param {number} n */
export function scripturePagesWords(n) {
  return n === 1 ? 'Fits on one page on the TV.' : `${n} pages on the TV. Step through them with Back and Next.`;
}

/* ── The line-up (owner 2026-11-11: "Load several things before the event (a video, the
   slides, a picture) and tap through them in order") ── */

/** What each kind is called in the line-up's rows. */
const LINEUP_KINDS = { video: 'YouTube', clip: 'Video', facebook: 'Facebook', image: 'Picture', pdf: 'Slides', text: 'Text', timer: 'Countdown', clock: 'Clock', scripture: 'Scripture', slide: 'Slide' };

/**
 * One row's words: its kind and its title (a countdown says its length; the clock has none).
 * @param {any} item
 */
export function entryWords(item) {
  const kind = LINEUP_KINDS[item && item.kind] || 'Item';
  let title = item && typeof item.title === 'string' ? item.title : '';
  if (item && item.kind === 'timer') title = [minSec(item.seconds), item.title].filter(Boolean).join(' · ');
  if (item && item.kind === 'clock') title = 'The time and the date';
  // Slides that are a range of their deck say which (owner 2026-11-29): "Store Night · slides 1-5".
  const range = item && item.kind === 'pdf' ? rangeWords(item) : '';
  return { kind, title: [title || kind, range].filter(Boolean).join(' · ') };
}

/**
 * A range of a deck in words: "slides 1-5", "slide 4", "slides 6 on", '' for the whole deck.
 * @param {{ from?: number, to?: number }} item
 */
export function rangeWords(item) {
  const from = item && item.from;
  const to = item && item.to;
  if (!from && !to) return '';
  if (!to) return `slides ${from} on`;
  const lo = from || 1;
  return lo === to ? `slide ${lo}` : `slides ${lo}-${to}`;
}

/**
 * The slide a pdf entry may be split after: `n` must leave at least one slide on each side
 * (from <= n < to). With the deck's length unknown (`pages` 0) and no `to`, any n from
 * `from` up is allowed; the Worker and the TV hold the second part to the deck.
 * @param {{ from?: number, to?: number }} item @param {unknown} n @param {number} [pages]
 * @returns {{ ok: true, n: number } | { ok: false, error: string }}
 */
export function splitPoint(item, n, pages = 0) {
  const lo = (item && item.from) || 1;
  const end = (item && item.to) || (Number.isInteger(pages) && pages >= 1 ? pages : 0);
  const k = typeof n === 'string' && /^\d{1,4}$/.test(n.trim()) ? Number(n.trim()) : n;
  if (!Number.isInteger(k)) return { ok: false, error: 'Type the number of a slide.' };
  if (end && end <= lo) return { ok: false, error: 'One slide cannot be split.' };
  const hi = end ? end - 1 : 9998;
  if (k < lo || k > hi) return { ok: false, error: end ? `Split after a slide from ${lo} to ${hi}.` : `Split after slide ${lo} or later.` };
  return { ok: true, n: k };
}

/**
 * The list with one pdf entry split after slide `n` (owner 2026-11-29): the same slides as
 * two entries, side by side, the first ending at n and the second starting at n + 1 (a new
 * entry id, made as an added entry's is). Through the shared rules, or the problem in words.
 * @param {any[]} entries @param {string} id @param {number} n @param {any} R @param {number} [pages]
 */
export function lineupSplit(entries, id, n, R, pages = 0) {
  const at = entries.findIndex((e) => e.id === id);
  const entry = at >= 0 ? entries[at] : null;
  if (!entry || entry.item.kind !== 'pdf') return { ok: false, error: 'Those slides are no longer in the line-up.' };
  if (entries.length >= R.CAST_LINEUP_MAX) return { ok: false, error: `The line-up holds ${R.CAST_LINEUP_MAX} things at most. Remove one first.` };
  const point = splitPoint(entry.item, n, pages);
  if (!point.ok) return point;
  const first = R.sanitizeLineupEntry({ id: entry.id, item: { ...entry.item, to: point.n } });
  const newId = placeholderId();
  const rest = { ...entry.item, id: newId, from: point.n + 1 };
  const second = R.sanitizeLineupEntry({ id: newId, item: rest });
  if (!first || !second) return { ok: false, error: 'Those slides cannot be split there.' };
  const next = [...entries.slice(0, at), first, second, ...entries.slice(at + 1)];
  return R.cleanLineupEntries(next).problem ? { ok: false, error: 'That is more than the line-up can hold. Remove something first.' } : { ok: true, entries: next };
}

/**
 * An item press (what a page would send to put it up now) as a line-up entry, through the
 * shared rules, or the problem in words.
 * @param {{ ok: boolean, press?: any, error?: string }} out @param {any} R
 */
export function lineupEntryFrom(out, R) {
  if (!out || !out.ok) return { ok: false, error: (out && out.error) || 'That cannot go in the line-up.' };
  const item = out.press && out.press.data && out.press.data.item;
  const entry = R.sanitizeLineupEntry({ id: item && item.id, item });
  return entry ? { ok: true, entry } : { ok: false, error: 'That cannot go in the line-up.' };
}

/** The list with one more at the end, or why not. @param {any[]} entries @param {any} entry @param {any} R */
export function lineupAdd(entries, entry, R) {
  if (entries.length >= R.CAST_LINEUP_MAX) return { ok: false, error: `The line-up holds ${R.CAST_LINEUP_MAX} things at most. Remove one first.` };
  const next = [...entries, entry];
  const problem = R.cleanLineupEntries(next).problem;
  // Crossway keeps stored ESV text short (https://api.esv.org/#copyright).
  if (problem === 'esv') return { ok: false, error: `The line-up can keep ${R.ESV_SAVED_VERSES_MAX} ESV verses at most (Crossway's limit). Remove an ESV passage, or use the KJV.` };
  return problem ? { ok: false, error: 'That is more than the line-up can hold. Remove something first.' } : { ok: true, entries: next };
}

/** The list with one moved up (-1) or down (1); unchanged at an end. @param {any[]} entries @param {string} id @param {number} dir */
export function lineupMove(entries, id, dir) {
  const i = entries.findIndex((e) => e.id === id);
  const j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= entries.length) return entries;
  const next = [...entries];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** The list without one. @param {any[]} entries @param {string} id */
export function lineupRemove(entries, id) {
  return entries.filter((e) => e.id !== id);
}

/**
 * The line-up as the pages draw it: each row's number, words and state ('on' = on the TV
 * now, 'last' = shown last but something else is up, 'next' = what Next puts up), and
 * the Next button's words.
 * @param {any} lineup the Worker's (R.sanitizeLineup) @param {any} stage
 */
export function lineupView(lineup, stage) {
  const entries = (lineup && lineup.entries) || [];
  const onAt = lineup && lineup.on ? entries.findIndex((e) => e.id === lineup.on) : -1;
  const live = Boolean(onAt >= 0 && lineup.button && stage && stage.show && stage.show.button.id === lineup.button);
  const nextAt = onAt + 1 < entries.length ? onAt + 1 : -1;
  const rows = entries.map((e, i) => ({
    id: e.id,
    n: i + 1,
    ...entryWords(e.item),
    state: i === onAt ? (live ? 'on' : 'last') : i === nextAt ? 'next' : '',
    // Slides rows get Split and Show slides (owner 2026-11-29).
    slides: Boolean(e.item && e.item.kind === 'pdf'),
    first: i === 0,
    last: i === entries.length - 1,
  }));
  const next = nextAt >= 0 ? rows[nextAt] : null;
  return {
    rows,
    count: entries.length,
    next,
    nextWords: !entries.length ? 'The line-up is empty' : next ? `Next: ${next.title}` : 'End of the line-up',
    nextSub: !entries.length ? '' : next ? `${next.n} of ${entries.length} · ${next.kind}` : `All ${entries.length} shown`,
  };
}

/** Cast's own address (owner 2026-11-09): the presenter page at its root, the TV at /screen/. */
export const CAST_HOME = 'https://cast.kvbchurch.org/';

/**
 * The presenter page a TV page sends people to: the folder above the TV page, so
 * cast.kvbchurch.org/screen/ says cast.kvbchurch.org/ (and the old
 * awana.kvbchurch.org/cast/screen/ copy its own /cast/). Off https (a test, a file):
 * Cast's own address.
 * @param {unknown} tvHref the TV page's address
 */
export function presenterUrl(tvHref) {
  try {
    const u = new URL('../', String(tvHref));
    if (u.protocol === 'https:') return `${u.origin}${u.pathname}`;
  } catch { /* not an address */ }
  return CAST_HOME;
}

/** The presenter page's address in words: no https://, no trailing slash. @param {string} url */
export function addressWords(url) {
  return String(url).replace(/^https:\/\//, '').replace(/\/$/, '');
}

/** The code in the QR's link (cast.kvbchurch.org/#code=123456), '' when none. @param {unknown} hash */
export function codeFromHash(hash) {
  const m = /(?:^#|&)code=(\d{6})(?:&|$)/.exec(typeof hash === 'string' ? hash : '');
  return m && codeReady(m[1]) ? m[1] : '';
}

/**
 * Pass the remote (owner 2026-11-15): the presenter's pass link is <origin>/#pass=<code>;
 * the six digits, or '' (the join screen takes them in the code field).
 * @param {unknown} hash
 */
export function passFromHash(hash) {
  const m = /(?:^#|&)pass=(\d{6})(?:&|$)/.exec(typeof hash === 'string' ? hash : '');
  return m && codeReady(m[1]) ? m[1] : '';
}

/** Where a pass code sends the next presenter: this page with the code in its fragment. @param {string} origin @param {string} code */
export function passUrl(origin, code) {
  return `${String(origin || '').replace(/\/+$/, '')}/#pass=${code}`;
}

/**
 * The pass card's words: how long the pass is still good for, or that it ran out.
 * @param {number} expiresAt (this device's clock) @param {number} now
 */
export function passWords(expiresAt, now) {
  const left = Math.ceil((Number(expiresAt) - Number(now)) / 1000);
  if (!(left > 0)) return { live: false, words: 'That pass ran out. Make a new one to hand over the remote.' };
  return { live: true, words: `Good for ${clock(left)}. The other person scans it, or types the code at the Cast page. This phone lets go the moment they connect.` };
}

/** Through the shared rules, as the Worker will check it. */
function checked(item, R) {
  const p = R.sanitizeClassroomPress('item', { item });
  return p ? { ok: true, press: p } : { ok: false, error: 'That cannot go on the TV.' };
}

/**
 * Why a chosen file cannot be sent ('' = it can). @param {{ type: string, size: number }} file
 * @param {'image'|'pdf'|'clip'} want @param {any} R
 */
export function fileProblem(file, want, R) {
  const kind = R.kindOfType(file && file.type);
  if (want === 'pdf' && kind !== 'pdf') return 'Choose a PDF. From PowerPoint: File, Save As, PDF.';
  if (want === 'image' && kind !== 'image') return 'Choose a picture (JPEG, PNG, GIF or WebP).';
  if (want === 'clip') {
    if (kind !== 'clip') return 'Choose a video (MP4, MOV or WebM).';
    if (file.size > R.CLASSROOM_CLIP_MAX_BYTES) return `That video is ${size(file.size)}; 200 MB at most. Trim it, or share your screen.`;
    return file.size ? '' : 'That file is empty.';
  }
  if (file.size > R.CLASSROOM_FILE_MAX_BYTES) return `That file is ${size(file.size)}; 20 MB at most.`;
  if (!file.size) return 'That file is empty.';
  return '';
}

/**
 * A pasted Slides/PDF link: what the Worker should copy, or the problem.
 * @param {string} text @param {any} R
 */
export function linkToCopy(text, R) {
  const url = R.fileLinkFrom(text);
  if (!url) return { ok: false, error: 'Paste a full link that starts with https://.' };
  return { ok: true, url, google: /^https:\/\/docs\.google\.com\//.test(url) };
}

/**
 * The words for a refused join (the Worker's own sentence when it sent one).
 * @param {number} status @param {any} body
 */
export function joinWords(status, body) {
  if (status === 0) return 'This page could not reach the internet. Check the Wi-Fi and try again.';
  if ((status === 403 || status === 429) && body && typeof body.error === 'string') return body.error;
  if (status === 429) return 'Too many tries. Wait a few minutes, then try again.';
  return (body && typeof body.error === 'string' && body.error) || 'That did not work. Try again.';
}

/**
 * Any other refusal as one plain sentence.
 * @param {number} status @param {any} body
 */
export function errorWords(status, body) {
  if (status === 0) return 'That did not reach the TV. Check the internet and try again.';
  if (status === 429) return 'Too many at once. Wait a moment, then try again.';
  return (body && typeof body.error === 'string' && body.error) || 'That did not work. Try again.';
}

const KIND_WORDS = { video: 'a YouTube video', clip: 'a video', facebook: 'a Facebook video', image: 'a picture', pdf: 'slides', text: 'text', screen: 'a shared screen', timer: 'a countdown', clock: 'the clock', scripture: 'Scripture', slide: 'a slide' };

/**
 * The "On the TV now" line. `short` leaves off the "On the TV now: " lead-in, for a page
 * that already has "On the TV now" as the heading above it (the desk).
 * A countdown's time left is counted here from `opts.at` (now, by the Worker's clock),
 * so the line ticks between state reads with no request of its own.
 * @param {{ stage: any, now: any, screenOnline: boolean }} s
 * @param {{ short?: boolean, at?: number }} [opts]
 * @returns {{ main: string, sub: string, online: boolean }}
 */
export function tvWords({ stage, now, screenOnline }, opts = {}) {
  const shown = stage && stage.show ? stage.show.button : null;
  // The Black button (owner 2026-11-11): the TV is black over whatever is up.
  const black = Boolean(stage && stage.black);
  if (!shown) {
    if (black && screenOnline) return { main: 'The TV is black.', sub: 'Nothing is up underneath.', online: true };
    return screenOnline
      // Nothing up: the TV is on its house slide (the church logo; owner 2026-11-11).
      ? { main: opts.short ? 'Nothing yet: the house slide' : 'Nothing yet. The TV is showing the church logo.', sub: '', online: true }
      : { main: 'The TV is not answering right now.', sub: 'It may be turning on. Anything you send will show when it does.', online: false };
  }
  const mine = now && now.button === shown.id ? now : null;
  let sub = '';
  if (mine && mine.video) sub = `${clock(mine.video.t)} of ${clock(mine.video.d)}${mine.video.paused ? ', paused' : ''}${mine.video.muted ? ', muted' : `, volume ${mine.video.volume}%`}`;
  // A range of a deck counts within its own slides (owner 2026-11-29).
  else if (mine && mine.pages && shown.kind === 'pdf' && (shown.from || shown.to)) sub = slideView(mine.page, mine.pages, shown).label;
  else if (mine && mine.pages) sub = `Page ${mine.page} of ${mine.pages}`;
  else if (shown.kind === 'pdf') sub = `Page ${stage.show.page}`;
  else if (shown.kind === 'scripture' && shown.pages.length > 1) sub = `Page ${Math.min(stage.show.page, shown.pages.length)} of ${shown.pages.length}`;
  else if (shown.kind === 'timer') {
    const left = timerLeft(shown.endsAt, typeof opts.at === 'number' ? opts.at : Date.now());
    sub = left > 0 ? `${minSec(left)} left` : 'Time is up. It holds at 0:00 until you take it down.';
  }
  // A Cast slide the TV could not find (its deck or the slide was deleted): it shows the house slide.
  else if (shown.kind === 'slide' && mine && mine.gone) sub = 'The TV could not find this slide (it was deleted), so it shows the church logo.';
  if (!screenOnline) sub = 'Waiting for the TV to pick it up.';
  const title = shown.kind === 'screen' || !shown.title ? '' : `: ${shown.title}`;
  const what = KIND_WORDS[shown.kind] || 'something';
  if (black) return { main: 'The TV is black.', sub: screenOnline ? `Underneath: ${what}${shown.kind === 'screen' || !shown.title ? '' : `, ${shown.title}`}.` : sub, online: screenOnline };
  // A slide's title reads after a comma in the long line ("On the TV now: a slide, Store opens
  // at 7:15"), never a second colon; the desk's short line is "A slide: Store opens at 7:15".
  const main = opts.short ? `${what.charAt(0).toUpperCase()}${what.slice(1)}${title}`
    : `On the TV now: ${what}${shown.kind === 'slide' && shown.title ? `, ${shown.title}` : title}`;
  return { main, sub, online: screenOnline };
}

/**
 * The volume between the − and + buttons: "Volume 60%", " · muted" when it is. The TV's
 * report carries the level; with no report yet it just says "Volume".
 * @param {{ muted?: boolean, volume?: number } | null | undefined} video
 */
export function volumeWords(video) {
  if (!video || typeof video.volume !== 'number') return 'Volume';
  return `Volume ${video.volume}%${video.muted ? ' · muted' : ''}`;
}

/** The screen share's state in words. @param {string} state @param {string} [error] */
export function shareWords(state, error) {
  switch (state) {
    case 'choosing': return 'Choose a screen, window or tab to share.';
    case 'connecting': case 'new': return 'Connecting to the TV…';
    case 'waiting': return 'Waiting for the TV to answer…';
    case 'connected': return 'Sharing. The TV shows what you see.';
    case 'disconnected': return 'The connection dropped for a moment. Trying to hold on…';
    case 'failed': return error || 'Sharing stopped. The laptop and the TV may not be on the same Wi-Fi.';
    case 'closed': case 'stopped': return 'Sharing stopped.';
    default: return '';
  }
}

/** The browser's refusal of getDisplayMedia, in words. @param {unknown} err */
export function captureWords(err) {
  const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
  if (name === 'NotAllowedError' || name === 'AbortError') return 'Sharing was cancelled.';
  if (name === 'NotFoundError') return 'There was nothing to share.';
  return 'This browser could not share the screen.';
}

/* ── PowerPoint into slides, and the phone's preview (owner 2026-11-08: "Support pptx
   upload and show a preview on the phone screen"; the exact copy, current + next) ── */

/** The largest PowerPoint the Worker takes (its CONVERT_MAX_BYTES). */
export const PRESENTATION_MAX_BYTES = 40 * 1024 * 1024;
const PRESENTATION_TYPES = [
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'application/vnd.oasis.opendocument.presentation',
];
/** What the slides file picker accepts: a PDF or a PowerPoint (Keynote: export as PowerPoint). */
export const SLIDES_ACCEPT = ['application/pdf', '.pdf', '.pptx', '.ppt', '.odp', ...PRESENTATION_TYPES].join(',');

/** A PowerPoint (or LibreOffice) presentation, by type or name. @param {{ type?: string, name?: string }} file */
export function isPresentation(file) {
  if (!file) return false;
  return PRESENTATION_TYPES.includes(String(file.type || '')) || /\.(pptx|ppt|odp)$/i.test(String(file.name || ''));
}

/**
 * A chosen slides file: 'pdf' (sent as it is), 'pptx' (turned into slides first), or
 * the problem in words. @param {{ type: string, name?: string, size: number }} file @param {any} R
 * @returns {{ ok: true, kind: 'pdf' | 'pptx' } | { ok: false, error: string }}
 */
export function slidesChoice(file, R) {
  if (!file || !file.size) return { ok: false, error: 'That file is empty.' };
  if (isPresentation(file)) {
    if (file.size > PRESENTATION_MAX_BYTES) return { ok: false, error: `That PowerPoint is ${size(file.size)}; 40 MB at most. Save it as a PDF, or share your screen.` };
    return { ok: true, kind: 'pptx' };
  }
  const problem = fileProblem(file, 'pdf', R);
  if (problem) return { ok: false, error: /PowerPoint/.test(problem) ? 'Choose a PDF or a PowerPoint (.pptx).' : problem };
  return { ok: true, kind: 'pdf' };
}

/** Making the slides takes about this long; the page stops waiting after CONVERT_GIVE_UP_MS. */
export const CONVERT_POLL_MS = 3000;
export const CONVERT_GIVE_UP_MS = 6 * 60 * 1000;

/**
 * Where a PowerPoint is, in words (the Worker's status and error, routes.md 10.18).
 * @param {string} status @param {string} [error] @param {number} [seconds] since the job started
 */
export function convertWords(status, error, seconds = 0) {
  switch (status) {
    case 'uploading': return 'Sending the PowerPoint…';
    case 'converting':
      if (seconds >= 150) return `Still making the slides (${clock(seconds)}). GitHub may be busy; it usually takes about a minute.`;
      return `Making the slides… this takes about a minute${seconds >= 5 ? ` (${clock(seconds)})` : ''}.`;
    case 'done': return '';
    case 'failed':
      if (error === 'type') return 'That file is not a PowerPoint LibreOffice can open. Save it as a PDF and send that.';
      if (error === 'too-big') return 'The slides came out over 20 MB. Save it as a PDF with smaller pictures, or share your screen.';
      return 'The slides could not be made from that file. Save it as a PDF and send that, or share your screen.';
    case 'gave-up': return 'Making the slides is taking too long. Try again, or save it as a PDF.';
    default: return '';
  }
}

/* ── PowerPoint on the lobby computer (owner 2026-11-29, KVBC Awana 11.10.0) ── */

/** What the desk says while the lobby computer's own PowerPoint makes the slides, and when it falls back. */
export const LOCAL_CONVERT_WORDS = 'Making the slides on this computer…';
export const LOCAL_FALLBACK_WORDS = 'Trying the cloud instead…';

/**
 * The PDF the app's `convertSlides` made, as bytes, or null for anything else (ok false,
 * no bytes, not a PDF): the desk then tries the cloud.
 * @param {any} result @returns {Uint8Array | null}
 */
export function localPdfBytes(result) {
  if (!result || typeof result !== 'object' || result.ok !== true) return null;
  const pdf = result.pdf;
  if (!(pdf instanceof Uint8Array) || pdf.length < 5) return null;
  // %PDF-
  if (pdf[0] !== 0x25 || pdf[1] !== 0x50 || pdf[2] !== 0x44 || pdf[3] !== 0x46 || pdf[4] !== 0x2d) return null;
  return pdf;
}

/** The PDF's file name: the PowerPoint's name with .pdf for its extension. @param {string} name */
export function localPdfName(name) {
  const stem = (typeof name === 'string' ? name : '').replace(/\.[a-z0-9]{1,5}$/i, '').trim();
  return `${stem || 'Slides'}.pdf`;
}

/** A conversion's id as the Worker makes them (worker/src/cast.js CONV_ID_RE). */
export const CONV_ID_RE = /^c[a-z0-9]{16}$/;

/**
 * The conversion id a doorbell ring `changed { what: 'cast', convert: id }` carries, or ''
 * (the TV hands it to the app's convertRemote).
 * @param {unknown} data the socket's frame
 */
export function convertRingId(data) {
  if (typeof data !== 'string') return '';
  try {
    const f = JSON.parse(data);
    if (f?.e !== 'changed' || f?.d?.what !== 'cast') return '';
    const id = f.d.convert;
    return typeof id === 'string' && CONV_ID_RE.test(id) ? id : '';
  } catch { return ''; }
}

/**
 * The phone's preview of the slides on the TV: which page is up, which is next.
 * @param {number} page the page on the TV (1-based) @param {number} pages 0 while unknown
 * @param {{ from?: number, to?: number }} [range] the slides' range of the deck, when it is one
 * @returns {{ now: number, next: number, label: string, first: boolean, last: boolean, ranged?: boolean, lo?: number, hi?: number }}
 */
export function slideView(page, pages, range) {
  const known = Number.isInteger(pages) && pages >= 1;
  // A range of the deck (owner 2026-11-29: a deck split in the line-up): Back stops at its
  // first slide, Next at its last, and the label counts within it ("Slide 7 (2 of 4 in
  // slides 6-9)"). Without one, the whole deck as before.
  if (range && (range.from || range.to)) {
    const end = Math.min(range.to || 9999, known ? pages : 9999);
    const lo = Math.min(range.from || 1, end);
    const now = Math.max(lo, Math.min(Number.isInteger(page) ? page : lo, end));
    const endKnown = end < 9999;
    const last = endKnown && now >= end;
    return {
      now,
      next: last ? 0 : now + 1,
      label: endKnown ? `Slide ${now} (${now - lo + 1} of ${end - lo + 1} in slides ${lo}-${end})` : `Slide ${now} (from slide ${lo})`,
      first: now <= lo,
      last,
      ranged: true,
      lo,
      hi: endKnown ? end : 0,
    };
  }
  const now = Math.max(1, Math.min(Number.isInteger(page) ? page : 1, known ? pages : 9999));
  const last = known && now >= pages;
  return {
    now,
    next: last ? 0 : now + 1,
    label: known ? `Slide ${now} of ${pages}` : `Slide ${now}`,
    first: now <= 1,
    last,
  };
}

/* ── The slides' pointer (owner 2026-11-15: "Drag on the phone's preview and a dot follows on the TV") ── */

/**
 * Where content of aspect `ratio` (width / height) is drawn inside `box` when it is fitted
 * whole and centred (object-fit: contain): the slide on the phone's canvas, the TV's
 * picture in the desk's miniature, the slide inside that picture. Null when it cannot be.
 * @param {{ left: number, top: number, width: number, height: number }} box @param {number} ratio
 */
export function containRect(box, ratio) {
  if (!box || !(ratio > 0) || !(box.width > 0) || !(box.height > 0)) return null;
  let width = box.width;
  let height = width / ratio;
  if (height > box.height) { height = box.height; width = height * ratio; }
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
}

/**
 * A finger's place as fractions of the slide drawn at `rect` (clamped to the slide, four decimals).
 * @param {{ left: number, top: number, width: number, height: number }} rect @param {number} clientX @param {number} clientY
 */
export function pointIn(rect, clientX, clientY) {
  const f = (/** @type {number} */ n) => Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
  return { x: f((clientX - rect.left) / rect.width), y: f((clientY - rect.top) / rect.height) };
}

/**
 * The pointer's sender: the newest place only, at most one every `gapMs`, and never a second
 * while one is still on its way (a slow network sends fewer, never a queue). The last place
 * (the finger lifted) is always sent. `later` is setTimeout (a test hands in its own).
 * @param {{ gapMs: number, send: (p: any) => unknown, now?: () => number, later?: (fn: () => void, ms: number) => unknown }} o
 */
export function createPointerThrottle({ gapMs, send, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms) }) {
  let last = -Infinity;
  let pending = null;
  let waiting = false;
  let busy = false;
  function flush() {
    waiting = false;
    if (!pending || busy) return;
    const t = now();
    if (t - last < gapMs) { waiting = true; later(flush, gapMs - (t - last)); return; }
    const p = pending;
    pending = null;
    last = t;
    busy = true;
    Promise.resolve().then(() => send(p)).catch(() => {}).finally(() => { busy = false; if (pending && !waiting) flush(); });
  }
  return {
    /** The newest place (it replaces one not sent yet). */
    push(p) { pending = p; if (!waiting) flush(); },
  };
}

/* ── Speaker notes (owner 2026-11-15: "The converter would pull the notes out alongside the
   slides, and they'd show only on the presenter's phone") ── */

/**
 * Opens the slides' notes with the PowerPoint's own key (the one this page made to scramble
 * it): 12-byte IV + AES-256-GCM of {"v":1,"notes":[...]}. One string per slide, or null when
 * they cannot be opened. `R` = the shared rules (sanitizeNotes).
 * @param {Uint8Array} sealed @param {string} key base64url @param {any} R
 */
export async function openNotes(sealed, key, R) {
  try {
    const raw = Uint8Array.from(atob(String(key).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12) }, k, sealed.subarray(12));
    const body = JSON.parse(new TextDecoder().decode(plain));
    return body && body.v === 1 ? R.sanitizeNotes(body.notes) : null;
  } catch {
    return null;
  }
}

/**
 * What the notes box under the phone's slide says for slide `page` (1-based).
 * `notes` = the opened list, 'loading', 'none' (the file had none: a .ppt or .odp, or a deck
 * with no notes) or 'failed'.
 * @param {string[] | 'loading' | 'none' | 'failed'} notes @param {number} page
 */
export function notesView(notes, page) {
  const where = `Slide ${page}`;
  if (notes === 'loading') return { where, text: 'Opening your notes…', empty: true };
  if (notes === 'none') return { where: '', text: 'No speaker notes were found in this file. Notes come with a .pptx only.', empty: true };
  if (notes === 'failed' || !Array.isArray(notes)) return { where: '', text: 'Your notes could not be opened here.', empty: true };
  const text = notes[page - 1] || '';
  return { where, text: text || 'No notes for this slide.', empty: !text };
}

/* ── The TV's pace, and Cast turning itself off (owner 2026-11-26, the request budget) ── */

/** Cast unused this long turns itself off (KVBC Awana, the tray's checkbox's own way). */
export const CAST_IDLE_OFF_MS = 60 * 60 * 1000;
/** The TV's backup read while someone presents or something is up (the Worker counts a TV online for 45 s). */
export const TV_POLL_IN_USE_MS = 30 * 1000;
/** The TV's backup read when nobody is connected and nothing is up (the doorbell still reads at once). */
export const TV_POLL_IDLE_MS = 120 * 1000;

/**
 * Whether Cast is in use now: something on the TV, a presenter connected, or the code
 * being shown (asked for within revealMs). A click or key on the TV counts too, but the
 * page notes that itself.
 * @param {{ stage?: any, presenter?: boolean, revealAt?: number, now: number, revealMs: number }} s
 */
export function castInUse({ stage, presenter, revealAt, now, revealMs }) {
  if (stage && stage.show) return true;
  if (presenter === true) return true;
  const at = Number(revealAt) || 0;
  return at > 0 && now - at < revealMs;
}

/**
 * The wait before the TV's next backup read (the tuning seam may shorten either).
 * @param {{ inUse: boolean, inUseMs?: number, idleMs?: number }} s
 */
export function tvPollMs({ inUse, inUseMs = TV_POLL_IN_USE_MS, idleMs = TV_POLL_IDLE_MS }) {
  return inUse ? inUseMs : idleMs;
}

/**
 * The Cast control window's Monitors page (owner 2026-11-29, KVBC Awana 11.7.0): a monitor
 * as its two menus name it, numbered as the Identify numbers and the tray's "Choose monitor"
 * cards: "1 · Lobby TV · 3840 x 2160 · Main display". A monitor with no name reads its
 * number alone.
 * @param {{ n: number, label?: string, size?: string, primary?: boolean }} m
 */
export function monitorName(m) {
  const label = String((m && m.label) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return [String(m.n), label, m.size || '', m.primary ? 'Main display' : ''].filter(Boolean).join(' · ');
}

/**
 * What the Monitors page shows from the app's answer ({monitors, tv, desk}): the TV
 * picture's menu (every monitor, the TV's chosen, or a "Not chosen yet" first when none is),
 * the controls' menu (Automatic first, then every monitor but the TV's), and a note.
 * Null (no answer: an older app or another window) = the page says to update the app.
 * @param {{ monitors?: Array<{ n: number, id: number, label?: string, size?: string, primary?: boolean, tv?: boolean, desk?: boolean }>, tv?: number | null, desk?: number | 'auto' } | null} v
 */
export function monitorsView(v) {
  if (!v || !Array.isArray(v.monitors)) return { ok: false, note: 'Choosing monitors here needs the newest KVBC Awana. It updates itself; try again in a few minutes.' };
  const list = v.monitors;
  const tvOptions = list.map((m) => ({ value: String(m.id), label: monitorName(m), selected: m.id === v.tv }));
  if (v.tv == null) tvOptions.unshift({ value: '', label: 'Not chosen yet', selected: true });
  const autoOn = list.find((m) => m.desk);
  const deskOptions = [
    { value: 'auto', label: `Automatic${v.desk === 'auto' && autoOn ? ` (now ${autoOn.n})` : ''}`, selected: v.desk === 'auto' },
    ...list.filter((m) => m.id !== v.tv).map((m) => ({ value: String(m.id), label: monitorName(m), selected: m.id === v.desk })),
  ];
  const note = list.length < 2 ? 'This computer has one monitor. Plug in another to show the TV picture and the controls apart.' : '';
  return { ok: true, count: list.length, tvOptions, deskOptions, note };
}

/* ── Slides progress (owner 2026-11-29: "give good updates and progress bars when a PowerPoint
   file is uploaded. Users should not be questioning what is going on") ── */

/** How long making the slides usually takes, in seconds: the lobby computer's PowerPoint, the cloud. */
export const SLIDES_EXPECT_S = Object.freeze({ lobby: 15, cloud: 60 });

/**
 * The steps, the bar and the sentence for a slides upload, from where it is. Pure: the page
 * draws it, a test reads it.
 *   s.flow   'cloud' (scrambled, sent, made by the lobby computer or GitHub; the phone, and the
 *            desk when its own PowerPoint could not), 'here' (the desk: PowerPoint on this
 *            computer, then the PDF sent), 'pdf' (a PDF: just sent)
 *   s.phase  'prepare' | 'send' | 'make' | 'tv' | 'done' | 'failed'
 *   s.sent   0..1 of the sending   s.seconds  making so far   s.where 'lobby' | 'cloud' | ''
 *   s.failedAt the phase it failed in   s.error its words   s.dest 'tv' | 'lineup'
 *   s.notice an extra line (the desk falling back to the cloud)
 * @param {any} s
 * @returns {{ steps: { id: string, label: string, detail: string, state: 'done' | 'active' | 'todo' | 'failed' }[], percent: number, line: string, tone: 'work' | 'ok' | 'bad' }}
 */
export function slidesProgress(s) {
  const flow = s.flow === 'here' || s.flow === 'pdf' ? s.flow : 'cloud';
  const lineup = s.dest === 'lineup';
  const seconds = Math.max(0, Math.round(Number(s.seconds) || 0));
  const sent = Math.max(0, Math.min(1, Number(s.sent) || 0));
  const where = flow === 'here' ? 'lobby' : (s.where === 'lobby' || s.where === 'cloud' ? s.where : '');
  const expect = SLIDES_EXPECT_S[where || 'cloud'];
  // Making has no real percentage: the bar eases toward the end and never quite gets there.
  const making = 1 - Math.exp(-1.6 * (seconds / expect));
  const sentPct = `${Math.round(sent * 100)}%`;
  const soFar = seconds >= 3 ? ` · ${clock(seconds)} so far` : '';
  const tvLabel = lineup ? 'Adding them to the line-up' : 'Putting them on the TV';

  /** @type {Record<string, { label: string, detail: string, weight: number, progress: number }>} */
  const all = {
    prepare: { label: flow === 'here' ? 'Opening the PowerPoint' : 'Getting the file ready', detail: '', weight: 5, progress: 1 },
    send: {
      label: flow === 'here' ? 'Sending the slides to the TV' : flow === 'pdf' ? 'Sending the slides' : 'Sending the PowerPoint',
      detail: s.phase === 'send' ? sentPct : '',
      weight: flow === 'pdf' ? 85 : flow === 'here' ? 25 : 30,
      progress: sent,
    },
    make: {
      label: where === 'lobby' ? (flow === 'here' ? 'Making the slides with PowerPoint on this computer' : 'Making the slides on the lobby computer') : where === 'cloud' ? 'Making the slides in the cloud' : 'Making the slides',
      detail: s.phase === 'make' ? `usually about ${where === 'lobby' ? '15 seconds' : 'a minute'}${soFar}` : '',
      weight: flow === 'here' ? 60 : 55,
      progress: Math.min(0.97, making),
    },
    tv: { label: tvLabel, detail: '', weight: flow === 'pdf' ? 15 : 10, progress: 0 },
  };
  const order = flow === 'pdf' ? ['send', 'tv'] : flow === 'here' ? ['prepare', 'make', 'send', 'tv'] : ['prepare', 'send', 'make', 'tv'];
  const at = s.phase === 'failed' ? (order.includes(s.failedAt) ? s.failedAt : order[0]) : s.phase;
  const idx = s.phase === 'done' ? order.length : Math.max(0, order.indexOf(at));
  const steps = order.map((id, i) => ({
    id,
    label: all[id].label,
    detail: i === idx ? all[id].detail : '',
    state: /** @type {'done' | 'active' | 'todo' | 'failed'} */ (i < idx ? 'done' : i === idx ? (s.phase === 'failed' ? 'failed' : 'active') : 'todo'),
  }));
  const total = order.reduce((n, id) => n + all[id].weight, 0);
  let got = 0;
  order.forEach((id, i) => { if (i < idx) got += all[id].weight; else if (i === idx && s.phase !== 'failed') got += all[id].weight * all[id].progress; });
  const percent = s.phase === 'done' ? 100 : Math.max(0, Math.min(99, Math.round((got / total) * 100)));

  let line = '';
  let tone = /** @type {'work' | 'ok' | 'bad'} */ ('work');
  if (s.phase === 'done') { line = lineup ? 'Done. The slides are in the line-up, ready when you press Next.' : 'Done. The slides are on the TV.'; tone = 'ok'; }
  else if (s.phase === 'failed') { line = String(s.error || 'That did not work. Try again, or save it as a PDF and send that.'); tone = 'bad'; }
  else if (at === 'prepare') line = flow === 'here' ? 'Opening the file on this computer…' : 'Getting the file ready to send…';
  else if (at === 'send') line = flow === 'here' ? `The slides are made. Sending them to the TV… ${sentPct}` : `Sending ${flow === 'pdf' ? 'the slides' : 'the PowerPoint'}… ${sentPct}. Keep this page open.`;
  else if (at === 'make') {
    if (seconds >= expect * 2.5) line = where === 'lobby' ? `Still working (${clock(seconds)}). A big PowerPoint takes longer; it will switch to the cloud by itself if this computer is stuck.` : `Still working (${clock(seconds)}). The cloud can be slow when it is busy. Keep this page open.`;
    else if (where === 'lobby') line = flow === 'here' ? 'PowerPoint on this computer is turning each slide into a picture for the TV.' : 'The lobby computer is turning each slide into a picture for the TV.';
    else if (where === 'cloud') line = 'A computer in the cloud is turning each slide into a picture for the TV. Keep this page open.';
    else line = 'Turning each slide into a picture for the TV…';
  } else if (at === 'tv') line = lineup ? 'Adding them to the line-up…' : 'Putting the first slide on the TV…';
  if (s.notice && s.phase !== 'done' && s.phase !== 'failed') line = `${s.notice} ${line}`;
  return { steps, percent, line, tone };
}
