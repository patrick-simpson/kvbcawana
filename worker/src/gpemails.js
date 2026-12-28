// @ts-check
// New family emails from the Grand Prix sign-up (owner 2026-12-11: "if we find a clubber match,
// but the email provided is not on file. It should be added to their profile in TwoTimTwo." The
// owner chose: LEADER APPROVES, THEN AUTO-ADD). routes.md 10.34.
//
// When a sign-up used a household match (gplookup.js confirm) and the parent typed an email that
// is NOT among that family's on-file emails, a PENDING item is kept. Nothing reaches TwoTimTwo
// without a leader's tap: a stranger who knows a child's full name could otherwise attach their
// own address to any family.
//
// The leaders' card lists the items ("New emails to add"): the email (opened HERE, only for a
// signed-in leader, at request time), the family (the matched child's name sealed to the Grand
// Prix key, opened in the leader's browser). "Add to TwoTimTwo":
//   TWOTIMTWO_WRITES off (the default, wrangler.toml): the MANUAL way. The answer is the email and
//       a link to that family's TwoTimTwo page; the leader adds it there and taps "Done".
//   TWOTIMTWO_WRITES look: the supervised test. The Worker reads the family's edit form and
//       answers its SHAPE only (field names masked, how many email fields, empty or not, the
//       token there or not). It posts nothing.
//   TWOTIMTWO_WRITES on: the Worker adds it itself (addHouseholdEmail): reads the form, fills the
//       first EMPTY email field (never overwrites one), posts every other field back exactly as
//       the form held it, then reads the form again to confirm. An answer that proves nothing is
//       `unsure`: never posted again; the leader checks by hand.
// Only a deploy flips the switch (not the settings page): see routes.md 10.34 for the owner's
// live-test plan.
//
// STORED (nothing plain):
//   gpemails:secret      32 random bytes, this Worker's own (made on first use)
//   gpemails:list        {v: 1, items: [{id, at, signup, hh, em, state, err?, tries, typedBy}]}
//                        hh = HMAC of the on-file emails, em = HMAC of the new one (dedupe)
//   gpemails:item:<id>   {box, fam}: box = AES-GCM (Worker key) of {email, onFile, kid, mask}:
//                        kid = an HMAC of the child's name (to find the household), mask its
//                        masked label ("M···n Q···r"), never the name (IP-20261216-17; an item
//                        kept before then may still hold `child` until it expires);
//                        fam = the child's name sealed to the Grand Prix public key
// Items expire after GP_EMAILS_TTL_MS (60 days); at most GP_EMAILS_MAX are kept. Never logged:
// an email, a name, a household id.

import { json, fail } from './http.js';
import { hmac, randomBytes, toBase64Url, toHex } from './crypto.js';
import { base64ToBytes, bytesToBase64, pad, unpad } from '../../shared/cloud-crypto.js';
import { maskEmail, maskFirst, normalizeEmail, normalizeName, sealSibling } from '../../shared/gpHousehold.js';
import { DEFAULT_HOST, documentOf, isLoginPage, parseCsvRows } from './twotimtwo.js';
import { INTERACTIVE_WAIT_MS } from './readbudget.js';
import { mask } from './peek.js';
import { watchWindow } from './watcher.js';

/** Pending items kept at most (a new one past this is not kept). */
export const GP_EMAILS_MAX = 200;
/** A pending item is deleted this long after it was made. */
export const GP_EMAILS_TTL_MS = 60 * 24 * 60 * 60 * 1000;
/** Pending items one sign-up may make. */
export const GP_EMAILS_PER_SIGNUP = 2;
/**
 * The family's edit page on TwoTimTwo, `{id}` = the Household ID from /household/csv.
 * UNVERIFIED (Yii's usual CRUD path; no saved page shows it): the owner's live test, step 2
 * (routes.md 10.34), checks it with TWOTIMTWO_WRITES = "look" before anything is posted.
 */
export const HOUSEHOLD_EDIT_PATH = '/household/update/{id}';
/** The households list: where a leader finds the family when the exact page is not known. */
export const HOUSEHOLD_LIST_PATH = '/household/admin';
/** What a pending item may be. */
export const STATES = Object.freeze(['pending', 'manual', 'writing', 'unsure']);

const BOX_PAD = 512;
const ID_RE = /^[A-Za-z0-9_-]{16}$/;
const EMAIL_FIELD_RE = /e-?mail/i;
const enc = new TextEncoder();

/** The switch, read from the deploy's env only: 'off' | 'look' | 'on'. @param {Record<string, any>} env */
export function writesMode(env) {
  const v = String(env?.TWOTIMTWO_WRITES || 'off').trim().toLowerCase();
  return v === 'on' || v === 'look' ? v : 'off';
}

/** @param {string} id */
export function householdPath(id) {
  return HOUSEHOLD_EDIT_PATH.replace('{id}', encodeURIComponent(id));
}

/** The family's masked label: kept in the box since IP-20261216-17, else made from an older box's `child`. @param {any} box */
function maskOfBox(box) {
  if (typeof box.mask === 'string') return box.mask;
  const [first, ...rest] = String(box.child || '').split(' ');
  return `${maskFirst(first)} ${rest.length ? maskFirst(rest.join(' ')) : ''}`.trim();
}

// ── TwoTimTwo's pages (pure) ────────────────────────────────────────────────

/**
 * The household export (/household/csv): the ONE household whose emails include an on-file
 * email AND whose Active Clubbers lists the matched child. null when none or more than one.
 * The CSV lives in memory for this call only.
 * @param {string} text @param {string[]} onFile normalized
 * @param {string | Set<string>} child "First Last", or the normalized names that are the child
 * @returns {string|null} the Household ID
 */
export function findHousehold(text, onFile, child) {
  const t = String(text || '');
  if (!t || isLoginPage(t) || /^\s*</.test(t)) return null;
  const rows = parseCsvRows(t);
  if (!rows.length) return null;
  const head = rows[0].map((h) => String(h || '').trim().toLowerCase().replace(/\s+/g, ' '));
  const idCol = head.indexOf('household id');
  const kidsCol = head.indexOf('active clubbers');
  const mailCols = head.map((h, i) => (/^(alt )?e-?mail$/.test(h) ? i : -1)).filter((i) => i >= 0);
  if (idCol < 0 || kidsCol < 0 || !mailCols.length) return null;
  const want = new Set(onFile);
  const isKid = typeof child === 'string' ? ((/** @type {string} */ n) => n === normalizeName(child)) : ((/** @type {string} */ n) => child.has(n));
  const ids = new Set();
  for (const r of rows.slice(1)) {
    const id = String(r[idCol] || '').trim();
    if (!/^\d{1,12}$/.test(id)) continue;
    const mails = mailCols.flatMap((i) => String(r[i] || '').split(/[\s,;]+/)).map(normalizeEmail).filter(Boolean);
    if (!mails.some((m) => want.has(m))) continue;
    const kids = String(r[kidsCol] || '').split(',').map(normalizeName);
    if (kids.some(isKid)) ids.add(id);
  }
  return ids.size === 1 ? [...ids][0] : null;
}

/**
 * The family's edit form as a browser would post it: every successful control in order (a
 * checked box or radio only, a select's chosen option, a textarea's text; disabled ones left
 * out; the first named submit button last, as a click sends it), the email fields (text or
 * email inputs whose name says email), and the CSRF token. null: no single such form.
 * @param {string} html
 * @returns {{ action: string, fields: [string, string][], emails: { name: string, value: string }[], token: string, submit: [string, string] | null } | null}
 */
export function householdForm(html) {
  if (!html || isLoginPage(html)) return null;
  const doc = documentOf(html);
  const forms = [...doc.querySelectorAll('form')].filter((f) => String(f.getAttribute('method') || 'get').toLowerCase() === 'post'
    && [...f.querySelectorAll('input')].some((el) => isEmailInput(el)));
  if (forms.length !== 1) return null;
  const f = forms[0];
  /** @type {[string, string][]} */
  const fields = [];
  /** @type {[string, string] | null} */
  let submit = null;
  const emails = [];
  for (const el of f.querySelectorAll('input, select, textarea')) {
    const name = String(el.getAttribute('name') || '');
    if (!name || el.hasAttribute('disabled')) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === 'input') {
      const type = String(el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'submit' || type === 'image') { if (!submit) submit = [name, String(el.getAttribute('value') ?? '')]; continue; }
      if (type === 'button' || type === 'reset' || type === 'file') continue;
      if ((type === 'checkbox' || type === 'radio') && !el.hasAttribute('checked')) continue;
      const value = String(el.getAttribute('value') ?? (type === 'checkbox' || type === 'radio' ? 'on' : ''));
      if (isEmailInput(el)) emails.push({ name, value });
      fields.push([name, value]);
    } else if (tag === 'select') {
      const options = [...el.querySelectorAll('option')];
      const chosen = options.filter((o) => o.hasAttribute('selected'));
      const sent = el.hasAttribute('multiple') ? chosen : [chosen[chosen.length - 1] || options[0]].filter(Boolean);
      for (const o of sent) fields.push([name, String(o.getAttribute('value') ?? o.textContent ?? '').trim()]);
    } else if (tag === 'textarea') {
      fields.push([name, String(el.textContent || '').replace(/^\r?\n/, '')]);
    }
  }
  for (const b of f.querySelectorAll('button')) {
    const type = String(b.getAttribute('type') || 'submit').toLowerCase();
    const name = String(b.getAttribute('name') || '');
    if (!submit && type === 'submit' && name) submit = [name, String(b.getAttribute('value') ?? '')];
  }
  const tokenField = fields.find(([n]) => n === 'YII_CSRF_TOKEN');
  return { action: String(f.getAttribute('action') || ''), fields, emails, token: tokenField ? tokenField[1] : '', submit };
}

/** @param {Element} el */
function isEmailInput(el) {
  const type = String(el.getAttribute('type') || 'text').toLowerCase();
  return (type === 'text' || type === 'email') && EMAIL_FIELD_RE.test(String(el.getAttribute('name') || ''));
}

/** The form's shape for the "look" step: names masked, never a value. @param {ReturnType<typeof householdForm>} form */
export function formShape(form) {
  if (!form) return { found: false };
  return {
    found: true,
    action: mask(form.action.replace(/\?.*$/, '')),
    fields: form.fields.length,
    names: [...new Set(form.fields.map(([n]) => mask(n)))].slice(0, 80),
    emailFields: form.emails.map((e) => ({ name: mask(e.name), empty: !e.value.trim() })),
    token: Boolean(form.token),
    submit: form.submit ? mask(form.submit[0]) : null,
  };
}

// ── the write (behind TWOTIMTWO_WRITES = "on") ──────────────────────────────

/**
 * Add `email` to one TwoTimTwo household, as the church's dedicated user. Reads the edit form (one
 * read slot), refuses unless exactly one email field is EMPTY to take it (never overwrites) and
 * the form's own emails show it is the family on file, posts the form back with every other
 * field exactly as read (the CSRF token included), then reads the form again (one slot) and
 * confirms the email is there and nothing else moved.
 *   added    the read-back shows it
 *   already  the form already held it (nothing posted)
 *   refused  nothing was changed (with `error`): not posted, or the form's own error answer
 *   unknown  posted, and nothing proves what happened: never post it again by itself
 * @param {any} client a TwoTimTwoClient (page, request)
 * @param {{ householdId: string, email: string, onFile: string[], waitMs?: number }} w
 * @returns {Promise<{ outcome: 'added'|'already'|'refused'|'unknown', error?: string }>}
 */
export async function addHouseholdEmail(client, w) {
  const email = normalizeEmail(w.email);
  if (!email || !/^\d{1,12}$/.test(String(w.householdId))) return { outcome: 'refused', error: 'bad' };
  const path = householdPath(w.householdId);
  const waitMs = w.waitMs ?? INTERACTIVE_WAIT_MS;
  const page = await client.page(path, { waitMs, kind: 'household-form' });
  if (!page.ok) return { outcome: 'refused', error: page.error || 'unreadable' };
  const form = householdForm(page.html);
  if (!form) return { outcome: 'refused', error: 'no-form' };
  if (!form.token) return { outcome: 'refused', error: 'no-token' };
  const now = form.emails.map((e) => normalizeEmail(e.value)).filter(Boolean);
  if (now.includes(email)) return { outcome: 'already' };
  // The family on file: one of its emails must be one the match found (a changed or wrong record: no).
  const onFile = new Set((w.onFile || []).map(normalizeEmail).filter(Boolean));
  if (!now.some((e) => onFile.has(e))) return { outcome: 'refused', error: 'not-that-family' };
  const target = form.emails.find((e) => !e.value.trim());
  if (!target) return { outcome: 'refused', error: 'no-room' };
  const body = new URLSearchParams();
  for (const [n, v] of form.fields) body.append(n, n === target.name ? email : v);
  if (form.submit) body.append(form.submit[0], form.submit[1]);
  let res;
  try {
    res = await client.request(form.action || path, { method: 'POST', form: body, stopAtLogin: true });
  } catch (err) {
    // The post may have been made (a redirect hop's slot refused, a timeout): unknown.
    return { outcome: 'unknown', error: err instanceof Error && err.name === 'ReadBusy' ? 'read-busy' : 'network' };
  }
  if (/\/site\/login/i.test(res.path) || isLoginPage(res.html)) return { outcome: 'refused', error: 'signed-out' };
  if (res.status >= 400 && res.status < 500) return { outcome: 'refused', error: `http-${res.status}` };
  const formError = res.status === 200 && /class=["'][^"']*errorSummary/i.test(res.html);
  // Read it back: the email is there, and every other field holds what was posted.
  const back = await client.page(path, { waitMs, kind: 'household-form' });
  const after = back.ok ? householdForm(back.html) : null;
  if (!after) return formError ? { outcome: 'refused', error: 'form-error' } : { outcome: 'unknown', error: 'no-read-back' };
  const has = after.emails.some((e) => e.name === target.name && normalizeEmail(e.value) === email);
  if (!has) return formError ? { outcome: 'refused', error: 'form-error' } : { outcome: 'unknown', error: 'not-shown' };
  const key = (/** @type {[string, string][]} */ list) => list.filter(([n]) => n !== 'YII_CSRF_TOKEN' && n !== target.name).map(([n, v]) => `${n}=${v}`).sort().join('\n');
  if (key(after.fields) !== key(form.fields)) return { outcome: 'added', error: 'other-fields-moved' };
  return { outcome: 'added' };
}

// ── the pending list ────────────────────────────────────────────────────────

export class GpEmails {
  /**
   * @param {{ storage: any, now: () => number, env: () => Record<string, any>, grandPrix: () => any,
   *   client: () => any, logChange?: (fields: Record<string, any>, request: Request|null) => Promise<any>,
   *   log?: (line: string) => void }} deps
   *   client: the TwoTimTwo client (watcher.clientFor()), null when not set up
   */
  constructor({ storage, now, env, grandPrix, client, logChange, log }) {
    this.storage = storage;
    this.now = now;
    this.env = env;
    this.grandPrix = grandPrix;
    this.client = client;
    this.logChange = logChange || (async () => null);
    this.log = log || (() => {});
    /** @type {Promise<{ tag: Uint8Array, box: CryptoKey }>|null} */
    this.keysP = null;
    /** @type {{ v: 1, items: any[] }|null} */
    this.data = null;
    /** @type {Promise<void>|null} */
    this.loading = null;
    /** Items an "Add to TwoTimTwo" is working on (memory). @type {Set<string>} */
    this.inFlight = new Set();
  }

  keys() {
    if (!this.keysP) {
      this.keysP = (async () => {
        let s = await this.storage.get('gpemails:secret');
        if (typeof s !== 'string') { s = bytesToBase64(randomBytes(32)); await this.storage.put('gpemails:secret', s); }
        const raw = /** @type {Uint8Array} */ (base64ToBytes(s));
        const boxRaw = await hmac(raw, 'gpemails-box');
        return {
          tag: await hmac(raw, 'gpemails-tag'),
          box: await crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (boxRaw), 'AES-GCM', false, ['encrypt', 'decrypt']),
        };
      })().catch((err) => { this.keysP = null; throw err; });
    }
    return this.keysP;
  }

  /** @param {string} id @param {any} value */
  async sealBox(id, value) {
    const body = enc.encode(JSON.stringify(value));
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`gpe1|${id}`) }, (await this.keys()).box,
      pad(body, Math.ceil((body.length + 4) / BOX_PAD) * BOX_PAD)));
    return `${bytesToBase64(iv)}.${bytesToBase64(ct)}`;
  }

  /** @param {string} id @param {unknown} box */
  async openBox(id, box) {
    try {
      const [ivB, ctB] = String(box).split('.');
      const iv = base64ToBytes(ivB); const ct = base64ToBytes(ctB);
      if (!iv || !ct) return null;
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: /** @type {Uint8Array<ArrayBuffer>} */ (iv), additionalData: enc.encode(`gpe1|${id}`) },
        (await this.keys()).box, /** @type {Uint8Array<ArrayBuffer>} */ (ct)));
      const body = unpad(pt);
      return body ? JSON.parse(new TextDecoder().decode(body)) : null;
    } catch {
      return null;
    }
  }

  /** @param {string} s */
  async tag(s) { return toHex(await hmac((await this.keys()).tag, s)).slice(0, 32); }

  async load() {
    if (!this.loading) {
      this.loading = (async () => {
        const stored = await this.storage.get('gpemails:list');
        if (this.data === null) {
          this.data = stored && Array.isArray(stored.items) ? stored : { v: 1, items: [] };
          // A fresh object: an item left `writing` was cut off mid-post (a restart). Its post may
          // have gone, so it is unsure and never posted again by itself.
          for (const i of /** @type {any} */ (this.data).items) if (i.state === 'writing') { i.state = 'unsure'; i.err = 'interrupted'; }
        }
      })().catch((err) => { this.loading = null; throw err; });
    }
    await this.loading;
    return /** @type {{ v: 1, items: any[] }} */ (this.data);
  }

  async save() { await this.storage.put('gpemails:list', this.data); }

  /** Delete one item (its box too). @param {string} id */
  async remove(id) {
    const d = await this.load();
    d.items = d.items.filter((i) => i.id !== id);
    await this.save();
    await this.storage.delete(`gpemails:item:${id}`);
  }

  /**
   * The sign-up was cancelled (grandprix.js cancelEntry), maybe with "This wasn't me": the address typed in it
   * goes, so no leader adds a stranger's to the family. One being added now, or that may have been, stays for a leader to check. Never throws.
   * @param {string} signup
   */
  async forget(signup) {
    try {
      const d = await this.load();
      for (const i of d.items.filter((x) => x.signup === signup && ['pending', 'manual'].includes(x.state) && !this.inFlight.has(x.id))) await this.remove(i.id);
    } catch (err) { console.error('[gpemails] could not delete a cancelled sign-up\'s email', err instanceof Error ? err.name : 'error'); }
  }

  /** Items past GP_EMAILS_TTL_MS deleted (the list and the cron). */
  async purge() {
    const d = await this.load();
    const t = this.now();
    const old = d.items.filter((i) => !(t - i.at < GP_EMAILS_TTL_MS));
    if (!old.length) return 0;
    d.items = d.items.filter((i) => t - i.at < GP_EMAILS_TTL_MS);
    await this.save();
    for (const i of old) await this.storage.delete(`gpemails:item:${i.id}`);
    return old.length;
  }

  /**
   * THE HOOK (gplookup.js confirm, after the household token and the sign-up's own token are
   * checked): the sign-up matched a family on file; if the email the parent typed is not one of
   * that family's, keep it pending for a leader. Never throws (the confirmation goes on).
   * @param {{ signup: string, typed: unknown, onFile: string[], child: string }} s
   * @returns {Promise<'kept'|'on-file'|'none'|'dupe'|'full'|'limit'|'error'>}
   */
  async note(s) {
    try {
      const email = normalizeEmail(s.typed);
      if (!email) return 'none';
      const onFile = [...new Set((s.onFile || []).map(normalizeEmail).filter(Boolean))].sort();
      if (!onFile.length) return 'none';
      if (onFile.includes(email)) return 'on-file';
      const child = String(s.child || '').trim().replace(/\s+/g, ' ').slice(0, 90);
      const hh = await this.tag(`hh|${onFile.join(',')}`);
      const em = await this.tag(`em|${email}`);
      const signup = String(s.signup || '').slice(0, 64);
      await this.purge();
      const d = await this.load();
      // One synchronous check-and-set.
      if (d.items.some((i) => i.hh === hh && i.em === em)) return 'dupe';
      if (d.items.filter((i) => i.signup === signup).length >= GP_EMAILS_PER_SIGNUP) return 'limit';
      if (d.items.length >= GP_EMAILS_MAX) { this.log('[gpemails] the list is full: a new email was not kept'); return 'full'; }
      const id = toBase64Url(randomBytes(12));
      // `typedBy: 'signup'`: the address was typed by the person signing up; the family on file
      // never confirmed it (IP-20261216-02). The leaders' card says so.
      d.items.push({ id, at: this.now(), signup, hh, em, state: 'pending', tries: 0, typedBy: 'signup' });
      const words = child.split(' ');
      const gpKey = await this.grandPrix().key();
      const fam = gpKey ? await sealSibling(gpKey.pub, { first: words[0] || '', last: words.slice(1).join(' '), age: null }) : null;
      // The Worker's box holds no name (IP-20261216-17): an HMAC to find the household, and a mask.
      const kid = await this.tag(`kid|${normalizeName(child)}`);
      const mask = `${maskFirst(words[0] || '')} ${words.length > 1 ? maskFirst(words.slice(1).join(' ')) : ''}`.trim();
      await this.storage.put(`gpemails:item:${id}`, { box: await this.sealBox(id, { email, onFile, kid, mask }), fam });
      await this.save();
      return 'kept';
    } catch (err) {
      console.error('[gpemails] could not keep a new email', err instanceof Error ? err.name : 'error');
      return 'error';
    }
  }

  /**
   * The export's Active Clubbers names (normalized) whose HMAC is the item's `kid`: the child,
   * found without the Worker keeping the name. In memory for this tap only.
   * @param {string} text @param {string} kid
   */
  async kidNames(text, kid) {
    /** @type {Set<string>} */
    const hit = new Set();
    if (!kid) return hit;
    const rows = String(text || '') && !/^\s*</.test(text) ? parseCsvRows(text) : [];
    const head = (rows[0] || []).map((h) => String(h || '').trim().toLowerCase().replace(/\s+/g, ' '));
    const col = head.indexOf('active clubbers');
    if (col < 0) return hit;
    const names = new Set(rows.slice(1).flatMap((r) => String(r[col] || '').split(',').map(normalizeName)).filter(Boolean));
    for (const n of names) if ((await this.tag(`kid|${n}`)) === kid) hit.add(n);
    return hit;
  }

  /** The TwoTimTwo origin for links (the configured host, else the church's). */
  origin() {
    const c = this.client();
    return `https://${(c && c.host) || DEFAULT_HOST}`;
  }

  /** GET: the leaders' list, each email opened for this signed-in leader. */
  async list() {
    await this.purge();
    const d = await this.load();
    const items = [];
    for (const i of [...d.items].sort((a, b) => a.at - b.at)) {
      const stored = await this.storage.get(`gpemails:item:${i.id}`);
      const box = stored ? await this.openBox(i.id, stored.box) : null;
      if (!box) continue;
      items.push({
        id: i.id, at: new Date(i.at).toISOString(), signup: i.signup, state: i.state, ...(i.err ? { error: i.err } : {}),
        // Every item so far came from a sign-up's typing (an item from before the flag too).
        typedBy: i.typedBy || 'signup',
        email: box.email, onFile: (box.onFile || []).map(maskEmail),
        family: stored.fam || null, familyMask: maskOfBox(box),
      });
    }
    return { writes: writesMode(this.env()), max: GP_EMAILS_MAX, items, households: `${this.origin()}${HOUSEHOLD_LIST_PATH}` };
  }

  /** One item and its opened box, or a refusal. @param {string} id */
  async item(id) {
    if (!ID_RE.test(String(id))) return { refusal: fail('No such email.', 404, { reason: 'not-found' }) };
    const d = await this.load();
    const it = d.items.find((i) => i.id === id);
    const stored = it ? await this.storage.get(`gpemails:item:${id}`) : null;
    const box = stored ? await this.openBox(id, stored.box) : null;
    if (!it || !box) return { refusal: fail('No such email.', 404, { reason: 'not-found' }) };
    return { it, box };
  }

  /**
   * The family's page on TwoTimTwo, found from the household export (one read on the clock).
   * Not during the club-night window (its reads are the check-in's), and not when the export
   * is unreadable: then null, and the leader is sent to the households list.
   * @param {{ onFile: string[], kid?: string, child?: string }} box
   */
  async householdId(box) {
    if (watchWindow(this.now()).open) return { id: null, why: 'club-night' };
    const c = this.client();
    if (!c) return { id: null, why: 'not-configured' };
    const page = await c.page('/household/csv', { waitMs: INTERACTIVE_WAIT_MS, kind: 'households' });
    if (!page.ok) return { id: null, why: page.error || 'unreadable' };
    const id = findHousehold(page.html, box.onFile || [], box.child ? box.child : await this.kidNames(page.html, box.kid || ''));
    return id ? { id, why: '' } : { id: null, why: 'not-found' };
  }

  /** The manual way's answer: the email and where to add it. @param {any} it @param {any} box @param {string} why @param {{ id: string|null, why: string }|null} [known] */
  async manual(it, box, why, known = null) {
    // `known`: the export was already read for this tap (never read twice).
    const found = known || await this.householdId(box);
    if (it.state === 'pending') { it.state = 'manual'; await this.save(); }
    const list = `${this.origin()}${HOUSEHOLD_LIST_PATH}`;
    return json({
      mode: 'manual', why: why || found.why || '', email: box.email,
      link: found.id ? `${this.origin()}${householdPath(found.id)}` : list, exact: Boolean(found.id), households: list,
    });
  }

  /**
   * POST /add: the leader's "Add to TwoTimTwo". Off: the manual way. Look: the form's shape.
   * On: the write, confirmed by a read-back. @param {string} id @param {Request} request
   */
  async add(id, request) {
    const got = await this.item(id);
    if (got.refusal) return got.refusal;
    const { it, box } = got;
    // One tap at a time per item: claimed in one synchronous step, before any read.
    if (it.state === 'writing' || this.inFlight.has(id)) return fail('It is being added now.', 409, { reason: 'busy' });
    this.inFlight.add(id);
    try {
      return await this.addClaimed(id, it, box, request);
    } finally {
      this.inFlight.delete(id);
    }
  }

  /** @param {string} id @param {any} it @param {any} box @param {Request} request */
  async addClaimed(id, it, box, request) {
    const mode = writesMode(this.env());
    if (mode === 'off') return this.manual(it, box, 'off');
    // Never posted twice by itself: an unsure one is checked by hand.
    if (it.state === 'unsure') return this.manual(it, box, 'unsure');
    if (watchWindow(this.now()).open) return this.manual(it, box, 'club-night');
    const found = await this.householdId(box);
    if (!found.id) return this.manual(it, box, found.why, found);
    const c = this.client();
    if (mode === 'look') {
      const page = await c.page(householdPath(found.id), { waitMs: INTERACTIVE_WAIT_MS, kind: 'household-form' });
      await this.logChange({ what: 'family-email', target: id, keys: ['looked'], undoable: false }, request);
      return json({ mode: 'look', read: page.ok ? 'ok' : page.error, shape: page.ok ? formShape(householdForm(page.html)) : null });
    }
    // Marked before the post, written through: a restart mid-post leaves it `writing` -> unsure.
    it.state = 'writing';
    it.tries = (it.tries || 0) + 1;
    await this.save();
    let r;
    try {
      r = await addHouseholdEmail(c, { householdId: found.id, email: box.email, onFile: box.onFile || [] });
    } catch {
      r = { outcome: /** @type {const} */ ('unknown'), error: 'crashed' };
    }
    if (r.outcome === 'added' || r.outcome === 'already') {
      await this.remove(id);
      await this.logChange({ what: 'family-email', target: id, keys: [r.outcome], undoable: false }, request);
      return json({ mode: 'on', outcome: r.outcome, ...(r.error ? { warn: r.error } : {}), link: `${this.origin()}${householdPath(found.id)}` });
    }
    it.state = r.outcome === 'unknown' ? 'unsure' : 'pending';
    it.err = r.error || r.outcome;
    await this.save();
    await this.logChange({ what: 'family-email', target: id, keys: [r.outcome === 'unknown' ? 'unsure' : 'refused'], undoable: false }, request);
    return json({ mode: 'on', outcome: r.outcome, error: it.err, email: box.email, link: `${this.origin()}${householdPath(found.id)}`, households: `${this.origin()}${HOUSEHOLD_LIST_PATH}` });
  }

  /** POST /done: the leader added it by hand (or checked an unsure one). @param {string} id @param {Request} request */
  async done(id, request) {
    const got = await this.item(id);
    if (got.refusal) return got.refusal;
    if (got.it.state === 'writing' || this.inFlight.has(id)) return fail('It is being added now.', 409, { reason: 'busy' });
    await this.remove(id);
    await this.logChange({ what: 'family-email', target: id, keys: ['done'], undoable: false }, request);
    return json({ ok: true });
  }

  /** POST /dismiss: not added. @param {string} id @param {Request} request */
  async dismiss(id, request) {
    const got = await this.item(id);
    if (got.refusal) return got.refusal;
    if (got.it.state === 'writing' || this.inFlight.has(id)) return fail('It is being added now.', 409, { reason: 'busy' });
    await this.remove(id);
    await this.logChange({ what: 'family-email', target: id, keys: ['dismissed'], undoable: false }, request);
    return json({ ok: true });
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountGpEmails(registry, core) {
  const g = () => core.gpEmails;
  registry.add('GET', '/v1/grandprix/new-emails', 'session', async () => json(await g().list()));
  registry.add('POST', '/v1/grandprix/new-emails/:id/add', 'session', async ({ params, request }) => g().add(params.id, request));
  registry.add('POST', '/v1/grandprix/new-emails/:id/done', 'session', async ({ params, request }) => g().done(params.id, request));
  registry.add('POST', '/v1/grandprix/new-emails/:id/dismiss', 'session', async ({ params, request }) => g().dismiss(params.id, request));
}
