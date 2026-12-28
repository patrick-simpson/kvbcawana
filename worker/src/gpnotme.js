// @ts-check
// "This wasn't me" (owner 2026-12-12: "In the confirmation email that parents get, there should be
// a button they can hit if they didn't actually register their child when the information is
// autofilled"; picked: the email's button opens a page with ONE Cancel button (an email scanner
// that opens links must never cancel), the WHOLE sign-up is cancelled, the alert goes to the Awana
// mailbox AND the owner's own address, the family is blocked from the fill-in until a leader
// unblocks it, a family that already signed up with the fill-in is not filled in again, and a
// one-page "CANCEL CAR" sheet prints downstairs with car numbers only). routes.md 10.35.
//
// THE LINK. When /lookup/confirm mails a confirmation to the family's on-file address(es)
// (gplookup.js), this module makes a not-me link `/grandprix/not-me/#<id>.<token>.<key>`: the
// Worker keeps SHA-256(token) and a box sealed with `key` (AES-256-GCM, AAD `gpnotme|<id>`) holding
// the on-file addresses, the names that confirmation listed, the family's picks and a masked label.
// The key lives only in the email, so at rest nothing here is readable: the addresses are opened
// for the one request that cancels, used for the two emails, and forgotten. The box is deleted on
// use, when the sign-up is cancelled another way, at the start of race day, and with the season.
//
// THE FAMILY MARKS (gpnotme:state), picks only (gplookup.js pickOf: an HMAC of season and clubber
// id, never a name):
//   signed   the family signed up with the fill-in (confirm): a lookup that finds any of them
//            answers empty with `signedUp: true` ("already signed up, use your link"). Taken off
//            when that sign-up is cancelled (by the family's link or a not-me).
//   blocked  a not-me: a lookup that finds any of them answers empty, nothing said. A leader's
//            Unblock (the Grand Prix card) takes it off. Each block keeps a masked label
//            ("S···n family") and the car numbers it cancelled, for the card.
// Everything here goes with the season ("Clear this season", the purge after race day).
//
// STORAGE
//   gpnotme:<id>    {h, signup, x, box?, done?}   one link; `box` deleted once used
//   gpnotme:state   {season, marks: {pick: {s, id?, b?}}, blocks: {bid: {label, cars, at}}, links: {signup: [id]}}

import { Doc } from './doc.js';
import { withBcc } from './gpbcc.js';
import { fail, json } from './http.js';
import { netOf } from './netof.js';
import { randomBytes, safeEqual, toBase64Url } from './crypto.js';
import { base64ToBytes, bytesToBase64, pad, unpad } from '../../shared/cloud-crypto.js';
import { GP_PAGE, cleanEmail, closesAt, dayWords, isSecret, raceAt } from '../../shared/grandPrix.js';
import { maskEmail, maskFirst, maskLast } from '../../shared/gpHousehold.js';

/** The page the email's button opens. */
export const GP_NOT_ME_PAGE = `${GP_PAGE}not-me/`;
/** The body the not-me route takes at the edge. */
export const GP_NOT_ME_BODY_MAX = 1024;
/** A box's plain size step (a family of 8 with their addresses fits with room). */
const BOX_PAD = 2048;
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const enc = new TextEncoder();

/** @param {string} s */
async function sha256Hex(s) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 32 bytes from 43 base64url characters, else null. @param {unknown} v */
function fromB64Url(v) {
  if (!isSecret(v)) return null;
  return base64ToBytes(`${String(v).replace(/-/g, '+').replace(/_/g, '/')}=`);
}

/** @param {Uint8Array} raw @param {KeyUsage} use */
function aesKey(raw, use) {
  return crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (raw), 'AES-GCM', false, [use]);
}

/** @param {Uint8Array} raw @param {string} aad @param {any} value */
async function sealBox(raw, aad, value) {
  const body = enc.encode(JSON.stringify(value));
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) },
    await aesKey(raw, 'encrypt'), pad(body, Math.ceil((body.length + 4) / BOX_PAD) * BOX_PAD)));
  return `${bytesToBase64(iv)}.${bytesToBase64(ct)}`;
}

/** @param {Uint8Array} raw @param {string} aad @param {unknown} box */
async function openBox(raw, aad, box) {
  try {
    const [ivB, ctB] = String(box).split('.');
    const iv = base64ToBytes(ivB); const ct = base64ToBytes(ctB);
    if (!iv || !ct) return null;
    const body = unpad(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: /** @type {Uint8Array<ArrayBuffer>} */ (iv), additionalData: enc.encode(aad) },
      await aesKey(raw, 'decrypt'), /** @type {Uint8Array<ArrayBuffer>} */ (ct))));
    return body ? JSON.parse(new TextDecoder().decode(body)) : null;
  } catch {
    return null;
  }
}

/** "S···n family" from "Sam Stone": the masked last name, else the masked first. @param {string} name */
export function familyLabel(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const last = parts.length > 1 ? parts[parts.length - 1] : '';
  return last ? `${maskLast(last, '')} family` : parts[0] ? `${maskFirst(parts[0])}'s family` : 'A family';
}

/** "Car #12", "Car number given at check-in". @param {{ n: number|null }} c */
const carWords = (c) => (typeof c.n === 'number' ? `Car #${c.n}` : 'a car (number not given yet)');

const esc = (/** @type {unknown} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A small email in the confirmation's look. @param {{ title: string, lines: string[] }} o */
export function plainMail({ title, lines }) {
  const INK = '#1E1E22'; const RED = '#EF494A';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4"><tr><td align="center" style="padding:16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:${INK}">
<tr><td style="background:${INK};color:#fff;padding:14px 20px;font-weight:bold;font-style:italic;letter-spacing:2px;font-size:14px">AWANA GRAND PRIX</td></tr>
<tr><td style="background:${RED};color:#fff;padding:22px 20px;font-size:26px;font-weight:bold;line-height:1.15">${esc(title)}</td></tr>
<tr><td style="padding:16px 20px 20px;font-size:15px;line-height:1.5">${lines.map((l) => (l ? `<p style="margin:0 0 10px">${esc(l)}</p>` : '')).join('')}</td></tr>
</table></td></tr></table></body></html>`;
  return { html, text: lines.join('\n') };
}

export class GpNotMe {
  /**
   * @param {{ storage: any, now: () => number, mail: () => any, grandPrix: () => any, env?: () => any, log?: (line: string) => void }} deps
   *   grandPrix: the sign-up (grandprix.js): season(), list(), locked(), wrongToken(), cancelEntry()
   */
  constructor({ storage, now, mail, grandPrix, env, log }) {
    this.storage = storage;
    this.now = now;
    this.mail = mail;
    this.grandPrix = grandPrix;
    this.env = env || (() => ({}));
    this.log = log || (() => {});
    this.doc = new Doc(storage, 'gpnotme:state', () => ({ season: '', marks: {}, blocks: {}, links: {} }));
    /** @type {Set<string>} not-me links being cancelled right now (memory) */
    this.cancelling = new Set();
  }

  /** The marks of this season (another season's are dropped first). */
  async state() {
    await this.doc.load();
    const { season } = await this.grandPrix().season();
    if (this.doc.data.season !== season.season) this.doc.data = { season: season.season, marks: {}, blocks: {}, links: {} };
    return this.doc.data;
  }

  // ── gplookup.js asks ──────────────────────────────────────────────────────

  /**
   * What a lookup may say about the family these picks belong to: 'blocked' (answer empty, say
   * nothing), 'signed' (answer empty with `signedUp: true`) or '' (answer as usual). `parents`: a child's
   * parents on file, who may have signed up only themselves to race: that does not sign up the children.
   * @param {string[]} picks @param {string[]} [parents]
   */
  async familyState(picks, parents = []) {
    const st = await this.state();
    let signed = false;
    for (const p of [...picks, ...parents]) {
      const m = st.marks[p];
      if (m?.s === 'blocked') return 'blocked';
      if (m?.s === 'signed' && picks.includes(p)) signed = true;
    }
    return signed ? 'signed' : '';
  }

  /**
   * /lookup/confirm (gplookup.js), whether or not it mails: the family is marked signed up (a
   * blocked pick stays blocked). @param {string} signup @param {{ k: { p: string }[] }} hh
   */
  async markSigned(signup, hh) {
    const st = await this.state();
    const picks = [...new Set(hh.k.map((k) => k.p).filter((p) => typeof p === 'string' && p))];
    for (const p of picks) if (st.marks[p]?.s !== 'blocked') st.marks[p] = { s: 'signed', id: signup };
    await this.doc.save();
    return picks;
  }

  /**
   * /lookup/confirm (gplookup.js) when it mails the family's address: the not-me link made.
   * Marked synchronously after one load; a blocked pick stays blocked.
   * @param {{ signup: string, hh: { e: string[], k: { p: string, n: string, e?: string }[] }, names: string[] }} o
   * @returns {Promise<string>} the link for the email
   */
  async issue({ signup, hh, names }) {
    const st = await this.state();
    const picks = await this.markSigned(signup, hh);
    const id = toBase64Url(randomBytes(16));
    const token = toBase64Url(randomBytes(32));
    const raw = randomBytes(32);
    const to = [...new Set([...hh.e, ...hh.k.map((k) => k.e || '')].map((e) => cleanEmail(e)).filter(Boolean))];
    const { season } = await this.grandPrix().season();
    const box = await sealBox(raw, `gpnotme|${id}`, { to, names, picks, label: familyLabel(String(hh.k[0]?.n || '')) });
    st.links[signup] = [...(st.links[signup] || []), id];
    await this.storage.put(`gpnotme:${id}`, { h: await sha256Hex(token), signup, x: raceAt(season), box });
    await this.doc.save();
    return `${GP_NOT_ME_PAGE}#${id}.${token}.${toBase64Url(raw)}`;
  }

  /**
   * A sign-up cancelled (the family's own link, or a not-me): its "signed up" marks come off and
   * its not-me links stop working. Blocks stay. @param {string} signup
   */
  async forget(signup) {
    const st = await this.state();
    for (const [p, m] of Object.entries(st.marks)) if (m.s === 'signed' && m.id === signup) delete st.marks[p];
    const ids = st.links[signup] || [];
    delete st.links[signup];
    await this.doc.save();
    for (const id of ids) {
      const rec = await this.storage.get(`gpnotme:${id}`);
      if (rec && !rec.done) await this.storage.put(`gpnotme:${id}`, { h: rec.h, signup: rec.signup, x: rec.x, done: { at: this.now(), how: 'cancelled' } });
    }
  }

  // ── the page ──────────────────────────────────────────────────────────────

  /**
   * POST /v1/grandprix/not-me {id, token, key, cancel?}: without `cancel`, what the link would
   * cancel (car numbers and leagues only); with `cancel: true`, the cancel. Wrong links count
   * against the network like the sign-up's own (grandprix.js byToken).
   * @param {any} b @param {string} ip
   */
  async handle(b, ip) {
    // Two cancel taps at once (IP-20261216-14): the link id is claimed in memory before the first
    // await, so the second answers "done" and the emails and the alert go once.
    const claim = b?.cancel === true ? String(b?.id || '') : '';
    if (claim && ID_RE.test(claim)) {
      if (this.cancelling.has(claim)) return json({ state: 'done' });
      this.cancelling.add(claim);
      try {
        return await this.handleOne(b, ip);
      } finally {
        this.cancelling.delete(claim);
      }
    }
    return this.handleOne(b, ip);
  }

  /** handle(), once a cancel's link id is claimed. @param {any} b @param {string} ip */
  async handleOne(b, ip) {
    const gp = this.grandPrix();
    const net = netOf(ip);
    if (gp.locked(net)) return fail('Too many tries. Wait ten minutes, then open the link again.', 429, { reason: 'locked' });
    const id = String(b?.id || '');
    const raw = fromB64Url(b?.key);
    const rec = ID_RE.test(id) && isSecret(b?.token) && raw?.length === 32 ? await this.storage.get(`gpnotme:${id}`) : null;
    if (!rec || !safeEqual(await sha256Hex(String(b.token)), rec.h)) {
      gp.wrongToken(net);
      return fail('This link does not open a sign-up.', 404, { reason: 'not-found' });
    }
    if (rec.done) return json({ state: rec.done.how === 'not-me' ? 'done' : 'gone' });
    if (!(this.now() < rec.x)) return json({ state: 'over' });
    const { season } = await gp.season();
    const doc = await gp.list(season.season);
    const entry = doc.data.list.find((/** @type {any} */ e) => e.id === rec.signup && !e.cancelled);
    if (!entry) return json({ state: 'gone' });
    const cars = entry.cars.map((/** @type {any} */ c) => ({ n: c.n, league: c.league }));
    if (b.cancel !== true) return json({ state: 'open', cars });
    const box = await openBox(/** @type {Uint8Array} */ (raw), `gpnotme|${id}`, rec.box);
    if (!box) { gp.wrongToken(net); return fail('This link does not open a sign-up.', 404, { reason: 'not-found' }); }

    // Once only: the link marked used BEFORE anything else (a second tap says it is done).
    await this.storage.put(`gpnotme:${id}`, { h: rec.h, signup: rec.signup, x: rec.x, done: { at: this.now(), how: 'not-me' } });
    // The family blocked (their picks), then the sign-up cancelled like the family's own Cancel.
    const st = await this.state();
    const bid = toBase64Url(randomBytes(9));
    for (const p of box.picks || []) st.marks[p] = { s: 'blocked', b: bid };
    st.blocks[bid] = { label: String(box.label || 'A family'), cars: cars.map((/** @type {any} */ c) => c.n), at: new Date(this.now()).toISOString() };
    st.links[rec.signup] = (st.links[rec.signup] || []).filter((/** @type {string} */ x) => x !== id);
    await this.doc.save();
    await gp.cancelEntry(entry, doc, { notMe: true });
    const mailed = await this.sendMails(season, cars, box);
    this.log(`[gpnotme] a sign-up was cancelled as not made by the family (${cars.length} car${cars.length === 1 ? '' : 's'})`);
    return json({ state: 'cancelled', cars, mailed: mailed.family, to: (box.to || []).map(maskEmail) });
  }

  /**
   * The family's cancellation (every on-file address) and the owner's alert (the Awana mailbox
   * and GP_ALERT_TO). Best effort: the cancel stands whatever Microsoft says.
   * @param {any} season @param {{ n: number|null, league: string }[]} cars @param {any} box
   */
  async sendMails(season, cars, box) {
    const cm = this.mail();
    const out = { family: 'off', alert: 'off' };
    if (!cm || !cm.configured()) return out;
    const league = (/** @type {string} */ l) => season.leagues.find((/** @type {any} */ x) => x.id === l)?.name || l;
    const names = Array.isArray(box.names) ? box.names.map(String) : [];
    const carList = cars.map((c) => `${carWords(c)} (${league(c.league)} league)`);
    const send = async (/** @type {string[]} */ to, /** @type {string} */ subject, /** @type {{ html: string }} */ m) => {
      if (!to.length) return 'none';
      try {
        const res = await cm.graph('POST', `/users/${encodeURIComponent(cm.from())}/sendMail`, {
          saveToSentItems: false,
          message: withBcc({ subject, body: { contentType: 'html', content: m.html }, toRecipients: to.map((address) => ({ emailAddress: { address } })) }),
        });
        return res.ok ? 'sent' : 'failed';
      } catch {
        return 'failed';
      }
    };
    const family = plainMail({
      title: 'Grand Prix sign-up cancelled',
      lines: [
        `You told us you did not make the Awana Grand Prix ${season.season} sign-up${names.length ? ` for ${names.join(', ')}` : ''}, so we cancelled it.`,
        `Cancelled: ${carList.join(', ')}.`,
        'Thanks for letting us know. A leader has been told.',
        ...(this.now() < closesAt(season) ? [`If your family would like to race, you can sign up at ${GP_PAGE}. Family race day is ${dayWords(season.race.date)}.`] : []),
        'Questions? Ask Brian Swift or Patrick Simpson.',
        '',
        'Kennebec Valley Baptist Church Awana',
      ],
    });
    out.family = await send((box.to || []).filter(Boolean), 'Your Grand Prix sign-up was cancelled', family);
    const alertTo = [...new Set([cm.from(), cleanEmail(this.env()?.GP_ALERT_TO)].filter(Boolean))];
    const alert = plainMail({
      title: 'A family said "This wasn\'t me"',
      lines: [
        `A Grand Prix sign-up was cancelled from the "This wasn't me" button in the confirmation email the family got at the address${(box.to || []).length === 1 ? '' : 'es'} on file.`,
        `Racers: ${names.length ? names.join(', ') : '(names not known)'}.`,
        `Cars: ${carList.join(', ')}.`,
        `The family was emailed that it was cancelled (${(box.to || []).length} address${(box.to || []).length === 1 ? '' : 'es'}).`,
        'A "CANCEL CAR" sheet was sent to the downstairs printer: pull those race sheets from the stack.',
        `The ${String(box.label || 'family')} can no longer be filled in on the sign-up form. To undo that, open awana.kvbchurch.org/settings, History, Grand Prix, and tap Unblock.`,
      ],
    });
    out.alert = await send(alertTo, 'Grand Prix: a sign-up was cancelled ("This wasn\'t me")', alert);
    if (out.family !== 'sent' || out.alert !== 'sent') this.log(`[gpnotme] mails: family ${out.family}, alert ${out.alert}`);
    return out;
  }

  // ── the leaders' card ─────────────────────────────────────────────────────

  /** GET /v1/grandprix/blocked: the blocked families, masked. */
  async list() {
    const st = await this.state();
    return Object.entries(st.blocks).map(([id, b]) => ({ id, label: b.label, cars: b.cars, at: b.at }))
      .sort((a, b) => (a.at < b.at ? 1 : -1));
  }

  /** POST /v1/grandprix/blocked/:id/unblock. @param {string} bid */
  async unblock(bid) {
    const st = await this.state();
    if (!st.blocks[bid]) return fail('That family is not blocked.', 404, { reason: 'not-found' });
    delete st.blocks[bid];
    for (const [p, m] of Object.entries(st.marks)) if (m.s === 'blocked' && m.b === bid) delete st.marks[p];
    await this.doc.save();
    return json({ ok: true });
  }

  // ── the season ────────────────────────────────────────────────────────────

  /** "Clear this season" and the purge: every link and mark goes. */
  async clear() {
    for (const k of (await this.storage.list({ prefix: 'gpnotme:' })).keys()) await this.storage.delete(k);
    this.doc.data = null; this.doc.loading = null;
  }

  /** The cron: links past race day's start deleted. */
  async purge() {
    const t = this.now();
    for (const [k, v] of await this.storage.list({ prefix: 'gpnotme:' })) {
      if (k !== 'gpnotme:state' && v && !(t < v.x)) await this.storage.delete(k);
    }
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountGpNotMe(registry, core) {
  const n = () => core.gpNotMe;
  registry.add('POST', '/v1/grandprix/not-me', 'public', async ({ body, ip }) => n().handle(await body(GP_NOT_ME_BODY_MAX), ip));
  registry.add('GET', '/v1/grandprix/blocked', 'session', async () => json({ blocked: await n().list() }));
  registry.add('POST', '/v1/grandprix/blocked/:id/unblock', 'session', async ({ params }) => n().unblock(params.id));
}
