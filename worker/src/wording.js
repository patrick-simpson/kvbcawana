// @ts-check
// Wording suggestions for the Church events card (owner 2026-12-02: "use AI to
// suggest alternative ways to word it to fit within the character limit ...
// also suggest ways to reword it to be better in general"; picked Cloudflare's
// free AI so everything stays free). routes.md 10.28.
//
// Cloudflare Workers AI through the Worker's own `AI` binding (wrangler.toml
// [ai]): no key, no secret, the account's free daily allowance (10,000
// neurons). One request = one model call of a few hundred tokens; a daily cap
// (`WORDING_PER_DAY`, storage `wording:day`) keeps it well inside the free
// allowance whoever presses the button. The text sent is what a leader typed
// into a public event notice: no names of children, nothing private.
//
// Every suggestion comes back cleaned (one line, the field's limit) and an
// over-long one is DROPPED, never cut: the point is wording that fits.

import { Doc } from './doc.js';
import { fail, json } from './http.js';
import { localTime } from './watcher.js';
import { CHURCH_EVENTS_LIMITS } from '../../shared/churchEvents.js';

/** The model: Meta's Llama 3.3 70B on Cloudflare (the fast build), free within the daily allowance. */
export const WORDING_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
/** Model calls a day, for the whole church (about 75 neurons each: under half the free allowance). */
export const WORDING_PER_DAY = 60;
/** The longest text a request may send. */
export const WORDING_TEXT_MAX = 400;
export const WORDING_FIELDS = Object.freeze(['title', 'blurb', 'where']);
const FIELD_WORDS = { title: 'the name of the event', blurb: 'one or two short sentences about the event', where: 'where the event is' };

/** One line, no markup, trimmed. @param {unknown} v @param {number} max */
function line(v, max) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * The prompt. `fit` = the text is over its limit; otherwise better wording.
 * @param {{ field: string, text: string, max: number, fit: boolean, context: { title?: string, when?: string } }} q
 */
export function wordingMessages({ field, text, max, fit, context }) {
  const system = [
    'You help a church write short notices for the lobby TV, which lists upcoming church events.',
    'Write in plain, warm, friendly English for families. No emoji, no hashtags, at most one exclamation mark.',
    'Keep every fact exactly as given: dates, times, prices, places and names. Never add a fact that was not given.',
    `Each suggestion must be ${max} characters or fewer, counting spaces. Count carefully.`,
    'Reply with JSON only, in this shape: {"suggestions": ["...", "...", "..."]} with exactly three different suggestions.',
  ].join(' ');
  const about = [context.title && field !== 'title' ? `The event: ${context.title}.` : '', context.when ? `When: ${context.when}.` : ''].filter(Boolean).join(' ');
  const ask = fit
    ? `This is ${FIELD_WORDS[field]}. It is ${text.length} characters, over the ${max}-character limit. Give three shorter ways to say it.`
    : `This is ${FIELD_WORDS[field]}. Give three better ways to say it: clearer, warmer or more inviting.`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: `${ask}${about ? ` ${about}` : ''}\n\nText: ${text}` },
  ];
}

/**
 * The suggestions in a model's answer: the JSON's list (or quoted lines if
 * the model wrote no JSON), cleaned, deduplicated, the original left out, and
 * any over the limit dropped.
 * @param {unknown} answer the model's text, or an already-parsed object
 * @param {{ max: number, text: string }} q
 * @returns {string[]}
 */
export function pickSuggestions(answer, { max, text }) {
  /** @type {unknown[]} */
  let list = [];
  let obj = answer;
  if (typeof answer === 'string') {
    const m = /\{[\s\S]*\}/.exec(answer);
    try { obj = m ? JSON.parse(m[0]) : null; } catch { obj = null; }
    // No JSON: only the numbered or bulleted lines, never the model's own chatter.
    if (!obj) {
      list = answer.split('\n')
        .filter((s) => /^\s*(?:\d+[.)]|[-*•])\s+/.test(s))
        .map((s) => s.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim().replace(/^["“]|["”]$/g, ''));
    }
  }
  if (obj && typeof obj === 'object' && Array.isArray(/** @type {any} */ (obj).suggestions)) list = /** @type {any} */ (obj).suggestions;
  const seen = new Set([line(text, 1000).toLowerCase()]);
  const out = [];
  for (const raw of list) {
    const s = line(typeof raw === 'string' ? raw : (raw && typeof raw === 'object' ? /** @type {any} */ (raw).text : ''), 1000).replace(/^["“]|["”]$/g, '').trim();
    if (!s || s.length > max || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length === 3) break;
  }
  return out;
}

export class Wording {
  /** @param {{ storage: any, env: any, now: () => number }} deps */
  constructor({ storage, env, now }) {
    this.env = env;
    this.now = now;
    this.day = new Doc(storage, 'wording:day', () => ({ date: '', count: 0 }));
  }

  /**
   * @param {any} b the request body
   * @returns {Promise<{ status: number, body: any }>}
   */
  async suggest(b) {
    const field = b && typeof b.field === 'string' && WORDING_FIELDS.includes(b.field) ? b.field : null;
    if (!field) return { status: 400, body: { error: 'Say which field: title, blurb or where.', reason: 'bad-field' } };
    const text = line(b.text, WORDING_TEXT_MAX);
    if (!text) return { status: 400, body: { error: 'Type some words first.', reason: 'no-text' } };
    const max = CHURCH_EVENTS_LIMITS[field];
    const ai = this.env && this.env.AI;
    if (!ai || typeof ai.run !== 'function') return { status: 503, body: { error: 'Wording suggestions are not set up on the sync service.', reason: 'not-configured' } };
    // The day's cap: counted BEFORE the call, so a failed call still counts (it may have cost neurons).
    await this.day.load();
    const today = localTime(this.now()).date;
    if (this.day.data.date !== today) this.day.data = { date: today, count: 0 };
    if (this.day.data.count >= WORDING_PER_DAY) return { status: 429, body: { error: 'That is all the suggestions for today. Try again tomorrow.', reason: 'daily-limit' } };
    this.day.data.count += 1;
    await this.day.save();
    const context = { title: line(b.context?.title, CHURCH_EVENTS_LIMITS.title), when: line(b.context?.when, 60) };
    const fit = text.length > max;
    let answer;
    try {
      const res = await ai.run(WORDING_MODEL, {
        messages: wordingMessages({ field, text, max, fit, context }),
        max_tokens: 400,
        temperature: 0.7,
        response_format: { type: 'json_schema', json_schema: { type: 'object', properties: { suggestions: { type: 'array', items: { type: 'string' } } }, required: ['suggestions'] } },
      });
      answer = res && (res.response ?? res);
    } catch (err) {
      console.error('[wording] the model call failed', err && /** @type {any} */ (err).message);
      return { status: 502, body: { error: 'The suggestion service did not answer. Try again in a minute.', reason: 'ai-failed' } };
    }
    const suggestions = pickSuggestions(answer, { max, text });
    return { status: 200, body: { suggestions, fit, max, left: Math.max(0, WORDING_PER_DAY - this.day.data.count) } };
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountWording(registry, core) {
  registry.add('POST', '/v1/church-events/suggest', 'session', async ({ body }) => {
    const r = await core.wording.suggest(await body());
    return r.status === 200 ? json(r.body) : fail(r.body.error, r.status, { reason: r.body.reason });
  });
}
