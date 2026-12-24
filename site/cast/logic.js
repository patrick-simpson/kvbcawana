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
/** The longest a device remembers its connection (owner 2026-12-21); the Worker's own TOKEN_TTL_MS. */
export const TOKEN_KEEP_MS = 8 * 60 * 60 * 1000;

/** What a device keeps of its connection (localStorage, TOKEN_KEY): {token, until}. @param {string} token @param {unknown} ttlMs the Worker's answer @param {number} now */
export function keptToken(token, ttlMs, now) {
  const ttl = Number(ttlMs);
  return JSON.stringify({ token, until: now + (ttl > 0 ? Math.min(ttl, TOKEN_KEEP_MS) : TOKEN_KEEP_MS) });
}

/** The kept token while it may still be good, else '' (its time is up, or it is not ours). The
 *  Worker decides: this only saves asking about one that is surely over. @param {unknown} text @param {number} now */
export function tokenFromKept(text, now) {
  let v = null;
  try { v = JSON.parse(String(text || '')); } catch { return ''; }
  if (!v || typeof v.token !== 'string' || !TOKEN_RE.test(v.token) || typeof v.until !== 'number') return '';
  // A time further off than any connection lasts is a wrong clock: not trusted either.
  return v.until > now && v.until - now <= TOKEN_KEEP_MS ? v.token : '';
}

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
  const length = Number.isInteger(form.seconds) && form.seconds > 0 ? { length: form.seconds } : {};
  const item = { id: placeholderId(), kind: 'video', youtube, start: R.youtubeStartFrom(form.link), title: R.oneLine(form.title, R.CLASSROOM_TITLE_MAX) || 'YouTube video', ...length };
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
  return videoPress({ link: result && result.youtube, title: result && result.title, seconds: result && result.seconds }, R);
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

/* ── Entries (the plan's rows; it was the line-up, owner 2026-11-11: "Load several things
   before the event (a video, the slides, a picture) and tap through them in order") ── */

/** What each kind is called in the plan's rows. */
const ENTRY_KINDS = { video: 'YouTube', clip: 'Video', facebook: 'Facebook', image: 'Picture', pdf: 'Slides', text: 'Text', timer: 'Countdown', clock: 'Clock', scripture: 'Scripture', slide: 'Slide' };

/**
 * One row's words: its kind and its title (a countdown says its length; the clock has none).
 * @param {any} item
 */
export function entryWords(item) {
  const kind = ENTRY_KINDS[item && item.kind] || 'Item';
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
 * An item press (what a page would send to put it up now) as a plan entry, through the
 * shared rules, or the problem in words.
 * @param {{ ok: boolean, press?: any, error?: string }} out @param {any} R
 */
export function lineupEntryFrom(out, R) {
  if (!out || !out.ok) return { ok: false, error: (out && out.error) || 'That cannot go in the plan.' };
  const item = out.press && out.press.data && out.press.data.item;
  const entry = R.sanitizeLineupEntry({ id: item && item.id, item });
  return entry ? { ok: true, entry } : { ok: false, error: 'That cannot go in the plan.' };
}

/* ── The plan (KVBC Awana 12, owner 2026-11-29: the line-up becomes the evening's plan, "a
   plan with sections", every slide its own item). Every helper takes the sections the Worker
   holds and makes the page's new sections (an edit is the whole plan, PUT /v1/cast/plan);
   none changes what it is given. ── */

/** A row's small line: what it is, with the detail a leader looks for ("YouTube · 3:41"). @param {any} item */
export function planEntryWords(item) {
  const kind = item && item.kind;
  const base = { ...entryWords(item) };
  if (kind === 'slide') return { kind: 'Slide', title: item.title || 'Slide' };
  if (kind === 'video') return { kind: item.length ? `YouTube · ${clock(item.length)}` : 'YouTube', title: base.title };
  if (kind === 'timer') return { kind: `Countdown · ${minSec(item.seconds)}`, title: item.title || 'Countdown' };
  if (kind === 'scripture') return { kind: `Scripture · ${item.version || 'KJV'}`, title: item.ref || base.title };
  if (kind === 'clock') return { kind: 'Clock', title: 'The time and the date' };
  return base;
}

/** Seconds an entry is known to take on the TV (a countdown, a video whose length is known), else 0. @param {any} item */
export function entrySeconds(item) {
  if (!item) return 0;
  if (item.kind === 'timer') return Number(item.seconds) || 0;
  if (item.kind === 'video' && Number.isInteger(item.length)) return Math.max(0, item.length - (Number(item.start) || 0));
  return 0;
}

/** Rough minutes in words ("6 min", "under a minute"); '' when nothing in it has a length. @param {number} seconds */
export function minutesWords(seconds) {
  if (!(seconds > 0)) return '';
  return seconds < 60 ? 'under a minute' : `${Math.round(seconds / 60)} min`;
}

/** "3 items", "1 item". @param {number} n */
export function itemsWords(n) {
  return `${n} ${n === 1 ? 'item' : 'items'}`;
}

/**
 * A state read's plan that is OLDER than the one drawn: a read sent before an edit and answered
 * after it (IP-20261202-11). The page keeps what it has; the next read brings the newer one.
 * @param {any} answer the plan in the read (raw) @param {any} before the plan drawn now
 */
export function planReadIsOlder(answer, before) {
  if (!answer || !before) return false;
  const a = Number(answer.rev);
  const b = Number(before.rev);
  return Number.isFinite(a) && Number.isFinite(b) && a < b;
}

/**
 * The plan as the pages draw it: each section's header (title, count, rough minutes, folded)
 * and rows, each row's number in the whole plan and its state ('on' = on the TV now, 'last' =
 * shown last but something else is up, 'next' = what Next puts up, 'done' = already passed,
 * drawn dimmed), and the Next button's words. Next walks every section, folded or not.
 * @param {any} plan the Worker's (R.sanitizePlan) @param {any} stage
 */
export function planView(plan, stage) {
  const sections = (plan && plan.sections) || [];
  const all = sections.flatMap((s) => s.entries);
  const onAt = plan && plan.on ? all.findIndex((e) => e.id === plan.on) : -1;
  const live = Boolean(onAt >= 0 && plan.button && stage && stage.show && stage.show.button.id === plan.button);
  const nextAt = onAt + 1 < all.length ? onAt + 1 : -1;
  let n = 0;
  const views = sections.map((s, si) => {
    const rows = s.entries.map((e, i) => {
      const at = n;
      n += 1;
      return {
        id: e.id,
        n: at + 1,
        section: s.id,
        ...planEntryWords(e.item),
        itemKind: e.item.kind,
        state: at === onAt ? (live ? 'on' : 'last') : at === nextAt ? 'next' : at < onAt ? 'done' : '',
        slides: e.item.kind === 'pdf',
        first: at === 0,
        last: at === all.length - 1,
        firstInSection: i === 0,
        lastInSection: i === s.entries.length - 1,
      };
    });
    const seconds = s.entries.reduce((t, e) => t + entrySeconds(e.item), 0);
    return {
      id: s.id,
      title: s.title,
      folded: s.folded === true,
      count: s.entries.length,
      countWords: itemsWords(s.entries.length),
      minutes: minutesWords(seconds),
      first: si === 0,
      last: si === sections.length - 1,
      // A folded section that holds what is on the TV (or up next) says so in its header.
      holds: rows.some((r) => r.state === 'on') ? 'on' : rows.some((r) => r.state === 'next') ? 'next' : '',
      rows,
    };
  });
  const rows = views.flatMap((s) => s.rows);
  const next = nextAt >= 0 ? rows[nextAt] : null;
  const nextSection = next ? views.find((s) => s.id === next.section) : null;
  // A slide on the TV with builds still to show (12.1): Next reveals its next part first.
  const shown = stage && stage.show;
  const builds = shown && shown.button.kind === 'slide' ? shown.builds || 0 : 0;
  const built = shown ? shown.build || 0 : 0;
  const step = builds > built ? { n: built + 1, of: builds } : null;
  return {
    sections: views,
    count: all.length,
    countWords: itemsWords(all.length),
    next,
    step,
    nextWords: step ? 'The next part of this slide' : !all.length ? 'The plan is empty' : next ? next.title : 'End of the plan',
    nextSub: step ? `Build ${step.n} of ${step.of}${next ? ` · then ${next.title}` : ''}`
      : !all.length ? '' : next ? `Next in the plan · ${next.n} of ${all.length}${sections.length > 1 && nextSection ? ` · ${nextSection.title}` : ''}` : `All ${all.length} shown`,
    // The command bar's words ("Next in the plan (N)").
    nextTitle: step ? `Next: build ${step.n} of ${step.of} on this slide` : next ? `Next in the plan: ${next.title}` : (all.length ? 'The plan has nothing next' : 'The plan is empty'),
  };
}

/** The sections as an edit sends them: plain copies (never the ones given). @param {any[]} sections */
function copySections(sections) {
  return sections.map((s) => ({ ...s, entries: [...s.entries] }));
}

/** Where an entry is: [section index, entry index], or [-1, -1]. @param {any[]} sections @param {string} id */
export function planFind(sections, id) {
  for (let si = 0; si < sections.length; si += 1) {
    const ei = sections[si].entries.findIndex((e) => e.id === id);
    if (ei >= 0) return [si, ei];
  }
  return [-1, -1];
}

/** The plan's limits in words, or '' when the new sections are within them. @param {any[]} sections @param {any} R */
export function planProblem(sections, R) {
  const problem = R.cleanPlanSections(sections).problem;
  if (!problem) return '';
  if (problem === 'esv') return `The plan can keep ${R.ESV_SAVED_VERSES_MAX} ESV verses at most (Crossway's limit). Remove an ESV passage, or use the KJV.`;
  if (problem === 'full') return `The plan holds ${R.CAST_PLAN_ENTRIES_MAX} things in ${R.CAST_PLAN_SECTIONS_MAX} sections at most. Remove some first.`;
  return 'That is more than the plan can hold. Remove something first.';
}

/** An edit's answer: the new sections, or why not. @param {any[]} sections @param {any} R */
function outcome(sections, R) {
  const error = planProblem(sections, R);
  return error ? { ok: false, error } : { ok: true, sections };
}

/**
 * The plan with one more entry at the end of a section: the one named, else the LAST
 * section (owner 2026-11-29: "Add to the plan" goes into the last section, or the one the
 * person picks).
 * @param {any[]} sections @param {any} entry @param {any} R @param {string} [sectionId]
 */
export function planAdd(sections, entry, R, sectionId) {
  const next = copySections(sections);
  let at = sectionId ? next.findIndex((s) => s.id === sectionId) : -1;
  if (at < 0) at = next.length - 1;
  if (at < 0) return { ok: false, error: 'The plan could not be read. Reload the page.' };
  next[at].entries.push(entry);
  return outcome(next, R);
}

/** The plan without one entry. @param {any[]} sections @param {string} id */
export function planRemove(sections, id) {
  return sections.map((s) => ({ ...s, entries: s.entries.filter((e) => e.id !== id) }));
}

/**
 * One entry moved up (-1) or down (1), across a section's edge into the next one (the
 * phone's arrows): up from the top of a section goes to the end of the section before it,
 * down from the bottom to the start of the one after. Unchanged at the plan's ends.
 * @param {any[]} sections @param {string} id @param {number} dir
 */
export function planMove(sections, id, dir) {
  const [si, ei] = planFind(sections, id);
  if (si < 0) return sections;
  const next = copySections(sections);
  const list = next[si].entries;
  const [entry] = list.splice(ei, 1);
  if (dir < 0) {
    if (ei > 0) list.splice(ei - 1, 0, entry);
    else if (si > 0) next[si - 1].entries.push(entry);
    else return sections;
  } else if (ei < list.length) list.splice(ei + 1, 0, entry);
  else if (si < next.length - 1) next[si + 1].entries.unshift(entry);
  else return sections;
  return next;
}

/**
 * One entry dropped into a section at an index (the desk's drag). The index counts the
 * section's entries WITHOUT the one moving; past the end = at the end.
 * @param {any[]} sections @param {string} id @param {string} sectionId @param {number} index
 */
export function planMoveTo(sections, id, sectionId, index) {
  const [si, ei] = planFind(sections, id);
  const to = sections.findIndex((s) => s.id === sectionId);
  if (si < 0 || to < 0) return sections;
  const next = copySections(sections);
  const [entry] = next[si].entries.splice(ei, 1);
  const list = next[to].entries;
  list.splice(Math.max(0, Math.min(Number.isInteger(index) ? index : list.length, list.length)), 0, entry);
  return next;
}

/** A section moved to a new place (the desk's drag of a header). @param {any[]} sections @param {string} id @param {number} index */
export function planMoveSection(sections, id, index) {
  const at = sections.findIndex((s) => s.id === id);
  if (at < 0) return sections;
  const next = copySections(sections);
  const [s] = next.splice(at, 1);
  next.splice(Math.max(0, Math.min(index, next.length)), 0, s);
  return next;
}

/** A section folded (true) or open. Next still walks it. @param {any[]} sections @param {string} id @param {boolean} folded */
export function planFold(sections, id, folded) {
  return sections.map((s) => {
    if (s.id !== id) return s;
    const rest = { ...s };
    delete rest.folded;
    return folded ? { ...rest, folded: true } : rest;
  });
}

/** A section renamed (one line, 60 at most), or why not. @param {any[]} sections @param {string} id @param {string} title @param {any} R */
export function planRename(sections, id, title, R) {
  const clean = R.oneLine(title, R.CAST_PLAN_TITLE_MAX);
  if (!clean) return { ok: false, error: 'Give the section a name.' };
  if (!sections.some((s) => s.id === id)) return { ok: false, error: 'That section is no longer in the plan.' };
  return { ok: true, sections: sections.map((s) => (s.id === id ? { ...s, title: clean } : s)) };
}

/**
 * A new, empty section after the one named (at the end when none), or why not.
 * @param {any[]} sections @param {string | null} afterId @param {string} title @param {any} R @param {string} [id] its id (a new one when none)
 */
export function planAddSection(sections, afterId, title, R, id = placeholderId()) {
  if (sections.length >= R.CAST_PLAN_SECTIONS_MAX) return { ok: false, error: `The plan holds ${R.CAST_PLAN_SECTIONS_MAX} sections at most.` };
  const next = copySections(sections);
  const at = afterId ? next.findIndex((s) => s.id === afterId) : -1;
  const section = { id, title: R.oneLine(title, R.CAST_PLAN_TITLE_MAX) || 'New section', entries: [] };
  next.splice(at >= 0 ? at + 1 : next.length, 0, section);
  return { ok: true, sections: next, id };
}

/**
 * A section deleted: its entries move to the end of the section before it (the first
 * section's to the start of the one after). The last section left cannot go.
 * @param {any[]} sections @param {string} id
 */
export function planDeleteSection(sections, id) {
  const at = sections.findIndex((s) => s.id === id);
  if (at < 0) return { ok: false, error: 'That section is no longer in the plan.' };
  if (sections.length <= 1) return { ok: false, error: 'The plan needs one section. Rename this one instead.' };
  const next = copySections(sections);
  const [gone] = next.splice(at, 1);
  if (at > 0) next[at - 1].entries.push(...gone.entries);
  else next[0].entries.unshift(...gone.entries);
  return { ok: true, sections: next, into: at > 0 ? next[at - 1].id : next[0].id, moved: gone.entries.length };
}

/** The words of the delete-a-section question. @param {any[]} sections @param {string} id */
export function deleteSectionWords(sections, id) {
  const at = sections.findIndex((s) => s.id === id);
  if (at < 0) return '';
  const s = sections[at];
  const into = at > 0 ? sections[at - 1] : sections[1];
  if (!s.entries.length) return `Delete the section "${s.title}"?`;
  return `Delete the section "${s.title}"? Its ${itemsWords(s.entries.length)} move to "${into ? into.title : 'the plan'}".`;
}

/**
 * One slides (pdf) entry split after slide `n` (owner 2026-11-29), in its own section, as
 * the line-up did for its flat list.
 * @param {any[]} sections @param {string} id @param {number} n @param {any} R @param {number} [pages]
 */
export function planSplit(sections, id, n, R, pages = 0) {
  const [si, ei] = planFind(sections, id);
  const entry = si >= 0 ? sections[si].entries[ei] : null;
  if (!entry || entry.item.kind !== 'pdf') return { ok: false, error: 'Those slides are no longer in the plan.' };
  const point = splitPoint(entry.item, n, pages);
  if (!point.ok) return point;
  const first = R.sanitizeLineupEntry({ id: entry.id, item: { ...entry.item, to: point.n } });
  const newId = placeholderId();
  const second = R.sanitizeLineupEntry({ id: newId, item: { ...entry.item, id: newId, from: point.n + 1 } });
  if (!first || !second) return { ok: false, error: 'Those slides cannot be split there.' };
  const next = copySections(sections);
  next[si].entries.splice(ei, 1, first, second);
  return outcome(next, R);
}

/**
 * The words a deck's slide is called by in the plan: the first line of its BIGGEST words (the
 * heading, not the small kicker above it: a Title slide reads "Welcome, families!", never
 * "Kicker"; the first such box wins a tie), else "<deck title> · slide n".
 * @param {any} slide @param {string} deckTitle @param {number} n
 */
export function slideTitle(slide, deckTitle, n) {
  let best = '';
  let bestSize = -1;
  for (const item of (slide && slide.items) || []) {
    if (item.kind !== 'text' || !Array.isArray(item.paragraphs)) continue;
    for (const p of item.paragraphs) {
      const runs = (p.runs || []).filter((r) => String(r.text || '').trim());
      const words = runs.map((r) => r.text || '').join('').replace(/\s+/g, ' ').trim();
      if (!words) continue;
      const size = Math.max(Number(item.size) || 0, ...runs.map((r) => Number(r.size) || 0));
      if (size > bestSize) { best = words; bestSize = size; }
      break;
    }
  }
  if (best) return best.slice(0, 60);
  // No words: what the slide shows (its verse, a video, a countdown, the clock).
  const items = (slide && slide.items) || [];
  const verse = items.find((i) => i.kind === 'scripture' && i.label);
  if (verse) return String(verse.label).slice(0, 60);
  const cd = items.find((i) => i.kind === 'countdown');
  if (cd) return `${cd.title ? `${String(cd.title).trim()} ` : 'Countdown '}${Math.floor(cd.seconds / 60)}:${String(cd.seconds % 60).padStart(2, '0')}`.slice(0, 60);
  if (items.some((i) => i.kind === 'video')) return `${deckTitle || 'Slides'} · video`.slice(0, 60);
  if (items.some((i) => i.kind === 'clock')) return `${deckTitle || 'Slides'} · the clock`.slice(0, 60);
  return `${deckTitle || 'Slides'} · slide ${n}`.slice(0, 60);
}

/** The section that already holds a deck (every entry one of its slides), or null. @param {any[]} sections @param {string} deckId */
export function deckSection(sections, deckId) {
  return sections.find((s) => s.entries.length > 0 && s.entries.every((e) => e.item.kind === 'slide' && e.item.deck === deckId)) || null;
}

/**
 * Present a deck (the editor's "Present", window.castDesk.presentDeck): a section titled with
 * the deck's title holding one `slide` entry per visible slide, in order, at the END of the
 * plan, or in place of the section that already holds this deck (`replace`: the caller asked
 * first). `first` = the entry to put up.
 * @param {any[]} sections @param {any} deck @param {any} R @param {{ replace?: boolean, newId?: () => string }} [opts]
 */
export function planPresentDeck(sections, deck, R, opts = {}) {
  const make = opts.newId || placeholderId;
  if (!deck || typeof deck.id !== 'string') return { ok: false, error: 'That slideshow could not be read.' };
  const slides = (Array.isArray(deck.slides) ? deck.slides : []).filter((s) => s && !s.hidden);
  if (!slides.length) return { ok: false, error: 'Every slide in it is hidden. Show one first.' };
  const entries = slides.map((s, i) => {
    const id = make();
    return R.sanitizeLineupEntry({ id, item: { id, kind: 'slide', deck: deck.id, slide: s.id, title: slideTitle(s, deck.title, i + 1) } });
  });
  if (entries.some((e) => !e)) return { ok: false, error: 'That slideshow could not be read.' };
  const title = R.oneLine(deck.title, R.CAST_PLAN_TITLE_MAX) || 'Slides';
  const old = deckSection(sections, deck.id);
  let next = copySections(sections);
  let sectionId;
  if (old && opts.replace) {
    sectionId = old.id;
    next = next.map((s) => (s.id === old.id ? { ...s, title, entries } : s));
  } else {
    // An empty plan's one untouched section is used rather than leaving it empty above.
    const only = next.length === 1 && !next[0].entries.length ? next[0] : null;
    if (only) {
      sectionId = only.id;
      next = [{ ...only, title, entries }];
    } else {
      if (next.length >= R.CAST_PLAN_SECTIONS_MAX) return { ok: false, error: `The plan holds ${R.CAST_PLAN_SECTIONS_MAX} sections at most. Delete one first.` };
      sectionId = make();
      next.push({ id: sectionId, title, entries });
    }
  }
  const out = outcome(next, R);
  return out.ok ? { ...out, sectionId, first: entries[0].id, replaced: Boolean(old && opts.replace) } : out;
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
    if (kind !== 'clip') return 'That file will not play here. Choose a video that is MP4, MOV or WebM.';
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

/**
 * What the TV says when a YouTube video will not play (blocked, taken down, not allowed on
 * other sites). The TV's report carries the same words as its `title`, which is how the
 * phone and the desk know (no field of its own: the Worker passes only the ones it knows).
 */
export const VIDEO_FAILED_WORDS = 'This video could not be played.';

/** The TV could not play the video that is up. @param {any} stage @param {any} now */
export function videoFailed(stage, now) {
  const shown = stage && stage.show ? stage.show.button : null;
  return Boolean(shown && shown.kind === 'video' && now && now.button === shown.id && now.title === VIDEO_FAILED_WORDS);
}

const KIND_WORDS = { video: 'a YouTube video', clip: 'a video', facebook: 'a Facebook video', image: 'a picture', pdf: 'slides', text: 'text', screen: 'a shared screen', timer: 'a countdown', clock: 'the clock', scripture: 'Scripture', slide: 'a slide' };

/**
 * The "On the TV now" line. `short` leaves off the "On the TV now: " lead-in, for a page
 * that already has "On the TV now" as the heading above it (the desk).
 * A countdown's time left is counted here from `opts.at` (now, by the Worker's clock),
 * so the line ticks between state reads with no request of its own.
 * @param {{ stage: any, now: any, screenOnline: boolean }} s
 * @param {{ short?: boolean, at?: number, plan?: any }} [opts] plan = the plan (what was put up from it says where it is)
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
      : { main: 'The TV is not answering right now.', sub: 'The TV may be starting again. Keep this page open. Anything you send will show when it does.', online: false };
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
  // Put up from the plan (KVBC Awana 12): where it is in its section ("Store Night · 3 of 7").
  if (!sub && opts.plan && opts.plan.button && opts.plan.button === shown.id) {
    for (const s of opts.plan.sections || []) {
      const i = s.entries.findIndex((e) => e.id === opts.plan.on);
      if (i >= 0) { sub = `${s.title} · ${i + 1} of ${s.entries.length}`; break; }
    }
  }
  if (!screenOnline) sub = 'Waiting for the TV to pick it up.';
  const title = shown.kind === 'screen' || !shown.title ? '' : `: ${shown.title}`;
  const what = KIND_WORDS[shown.kind] || 'something';
  if (black) return { main: 'The TV is black.', sub: screenOnline ? `Underneath: ${what}${shown.kind === 'screen' || !shown.title ? '' : `, ${shown.title}`}.` : sub, online: screenOnline };
  // A slide's title reads after a comma in the long line ("On the TV now: a slide, Store opens
  // at 7:15"), never a second colon; the desk's short line is "A slide: Store opens at 7:15".
  if (screenOnline && videoFailed(stage, now)) return { main: VIDEO_FAILED_WORDS, sub: 'Show something else, or try it again.', online: true };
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
  if (problem) return { ok: false, error: /PowerPoint/.test(problem) ? 'That file is not a PDF or a PowerPoint. If your slides are in Keynote or another app, save them as a PDF there, then choose the PDF.' : problem };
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
      if (error === 'type') return 'That file is not a PowerPoint that will open here. Save it as a PDF and send that.';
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
  // A range of the deck (owner 2026-11-29: a deck split in the plan): Back stops at its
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

/** Something left up on the TV counts as use only while a presenter or the desk was there this recently. */
export const CAST_SHOW_STALE_MS = 90 * 60 * 1000;

/**
 * Whether Cast is in use now: a presenter connected, something on the TV that a presenter or
 * the desk put up or pressed within CAST_SHOW_STALE_MS (`touchedAt`: the Worker's last press, 0
 * when it does not say; the stage's own `at` counts too), a video playing, or the code being
 * shown (asked for within revealMs). A click or key on the TV counts too, but the page notes
 * that itself. A slide left up by someone who has gone home is NOT use (KVBC Awana 13), so
 * the hour unused can turn Cast off and clear the room.
 * @param {{ stage?: any, presenter?: boolean, revealAt?: number, now: number, revealMs: number, touchedAt?: number, playing?: boolean }} s
 */
export function castInUse({ stage, presenter, revealAt, now, revealMs, touchedAt, playing }) {
  if (presenter === true || playing === true) return true;
  if (stage && stage.show) {
    const at = Math.max(Number(touchedAt) || 0, Number(stage.show.at) || 0);
    // No time at all (an older Worker): as before, up means in use.
    if (!at || now - at < CAST_SHOW_STALE_MS) return true;
  }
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
 *   s.failedAt the phase it failed in   s.error its words   s.dest 'tv' | 'plan'
 *   s.notice an extra line (the desk falling back to the cloud)
 * @param {any} s
 * @returns {{ steps: { id: string, label: string, detail: string, state: 'done' | 'active' | 'todo' | 'failed' }[], percent: number, line: string, tone: 'work' | 'ok' | 'bad' }}
 */
export function slidesProgress(s) {
  const flow = s.flow === 'here' || s.flow === 'pdf' ? s.flow : 'cloud';
  const toPlan = s.dest === 'plan';
  const seconds = Math.max(0, Math.round(Number(s.seconds) || 0));
  const sent = Math.max(0, Math.min(1, Number(s.sent) || 0));
  const where = flow === 'here' ? 'lobby' : (s.where === 'lobby' || s.where === 'cloud' ? s.where : '');
  const expect = SLIDES_EXPECT_S[where || 'cloud'];
  // Making has no real percentage: the bar eases toward the end and never quite gets there.
  const making = 1 - Math.exp(-1.6 * (seconds / expect));
  const sentPct = `${Math.round(sent * 100)}%`;
  const soFar = seconds >= 3 ? ` · ${clock(seconds)} so far` : '';
  const tvLabel = toPlan ? 'Adding them to the plan' : 'Putting them on the TV';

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
  if (s.phase === 'done') { line = toPlan ? 'Done. The slides are in the plan, ready when you press Next.' : 'Done. The slides are on the TV.'; tone = 'ok'; }
  else if (s.phase === 'failed') { line = String(s.error || 'That did not work. Try again, or save it as a PDF and send that.'); tone = 'bad'; }
  else if (at === 'prepare') line = flow === 'here' ? 'Opening the file on this computer…' : 'Getting the file ready to send…';
  else if (at === 'send') line = flow === 'here' ? `The slides are made. Sending them to the TV… ${sentPct}` : `Sending ${flow === 'pdf' ? 'the slides' : 'the PowerPoint'}… ${sentPct}. Keep this page open.`;
  else if (at === 'make') {
    if (seconds >= expect * 2.5) line = where === 'lobby' ? `Still working (${clock(seconds)}). A big PowerPoint takes longer; it will switch to the cloud by itself if this computer is stuck.` : `Still working (${clock(seconds)}). The cloud can be slow when it is busy. Keep this page open.`;
    else if (where === 'lobby') line = flow === 'here' ? 'PowerPoint on this computer is turning each slide into a picture for the TV.' : 'The lobby computer is turning each slide into a picture for the TV.';
    else if (where === 'cloud') line = 'A computer in the cloud is turning each slide into a picture for the TV. Keep this page open.';
    else line = 'Turning each slide into a picture for the TV…';
  } else if (at === 'tv') line = toPlan ? 'Adding them to the plan…' : 'Putting the first slide on the TV…';
  if (s.notice && s.phase !== 'done' && s.phase !== 'failed') line = `${s.notice} ${line}`;
  return { steps, percent, line, tone };
}

/* ── My time: the presenter's own timer (owner 2026-12-02, for the one-time visitor). PRIVATE:
   drawn on the presenter's page only, kept in sessionStorage, never on the TV, never sent to
   the Worker. ── */

/** The visit's timer (sessionStorage): {min, startedAt} (startedAt 0 = waiting for the first thing up). */
export const TALK_KEY = 'awanaCastTalk.v1';
/** The quick picks, in minutes. */
export const TALK_PICKS = Object.freeze([5, 10, 15, 20, 30]);
/** Typed minutes at most (a three-hour service is the longest anyone means). */
export const TALK_MAX_MIN = 180;
/** It turns amber this long before the end (or at the last third of a shorter talk). */
export const TALK_WARN_MS = 5 * 60 * 1000;

/** Whole minutes typed or picked, 1..TALK_MAX_MIN, else 0. @param {unknown} v */
export function talkMinutes(v) {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim() || 'x');
  return Number.isInteger(n) && n >= 1 && n <= TALK_MAX_MIN ? n : 0;
}

/** A saved timer read back (anything odd = none). @param {unknown} raw the stored string */
export function talkFrom(raw) {
  try {
    const v = JSON.parse(String(raw || ''));
    const min = talkMinutes(v && v.min);
    if (!min) return null;
    const startedAt = Number(v.startedAt);
    return { min, startedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : 0 };
  } catch { return null; }
}

/** When it turns amber: 5 minutes left, or the last third of a talk shorter than 15. @param {number} limitMs */
export function talkWarnMs(limitMs) {
  return Math.min(TALK_WARN_MS, limitMs / 3);
}

/**
 * The timer's words and tone at `now`. Used counts up from the first thing on the TV; left
 * counts down to 0:00 and then OVER ("2:10 over"); amber from talkWarnMs, red at 0.
 * @param {{ min: number, startedAt: number } | null} t @param {number} now ms
 */
export function talkView(t, now) {
  if (!t || !talkMinutes(t.min)) return null;
  const limit = t.min * 60000;
  if (!t.startedAt) {
    return { started: false, tone: 'calm', used: '0:00', left: `${t.min} min`, line: `${t.min} min · starts when your first thing goes up`, fraction: 0, label: `Your timer: ${t.min} minutes, not started yet` };
  }
  const usedMs = Math.max(0, now - t.startedAt);
  const leftMs = limit - usedMs;
  const tone = leftMs <= 0 ? 'red' : leftMs <= talkWarnMs(limit) ? 'amber' : 'calm';
  const used = minSec(Math.floor(usedMs / 1000));
  const left = leftMs > 0 ? `${minSec(Math.ceil(leftMs / 1000))} left` : `${minSec(Math.floor(-leftMs / 1000))} over`;
  return { started: true, tone, used, left, line: `${used} used · ${left}`, fraction: Math.min(1, usedMs / limit), label: `Your timer: ${used} used, ${left}` };
}

/* ── The presenter view (owner 2026-12-02): a laptop at the front, like PowerPoint's ── */

/** The window is wide enough for the presenter view (a laptop or a tablet on its side). */
export const PRESENTER_VIEW_MIN_PX = 1000;

/**
 * What a key does in the presenter view (and the rehearsal): → / Space / PageDown next,
 * ← / PageUp back, B or "." the TV dark, Esc leaves. Null for anything else (and for any key
 * with Ctrl, Alt or the Windows / Cmd key held, so the browser's own shortcuts stay).
 * @param {{ key: string, ctrlKey?: boolean, altKey?: boolean, metaKey?: boolean }} e
 * @returns {'next' | 'back' | 'black' | 'leave' | null}
 */
export function presenterKey(e) {
  if (!e || e.ctrlKey || e.altKey || e.metaKey) return null;
  switch (e.key) {
    case 'ArrowRight': case ' ': case 'PageDown': case 'ArrowDown': return 'next';
    case 'ArrowLeft': case 'PageUp': case 'ArrowUp': return 'back';
    case 'b': case 'B': case '.': return 'black';
    case 'Escape': return 'leave';
    default: return null;
  }
}

/* ── Invite a presenter (owner 2026-12-02): a link sent ahead, things sent and rehearsed at home ── */

/** The invite on THIS device (localStorage, the one thing the presenter page keeps for days):
 *  {token, notes: {fileId: key}}. The link must work days later from the same browser; it holds
 *  only the presenter's own invite and the keys to their own notes, and goes when the invite ends. */
export const INVITE_KEY = 'awanaCastInvite.v1';
export const INVITE_TOKEN_RE = /^i[a-z0-9]{32}$/;

/** The invite token in an address's fragment (#invite=...), or ''. @param {string} hash */
export function inviteFromHash(hash) {
  const m = /(?:^#|&)invite=(i[a-z0-9]{32})(?:&|$)/.exec(String(hash || ''));
  return m ? m[1] : '';
}

/** The link the helper sends. @param {string} token @param {string} [home] */
export function inviteLink(token, home = CAST_HOME) {
  return `${home.replace(/\/?$/, '/')}#invite=${token}`;
}

/** A saved invite read back (anything odd = none). @param {unknown} raw */
export function inviteSaved(raw) {
  try {
    const v = JSON.parse(String(raw || ''));
    if (!v || !INVITE_TOKEN_RE.test(v.token)) return null;
    const notes = {};
    for (const [k, key] of Object.entries(v.notes && typeof v.notes === 'object' ? v.notes : {})) if (/^f[a-z0-9]{12,24}$/.test(k) && /^[A-Za-z0-9_-]{43}$/.test(String(key))) notes[k] = key;
    return { token: v.token, notes };
  } catch { return null; }
}

/** The next Sunday on or after a date (YYYY-MM-DD): the desk's default. @param {string} today */
export function nextSunday(today) {
  const [y, m, d] = String(today).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(t.getTime())) return '';
  t.setUTCDate(t.getUTCDate() + ((7 - t.getUTCDay()) % 7));
  return t.toISOString().slice(0, 10);
}

/** Today in the church's zone (YYYY-MM-DD). @param {Date} [now] */
export function churchToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** "Sunday, December 6" (written out here, as the clock's words are). @param {string} date YYYY-MM-DD */
export function dateWords(date) {
  const [y, m, d] = String(date).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(t.getTime())) return '';
  return `${WEEKDAYS[t.getUTCDay()]}, ${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`;
}

/** Bytes in words: "34 MB", "800 KB". @param {number} n */
export function mbWords(n) {
  const b = Math.max(0, Number(n) || 0);
  if (b >= 1024 * 1024) return `${Math.round(b / (1024 * 1024))} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}

/**
 * The helper's email (their own mail app; the Worker sends no mail): a mailto: link.
 * @param {{ name: string, date: string, link: string }} o
 */
export function inviteMail({ name, date, link }) {
  const { subject, body } = inviteMailParts({ name, date, link });
  return inviteMailTo(subject, body);
}

/** A mailto: link from a subject and a body. @param {string} subject @param {string} body */
export function inviteMailTo(subject, body) {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** What the writing helper sees in place of the presenter's link (the link is a secret). */
export const INVITE_LINK_MARK = '[LINK]';

/** How many times `part` is in `s`. @param {string} s @param {string} part */
function countOf(s, part) {
  return part ? String(s || '').split(part).length - 1 : 0;
}

/**
 * The invite's body as the writing helper may see it: the presenter's link swapped
 * for INVITE_LINK_MARK, so the invite token never leaves for the AI.
 * @param {string} body @param {string} link
 */
export function inviteForHelper(body, link) {
  return link ? String(body || '').split(link).join(INVITE_LINK_MARK) : String(body || '');
}

/**
 * A helper's wording with the presenter's link put back where INVITE_LINK_MARK is.
 * @param {string} words @param {string} link
 */
export function inviteFromHelper(words, link) {
  return String(words || '').replace(INVITE_LINK_MARK, () => link);
}

/**
 * A friendlier invite from the writing helper (owner 2026-12-03) is used only if
 * it still carries the presenter's link exactly once: the placeholder the helper
 * was sent (INVITE_LINK_MARK) or the link itself. The AI must never break it.
 * @param {string} words @param {string} link
 */
export function inviteKeepsLink(words, link) {
  return Boolean(link) && countOf(words, INVITE_LINK_MARK) + countOf(words, link) === 1;
}

/**
 * The invite's subject and body (inviteMail's words).
 * @param {{ name: string, date: string, link: string }} o
 */
export function inviteMailParts({ name, date, link }) {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  const subject = `Your presentation at Kennebec Valley Baptist Church, ${dateWords(date)}`;
  const body = [
    `Hi${first ? ` ${first}` : ''},`,
    '',
    `Here is your link to get ready for ${dateWords(date)}:`,
    link,
    '',
    'Open it on the laptop or phone you will bring. You can send your PowerPoint, PDF, videos or photos ahead and practice with them. On the night they will be waiting on our screen, and you can run them from the same device.',
    '',
    'See you then!',
  ].join('\n');
  return { subject, body };
}

/** One invite in the desk's list. @param {{ name: string, date: string, items: number, files: number, bytes: number }} inv @param {string} today */
export function inviteRowWords(inv, today) {
  const when = inv.date === today ? 'Tonight' : dateWords(inv.date);
  const what = inv.items ? `${inv.items} ${inv.items === 1 ? 'thing' : 'things'} sent${inv.bytes ? ` · ${mbWords(inv.bytes)}` : ''}` : 'Nothing sent yet';
  return { title: inv.name, sub: `${when} · ${what}` };
}

/** The desk's space line. @param {{ bytes: number, max: number, invites: any[], liveMax: number }} list */
export function invitesSpaceWords(list) {
  const open = Array.isArray(list.invites) ? list.invites.length : 0;
  return `${mbWords(list.bytes)} of ${mbWords(list.max)} used by invites · ${open} of ${list.liveMax} open`;
}

/** What the invite page says at the top. @param {{ name: string, date: string, today: string }} inv */
export function inviteHeadWords(inv) {
  const first = String(inv.name || '').trim().split(/\s+/)[0] || 'there';
  if (inv.date === inv.today) return { title: `It’s today, ${first}!`, lede: 'When you’re at church, connect to the TV with the numbers on it. Your things are already waiting there.' };
  if (inv.date < inv.today) return { title: `Thank you, ${first}`, lede: 'Your presentation day has passed. This link stops working soon.' };
  return { title: `Get ready for ${dateWords(inv.date).split(',')[0]}, ${first}`, lede: `Send your slides and videos ahead, then practice with them. On ${dateWords(inv.date)} they will be waiting on the church’s screen.` };
}

/**
 * The rehearsal's steps: every slide of every PDF (pages known once read), then each picture,
 * video or link as one step. `pages` = file id -> page count.
 * @param {{ id: string, kind: string, file?: string }[]} items @param {Record<string, number>} pages
 * @returns {{ item: number, page: number }[]}
 */
export function rehearsalSteps(items, pages) {
  const out = [];
  items.forEach((it, i) => {
    const n = it.kind === 'pdf' && it.file ? Math.max(1, Number(pages[it.file]) || 1) : 1;
    for (let p = 1; p <= n; p += 1) out.push({ item: i, page: p });
  });
  return out;
}
