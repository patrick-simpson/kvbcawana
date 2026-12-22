// @ts-check
// The writing helper (owner 2026-12-02/03): Cloudflare's FREE AI (picked so
// everything stays free) behind every "Suggest wording" in the project.
// routes.md 10.28.
//
//   short texts   shorter ways when a text is over its limit, better ways
//                 otherwise: Church events (title, line, where), the Tonight
//                 notice, typed lobby slides, Cast's house line and slide words,
//                 the Invite a presenter email.
//   subjects      subject lines for a club email, from its words.
//   proofreading  spelling, grammar and punctuation only, the writer's words
//                 and formatting kept: the club email page, the Print tool.
//   a photo       the church's events sign read into events (a vision model).
//
// Cloudflare Workers AI through the Worker's own `AI` binding (wrangler.toml
// [ai]): no key, no secret, the account's free daily allowance (10,000
// neurons). ONE budget for all of it (`HELPER_NEURONS_PER_DAY`, storage
// `wording:day`), each call charged its estimated neurons BEFORE it runs, so
// whoever presses what, the day stays well inside the free allowance.
//
// PRIVACY. Nothing from the roster is ever sent. The texts are what a leader
// typed: public notices, slides, emails to parents, the newsletter. An email or
// newsletter could name a child, so those two are SCREENED first (`NameScreen`):
// each roster read (stationfeeds.js, the one the print stations already get)
// leaves only salted SHA-256 fingerprints of the active children's first names
// and full names, sealed under the state key (`wording:names`); a text with a
// capitalised word or a pair of words whose fingerprint matches is never sent
// ("names-a-child"). Common words that are also names ("Grace", "Joy") make it
// refuse too: it fails toward the child's privacy.
//
// Every suggestion comes back cleaned (one line, or its lines for the invite; the limit) and an over-long one
// is DROPPED, never cut: the point is wording that fits.

import { Doc } from './doc.js';
import { fixesOf, noNewFact, sameFacts } from './facts.js';
import { fail, json } from './http.js';
import { localTime, openState, sealState } from './watcher.js';
import { CHURCH_EVENTS_LIMITS, isDateKey } from '../../shared/churchEvents.js';

/** Text: Meta's Llama 3.3 70B on Cloudflare (the fast build). */
export const WORDING_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
/** Photos: Meta's Llama 3.2 11B Vision (needs a one-time "agree", sent by itself). */
export const VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
/** The whole project's daily budget, in Cloudflare's neurons (the free allowance is 10,000). */
export const HELPER_NEURONS_PER_DAY = 7000;
/** Neurons per million tokens (Cloudflare's published prices at 0.011 USD per 1,000 neurons). */
const RATES = {
  [WORDING_MODEL]: { in: 26668, out: 204805 },
  [VISION_MODEL]: { in: 4410, out: 61454 },
};
/** A photo's image, counted as tokens (generous). */
const IMAGE_TOKENS = 2000;
/** The license "agree" call: its prompt and answer, counted as tokens (generous). */
const AGREE_TOKENS = 16;
/** The longest text each kind of request may send. */
export const WORDING_TEXT_MAX = 400;
export const PROOF_TEXT_MAX = 8000;
/** The largest photo (bytes, after the page has shrunk it). */
export const PHOTO_BYTES_MAX = 900 * 1024;

/** The photo request's JSON (the image as base64 is 4/3 its size, plus headroom): the edge cap in index.js and the route's own read. */
export const PHOTO_BODY_MAX = 1300 * 1024;

/**
 * What each kind of text is, its limit, and what to ask for. `max: null` = the
 * page says (Cast's words: the box's own size), at most WORDING_TEXT_MAX.
 */
export const KINDS = Object.freeze({
  'event-title': { max: CHURCH_EVENTS_LIMITS.title, words: 'the name of a church event on the lobby TV' },
  'event-blurb': { max: CHURCH_EVENTS_LIMITS.blurb, words: 'one or two short sentences about a church event on the lobby TV' },
  'event-where': { max: CHURCH_EVENTS_LIMITS.where, words: 'where a church event is' },
  notice: { max: 200, words: 'a short notice shown on every screen in the church tonight (pickup changes, closures, reminders)' },
  'slide-eyebrow': { max: 60, words: 'the small line above a lobby TV slide' },
  'slide-text': { max: 500, words: 'the words of a lobby TV slide for children and parents at Awana' },
  'cast-house': { max: 60, words: 'one short welcome line under the church logo on the TV' },
  'cast-words': { max: null, words: 'the words in a text box on a presentation slide' },
  // Several lines (`multiline`): its line breaks go to the model and come back. The page
  // sends the presenter's link as the placeholder [LINK], never the link itself.
  invite: { max: 1000, multiline: true, words: 'an email inviting a guest presenter to show their slides at church on Sunday. Keep its line breaks between paragraphs, and keep the placeholder [LINK] exactly once, on its own line' },
});
/** The old field names of the Church events card. */
const EVENT_FIELDS = { title: 'event-title', blurb: 'event-blurb', where: 'event-where' };

/** One line, no markup, trimmed. @param {unknown} v @param {number} max */
function line(v, max) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Many lines, no markup characters, trimmed. @param {unknown} v @param {number} max */
function lines(v, max) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

/** Many lines, no markup, spaces within each line squashed, at most one blank line in a row. @param {unknown} v @param {number} max */
function paragraphs(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(/\r\n?/g, '\n').split('\n')
    // eslint-disable-next-line no-control-regex
    .map((l) => l.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

/** Tokens in a text, roughly (4 characters each, generous). @param {string} s */
const tokensOf = (s) => Math.ceil(String(s || '').length / 3.5);

/** The neurons a call may cost. @param {string} model @param {number} inTokens @param {number} outTokens */
export function neuronsFor(model, inTokens, outTokens) {
  const r = RATES[model] || RATES[WORDING_MODEL];
  return Math.ceil((inTokens * r.in + outTokens * r.out) / 1e6);
}

const STYLE = 'Write in plain, warm, friendly English for families at a Baptist church. No emoji, no hashtags, at most one exclamation mark. Keep every fact exactly as given: dates, times, prices, places and names. Never add a fact that was not given.';

/**
 * The prompt for a short text. `fit` = it is over its limit.
 * @param {{ words: string, text: string, max: number, fit: boolean, context: { title?: string, when?: string } }} q
 */
export function wordingMessages({ words, text, max, fit, context }) {
  const system = [
    'You help a church write short texts for its screens, slides and emails.',
    STYLE,
    `Each suggestion must be ${max} characters or fewer, counting spaces. Count carefully.`,
    'Reply with JSON only, in this shape: {"suggestions": ["...", "...", "..."]} with exactly three different suggestions.',
  ].join(' ');
  const about = [context.title ? `The event: ${context.title}.` : '', context.when ? `When: ${context.when}.` : ''].filter(Boolean).join(' ');
  const ask = fit
    ? `This is ${words}. It is ${text.length} characters, over the ${max}-character limit. Give three shorter ways to say it.`
    : `This is ${words}. Give three better ways to say it: clearer, warmer or more inviting.`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: `${ask}${about ? ` ${about}` : ''}\n\nText: ${text}` },
  ];
}

/**
 * The suggestions in a model's answer: the JSON's list (or the numbered or
 * bulleted lines if there is no JSON), cleaned, deduplicated, the original left
 * out, and any over the limit dropped.
 * @param {unknown} answer the model's text, or an already-parsed object
 * @param {{ max: number, text: string, multiline?: boolean, known?: string }} q `multiline`: keep line breaks (the invite);
 *   `known`: everything that was given, so a suggestion with a number, day, date or link not in it is dropped
 * @returns {string[]}
 */
export function pickSuggestions(answer, { max, text, multiline = false, known }) {
  const clean = multiline ? paragraphs : line;
  /** @type {unknown[]} */
  let list = [];
  const obj = typeof answer === 'string' ? parseJson(answer) : answer;
  if (obj && typeof obj === 'object' && Array.isArray(/** @type {any} */ (obj).suggestions)) list = /** @type {any} */ (obj).suggestions;
  else if (typeof answer === 'string') {
    // No JSON: only the numbered or bulleted lines, never the model's own chatter.
    list = answer.split('\n')
      .filter((s) => /^\s*(?:\d+[.)]|[-*•])\s+/.test(s))
      .map((s) => s.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim().replace(/^["“]|["”]$/g, ''));
  }
  const seen = new Set([clean(text, 1000).toLowerCase()]);
  const out = [];
  for (const raw of list) {
    const s = clean(typeof raw === 'string' ? raw : (raw && typeof raw === 'object' ? /** @type {any} */ (raw).text : ''), 1000).replace(/^["“]|["”]$/g, '').trim();
    if (!s || s.length > max || seen.has(s.toLowerCase()) || (known !== undefined && !noNewFact(known, s))) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length === 3) break;
  }
  return out;
}

/** The first JSON object in a text, or null. @param {string} s */
function parseJson(s) {
  const m = /\{[\s\S]*\}/.exec(String(s || ''));
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

/**
 * The proofreading prompt: spelling, grammar and punctuation only.
 * @param {{ text: string, what: string }} q
 */
export function proofMessages({ text, what }) {
  return [
    {
      role: 'system',
      content: [
        `You proofread ${what} for a church's Awana club.`,
        'Fix spelling, grammar and punctuation ONLY. Keep the writer\'s own words, tone, order and every line break.',
        'Do not add, remove or rephrase content. Do not change names, dates, times, prices, places or links.',
        'Keep these markers exactly as they are: lines starting "# " or "- ", **bold**, [words](link), [picture: name].',
        'Reply with JSON only: {"text": "<the whole corrected text>", "changes": ["<each change, a few words, e.g. recieve -> receive>"]}.',
        'If nothing needs fixing, return the text unchanged and an empty changes list.',
      ].join(' '),
    },
    { role: 'user', content: text },
  ];
}

/**
 * The proofread answer, cleaned: the corrected text (or the original when the
 * model returned none or something far off), and the list of changes, worked out
 * from the two texts (never what the model says it did). A correction that
 * touched a number, date, day, link or picture line is turned down whole.
 * @param {unknown} answer @param {string} original
 * @returns {{ text: string, changes: string[], turnedDown?: true }}
 */
export function pickProof(answer, original) {
  const obj = typeof answer === 'string' ? parseJson(answer) : answer;
  const text = obj && typeof obj === 'object' && typeof /** @type {any} */ (obj).text === 'string' ? lines(/** @type {any} */ (obj).text, PROOF_TEXT_MAX) : '';
  // A "correction" that lost or added much is not proofreading: keep the original.
  const ratio = original.length ? text.length / original.length : 1;
  if (!text || ratio < 0.85 || ratio > 1.15) return { text: original, changes: [] };
  if (!sameFacts(original, text)) return { text: original, changes: [], turnedDown: true };
  const changes = fixesOf(original, text).map((c) => (c.length > 120 ? `${c.slice(0, 117)}...` : c)).slice(0, 40);
  return changes.length ? { text, changes } : { text: original, changes: [] };
}

/**
 * The photo prompt: every event on a church's events sign.
 * @param {string} today local 'YYYY-MM-DD'
 */
export function photoPrompt(today) {
  return [
    `This is a photo of a church sign or flyer listing upcoming events. Today is ${today}.`,
    'List EVERY event on it. For each give: date as YYYY-MM-DD (choose the year so the date is today or later),',
    'time like "11 AM" or "" if none, title (the event\'s name), where (only if it is NOT at the church, else ""),',
    'and blurb (the event\'s description, as written).',
    'Copy the words as written; fix only obvious typos. Do not invent anything that is not on the sign.',
    'Reply with JSON only: {"events": [{"date": "...", "time": "...", "title": "...", "where": "...", "blurb": "..."}]}.',
  ].join(' ');
}

/**
 * The events read from a photo, cleaned but NOT cut to the limits (the card
 * shows what is too long, and the leader shortens it): a real date or "" (the
 * leader picks it), every field one line.
 * @param {unknown} answer @param {string} today
 */
export function pickPhotoEvents(answer, today) {
  const obj = typeof answer === 'string' ? parseJson(answer) : answer;
  const list = obj && Array.isArray(/** @type {any} */ (obj).events) ? /** @type {any[]} */ (/** @type {any} */ (obj).events) : [];
  const out = [];
  for (const e of list.slice(0, 30)) {
    if (!e || typeof e !== 'object') continue;
    const title = line(e.title, WORDING_TEXT_MAX);
    if (!title) continue;
    const date = isDateKey(e.date) && String(e.date) >= today ? String(e.date) : '';
    out.push({ date, time: line(e.time, 20), title, where: line(e.where, WORDING_TEXT_MAX), blurb: line(e.blurb, WORDING_TEXT_MAX) });
  }
  return out;
}

/** "data:image/jpeg;base64,..." to bytes, or null. @param {unknown} url */
export function imageBytes(url) {
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(url || ''));
  if (!m) return null;
  try {
    const bin = atob(m[1]);
    if (bin.length > PHOTO_BYTES_MAX) return null;
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch { return null; }
}

// ── The children's-name screen ──────────────────────────────────────────────

/** The salted fingerprint of one name. @param {string} salt @param {string} name */
async function fingerprint(salt, name) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${name.toLowerCase()}`));
  return [...new Uint8Array(d).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class NameScreen {
  /** @param {{ storage: any, secret: () => (string|undefined|null) }} deps */
  constructor({ storage, secret }) {
    this.storage = storage;
    this.secret = secret;
    /** @type {{ salt: string, first: Set<string>, full: Set<string> }|null} */
    this.set = null;
    /** SHA-256 digests `mentions` has made (a count for the tests, nothing else). */
    this.digests = 0;
  }

  /**
   * A fresh roster read: fingerprints of every active child's first name and
   * full name, nothing readable kept.
   * @param {{ header: string[], rows: string[][] }} roster
   */
  async takeRoster(roster) {
    const key = (h) => String(h || '').toLowerCase().replace(/[_\s]+/g, ' ').replace(/[?!.:]+$/, '').trim();
    const keys = (roster?.header || []).map(key);
    const fi = keys.indexOf('first name');
    const li = keys.indexOf('last name');
    const ii = keys.indexOf('inactive');
    if (fi < 0) return;
    const salt = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const first = new Set();
    const full = new Set();
    for (const row of roster.rows || []) {
      if (ii >= 0 && /^(y|yes|true|1|x|inactive)$/i.test(String(row[ii] || '').trim())) continue;
      const f = String(row[fi] || '').trim();
      const l = li >= 0 ? String(row[li] || '').trim() : '';
      if (f.length > 1) first.add(await fingerprint(salt, f));
      if (f && l) full.add(await fingerprint(salt, `${f} ${l}`));
    }
    this.set = { salt, first, full };
    const secret = this.secret();
    if (!secret) return;
    try { await this.storage.put('wording:names', await sealState(secret, { salt, first: [...first], full: [...full] })); } catch (err) { console.error('[wording] could not keep the name screen', err); }
  }

  async ready() {
    if (this.set) return true;
    const secret = this.secret();
    if (!secret) return false;
    const sealed = await this.storage.get('wording:names').catch(() => null);
    const open = sealed ? await openState(secret, sealed) : null;
    if (open && Array.isArray(open.first)) this.set = { salt: open.salt, first: new Set(open.first), full: new Set(open.full || []) };
    return !!this.set;
  }

  /**
   * Does the text (maybe) name an active child? A capitalised word that is a
   * child's first name, or two words in a row that are a child's full name.
   *
   * CPU (IP-20261209-04: the free plan gives a request 10 ms): every distinct
   * string is hashed once (`print` keeps them per call; `digests` counts them),
   * and a pair is hashed only when its first word is a child's first name (any
   * case: "liam stone" is caught as before) or a single letter (a roster first
   * name of one letter has no first-name fingerprint). A text of repeated words
   * costs a handful of digests, a long one about one per distinct word.
   * @param {string} text
   */
  async mentions(text) {
    if (!this.set) return false;
    const { salt, first, full } = this.set;
    const words = String(text || '').match(/[\p{L}][\p{L}'’-]*/gu) || [];
    // "Liam's", "Liam’s" and "Liam-John" are the child's name too: look at the word with its
    // possessive off and at each hyphen part. A first name must still be capitalised (the
    // screen's deliberate rule: a lowercase "grace" or "hope" is a word, not a child).
    const bases = words.map((w) => w.replace(/['’]s?$/i, '').replace(/^['’-]+|[-'’]+$/g, ''));
    /** @type {Map<string, Promise<string>>} */
    const prints = new Map();
    const print = (/** @type {string} */ s) => {
      const k = s.toLowerCase();
      let p = prints.get(k);
      if (!p) { p = fingerprint(salt, k); prints.set(k, p); this.digests += 1; }
      return p;
    };
    const caps = new Set();
    for (let i = 0; i < words.length; i += 1) {
      for (const f of [words[i], bases[i], ...bases[i].split('-')]) {
        if (f && /^\p{Lu}/u.test(f)) caps.add(f.toLowerCase());
      }
    }
    for (const f of caps) if (first.has(await print(f))) return true;
    const pairs = new Set();
    for (let i = 0; i + 1 < words.length; i += 1) {
      for (const w of new Set([words[i], bases[i]])) {
        if (!w || (w.length > 1 && !first.has(await print(w)))) continue;
        for (const n of new Set([words[i + 1], bases[i + 1]])) pairs.add(`${w} ${n}`.toLowerCase());
      }
    }
    for (const p of pairs) if (full.has(await print(p))) return true;
    return false;
  }
}

// ── The helper ──────────────────────────────────────────────────────────────

export class Wording {
  /** @param {{ storage: any, env: any, now: () => number, secret?: () => (string|undefined|null) }} deps */
  constructor({ storage, env, now, secret = () => null }) {
    this.env = env;
    this.now = now;
    this.day = new Doc(storage, 'wording:day', () => ({ date: '', neurons: 0 }));
    this.names = new NameScreen({ storage, secret });
    /** The vision model's license has been accepted (memory; sent again after a restart if needed). */
    this.agreed = false;
  }

  get ai() { return this.env && this.env.AI && typeof this.env.AI.run === 'function' ? this.env.AI : null; }

  /**
   * Charge the day's budget BEFORE a call (a failed call may still have cost).
   * @param {number} neurons @returns {Promise<{ ok: boolean, left: number }>}
   */
  async charge(neurons) {
    await this.day.load();
    const today = localTime(this.now()).date;
    if (this.day.data.date !== today || typeof this.day.data.neurons !== 'number') this.day.data = { date: today, neurons: 0 };
    if (this.day.data.neurons + neurons > HELPER_NEURONS_PER_DAY) return { ok: false, left: 0 };
    this.day.data.neurons += neurons;
    await this.day.save();
    return { ok: true, left: Math.max(0, HELPER_NEURONS_PER_DAY - this.day.data.neurons) };
  }

  /** How much of today's budget is left, roughly in "suggestions" (about 80 neurons each). */
  leftWords(left) { return Math.floor(left / 80); }

  /**
   * Shorter or better ways to say a short text.
   * @param {any} b {kind | field, text, max?, context?}
   * @returns {Promise<{ status: number, body: any }>}
   */
  async suggest(b) {
    const kind = b && typeof b.kind === 'string' ? b.kind : (b && EVENT_FIELDS[b.field]) || null;
    const spec = kind ? KINDS[kind] : null;
    if (!spec) return { status: 400, body: { error: 'Say what the text is for.', reason: 'bad-field' } };
    const text = spec.multiline ? paragraphs(b.text, WORDING_TEXT_MAX * 3) : line(b.text, WORDING_TEXT_MAX * 3);
    if (!text) return { status: 400, body: { error: 'Type some words first.', reason: 'no-text' } };
    const max = spec.max ?? Math.max(10, Math.min(WORDING_TEXT_MAX, Number.isFinite(Number(b.max)) ? Math.floor(Number(b.max)) : WORDING_TEXT_MAX));
    if (!this.ai) return { status: 503, body: { error: 'Wording suggestions are not set up on the sync service.', reason: 'not-configured' } };
    const context = { title: line(b.context?.title, 60), when: line(b.context?.when, 60) };
    const messages = wordingMessages({ words: spec.words, text, max, fit: text.length > max, context });
    const outTokens = Math.min(900, 120 + Math.ceil(max / 3) * 3);
    const c = await this.charge(neuronsFor(WORDING_MODEL, tokensOf(JSON.stringify(messages)), outTokens));
    if (!c.ok) return { status: 429, body: { error: 'That is all the suggestions for today. Try again tomorrow.', reason: 'daily-limit' } };
    let answer;
    try {
      const res = await this.ai.run(WORDING_MODEL, {
        messages, max_tokens: outTokens, temperature: 0.7,
        response_format: { type: 'json_schema', json_schema: { type: 'object', properties: { suggestions: { type: 'array', items: { type: 'string' } } }, required: ['suggestions'] } },
      });
      answer = res && (res.response ?? res);
    } catch (err) {
      console.error('[wording] the model call failed', err && /** @type {any} */ (err).message);
      return { status: 502, body: { error: 'The suggestion service did not answer. Try again in a minute.', reason: 'ai-failed' } };
    }
    // The invite's own prompt says it is for Sunday.
    const known = [text, context.title, context.when, kind === 'invite' ? spec.words : ''].join('\n');
    const suggestions = pickSuggestions(answer, { max, text, multiline: !!spec.multiline, known });
    return { status: 200, body: { suggestions, fit: text.length > max, max, left: this.leftWords(c.left) } };
  }

  /**
   * Three subject lines for an email, from its words. Screened for children's names.
   * @param {any} b {text}
   */
  async subjects(b) {
    const text = lines(b?.text, 4000);
    if (!text) return { status: 400, body: { error: 'Write the email first.', reason: 'no-text' } };
    const screen = await this.screen(text);
    if (screen) return screen;
    if (!this.ai) return { status: 503, body: { error: 'Suggestions are not set up on the sync service.', reason: 'not-configured' } };
    const max = 80;
    const messages = [
      { role: 'system', content: `You write email subject lines for a church's Awana club, to parents. ${STYLE} Each subject must be ${max} characters or fewer. Reply with JSON only: {"suggestions": ["...", "...", "..."]} with three different subjects.` },
      { role: 'user', content: `The email:\n${text}` },
    ];
    const c = await this.charge(neuronsFor(WORDING_MODEL, tokensOf(text) + 200, 150));
    if (!c.ok) return { status: 429, body: { error: 'That is all the suggestions for today. Try again tomorrow.', reason: 'daily-limit' } };
    let answer;
    try { answer = (await this.ai.run(WORDING_MODEL, { messages, max_tokens: 150, temperature: 0.7 }))?.response; } catch { return { status: 502, body: { error: 'The suggestion service did not answer. Try again in a minute.', reason: 'ai-failed' } }; }
    return { status: 200, body: { suggestions: pickSuggestions(answer, { max, text: '', known: text }), left: this.leftWords(c.left) } };
  }

  /**
   * Proofread an email or the newsletter. Screened for children's names.
   * @param {any} b {text} @param {'email'|'letter'} what
   */
  async proofread(b, what) {
    const text = lines(b?.text, PROOF_TEXT_MAX + 1);
    if (!text) return { status: 400, body: { error: 'There is nothing to check yet.', reason: 'no-text' } };
    if (text.length > PROOF_TEXT_MAX) return { status: 400, body: { error: `That is too long to check at once (${PROOF_TEXT_MAX.toLocaleString('en-US')} letters at most).`, reason: 'too-long' } };
    const screen = await this.screen(text);
    if (screen) return screen;
    if (!this.ai) return { status: 503, body: { error: 'Proofreading is not set up on the sync service.', reason: 'not-configured' } };
    const outTokens = Math.min(4000, tokensOf(text) + 300);
    const c = await this.charge(neuronsFor(WORDING_MODEL, tokensOf(text) + 250, outTokens));
    if (!c.ok) return { status: 429, body: { error: 'That is all the checking for today. Try again tomorrow.', reason: 'daily-limit' } };
    let answer;
    try {
      const res = await this.ai.run(WORDING_MODEL, {
        messages: proofMessages({ text, what: what === 'email' ? 'an email to parents' : 'a printed newsletter' }),
        max_tokens: outTokens, temperature: 0.1,
        response_format: { type: 'json_schema', json_schema: { type: 'object', properties: { text: { type: 'string' }, changes: { type: 'array', items: { type: 'string' } } }, required: ['text', 'changes'] } },
      });
      answer = res && (res.response ?? res);
    } catch (err) {
      console.error('[wording] proofreading failed', err && /** @type {any} */ (err).message);
      return { status: 502, body: { error: 'The checking service did not answer. Try again in a minute.', reason: 'ai-failed' } };
    }
    const proof = pickProof(answer, text);
    return { status: 200, body: { ...proof, unchanged: proof.text === text, left: this.leftWords(c.left) } };
  }

  /** null when the text may be sent; else the refusal. @param {string} text */
  async screen(text) {
    if (!(await this.names.ready())) return { status: 409, body: { error: 'Not ready yet: the check needs the roster read first (within the hour on club nights). Try again later.', reason: 'names-unknown' } };
    if (await this.names.mentions(text)) return { status: 422, body: { error: 'This looks like it names a child, so it is not sent to the AI. Take the name out (or use initials) to check it.', reason: 'names-a-child' } };
    return null;
  }

  /**
   * The events on a photo of the church's sign.
   * @param {any} b {image: data URL}
   */
  async fromPhoto(b) {
    const bytes = imageBytes(b?.image);
    if (!bytes) return { status: 400, body: { error: 'Send a photo (JPEG or PNG) of the sign.', reason: 'bad-image' } };
    if (!this.ai) return { status: 503, body: { error: 'Reading photos is not set up on the sync service.', reason: 'not-configured' } };
    const today = localTime(this.now()).date;
    // The license "agree" (once after each restart) is charged with the photo, like any call.
    const agree = this.agreed ? 0 : neuronsFor(VISION_MODEL, AGREE_TOKENS, AGREE_TOKENS);
    const c = await this.charge(neuronsFor(VISION_MODEL, IMAGE_TOKENS + 300, 1500) + agree);
    if (!c.ok) return { status: 429, body: { error: 'That is all the photo reading for today. Try again tomorrow.', reason: 'daily-limit' } };
    const run = () => this.ai.run(VISION_MODEL, { prompt: photoPrompt(today), image: Array.from(bytes), max_tokens: 1500, temperature: 0.1 });
    let answer;
    try {
      if (!this.agreed) {
        // Meta's license for this model is accepted once per account by sending "agree" (Cloudflare's page).
        try { await this.ai.run(VISION_MODEL, { prompt: 'agree', max_tokens: AGREE_TOKENS }); } catch { /* already agreed, or it says so below */ }
        this.agreed = true;
      }
      answer = (await run())?.response;
    } catch (err) {
      console.error('[wording] reading the photo failed', err && /** @type {any} */ (err).message);
      return { status: 502, body: { error: 'The photo could not be read. Try again, or a clearer photo.', reason: 'ai-failed' } };
    }
    const events = pickPhotoEvents(answer, today);
    return { status: 200, body: { events, left: this.leftWords(c.left) } };
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountWording(registry, core) {
  const answer = (/** @type {{ status: number, body: any }} */ r) => (r.status === 200 ? json(r.body) : fail(r.body.error, r.status, { reason: r.body.reason }));
  const w = () => /** @type {Wording} */ (core.wording);
  registry.add('POST', '/v1/church-events/suggest', 'session', async ({ body }) => answer(await w().suggest(await body())));
  registry.add('POST', '/v1/church-events/from-photo', 'session', async ({ body }) => answer(await w().fromPhoto(await body(PHOTO_BODY_MAX))));
  registry.add('POST', '/v1/helper/suggest', 'session', async ({ body }) => answer(await w().suggest(await body())));
  registry.add('POST', '/v1/helper/proofread', 'session', async ({ body }) => answer(await w().proofread(await body(), 'letter')));
  // The club email page signs in with a director's token, not the church session.
  const sender = (/** @type {(b: any) => Promise<{ status: number, body: any }>} */ fn) => async (/** @type {any} */ ctx) => {
    const who = core.clubMail ? await core.clubMail.who(ctx.request, () => core.authorized(ctx.request), ctx.ip) : null;
    if (!who) return fail('Not signed in.', 401, { reason: 'signed-out' });
    return answer(await fn(await ctx.body()));
  };
  registry.add('POST', '/v1/mail/helper/subjects', 'public', sender((b) => w().subjects(b)));
  registry.add('POST', '/v1/mail/helper/proofread', 'public', sender((b) => w().proofread(b, 'email')));
}
