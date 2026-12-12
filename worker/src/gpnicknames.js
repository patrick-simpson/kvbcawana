// @ts-check
// A family's own nicknames for the Grand Prix sibling lookup (owner 2026-12-11: "go through the
// roster and find common nicknames for every single name and auto allow those as replacements";
// docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md section 9, routes.md 10.31). The dataset and the rules
// (shared/nicknames.js) cover common nicknames; this store holds the ones only a family uses
// ("Bubba" for Robert), typed in by a leader on the leaders' card.
//
// Each child is named only by its PICK, the HMAC of the season and clubber id the index already
// uses (gplookup.js pickOf): never a name. The whole store is ONE value sealed under a key
// derived from the lookup's own secret (AES-256-GCM), so nothing is plain at rest:
//   gplookup:nicknames    {v, box}  box = AES-GCM of {season, custom: {pick: [nickname]}}
//   gplookup:nickkids     {season, picks}  the children of the last index build (opaque picks),
//                         so a leader can only name a child who is on the roster
// The index applies the nicknames at its next build (gplookup.js takeRoster, rosterFirstForms);
// a save asks the stations' feed for a roster read so that comes soon. Another season's store
// reads as empty; the cron deletes both once sign-ups close (gplookup.js purge).

import { json, fail } from './http.js';
import { hmac, randomBytes } from './crypto.js';
import { base64ToBytes, bytesToBase64 } from '../../shared/cloud-crypto.js';
import { CUSTOM_NICKNAMES_MAX, NICKNAME_MAX, cleanNicknames } from '../../shared/nicknames.js';

export const GP_NICKNAMES_KEY = 'gplookup:nicknames';
export const GP_NICKKIDS_KEY = 'gplookup:nickkids';
/** The body a save takes. */
export const GP_NICKNAMES_BODY_MAX = 2 * 1024;
const AAD = new TextEncoder().encode('gpnick1');
const PICK_RE = /^[A-Za-z0-9_-]{22}$/;

export class GpNicknames {
  /**
   * @param {{ storage: any, secret: () => Promise<Uint8Array>, season: () => Promise<string>,
   *   sealOf: (pick: string) => Promise<any>, rebuild?: () => Promise<any> }} deps
   *   secret: 32 bytes the key is derived from (the lookup's own); season: this season's id;
   *   sealOf: a child's {first, last, age} sealed to the leaders' key (gplookup:seal:);
   *   rebuild: ask for a roster read so the index is built again soon
   */
  constructor({ storage, secret, season, sealOf, rebuild }) {
    this.storage = storage;
    this.secret = secret;
    this.season = season;
    this.sealOf = sealOf;
    this.rebuild = rebuild || (async () => {});
    /** @type {Promise<CryptoKey>|null} */
    this.keyP = null;
  }

  key() {
    if (!this.keyP) {
      this.keyP = (async () => crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (await hmac(await this.secret(), 'gp-nicknames')),
        'AES-GCM', false, ['encrypt', 'decrypt']))().catch((err) => { this.keyP = null; throw err; });
    }
    return this.keyP;
  }

  /** This season's nicknames, {pick: [nickname]} ({} for none, another season's or unreadable). */
  async custom() {
    const season = await this.season();
    const stored = await this.storage.get(GP_NICKNAMES_KEY);
    if (!stored || typeof stored.box !== 'string') return {};
    try {
      const raw = /** @type {Uint8Array} */ (base64ToBytes(stored.box));
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: AAD }, await this.key(), raw.slice(12));
      const doc = JSON.parse(new TextDecoder().decode(pt));
      return doc && doc.season === season && doc.custom && typeof doc.custom === 'object' ? doc.custom : {};
    } catch {
      return {};
    }
  }

  /** @param {Record<string, string[]>} custom */
  async write(custom) {
    const body = new TextEncoder().encode(JSON.stringify({ season: await this.season(), custom }));
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, await this.key(), body));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    await this.storage.put(GP_NICKNAMES_KEY, { v: 1, box: bytesToBase64(out) });
  }

  /** The index build's hook: who is on the roster now (opaque picks). @param {string[]} picks */
  async keepChildren(picks) {
    const season = await this.season();
    const before = await this.storage.get(GP_NICKKIDS_KEY);
    const list = [...picks].sort();
    if (before && before.season === season && JSON.stringify(before.picks) === JSON.stringify(list)) return;
    await this.storage.put(GP_NICKKIDS_KEY, { season, picks: list });
  }

  /** This season's rostered picks (from the last index build). */
  async children() {
    const season = await this.season();
    const kept = await this.storage.get(GP_NICKKIDS_KEY);
    return kept && kept.season === season && Array.isArray(kept.picks) ? kept.picks : [];
  }

  /** GET /v1/grandprix/nicknames: each rostered child's sealed name (only a leader's browser opens it) and their nicknames. */
  async list() {
    const custom = await this.custom();
    const children = [];
    for (const pick of await this.children()) {
      const sealed = await this.sealOf(pick);
      if (sealed) children.push({ pick, sealed, custom: custom[pick] || [] });
    }
    return { children, max: CUSTOM_NICKNAMES_MAX, longest: NICKNAME_MAX };
  }

  /** PUT /v1/grandprix/nicknames {pick, names}: replace one child's own nicknames ([] removes them). @param {any} b */
  async save(b) {
    const pick = typeof b?.pick === 'string' ? b.pick : '';
    if (!PICK_RE.test(pick) || !Array.isArray(b?.names)) return fail('Send it again.', 400, { reason: 'bad' });
    if (!(await this.children()).includes(pick)) return fail('That child is not on the roster now.', 404, { reason: 'not-found' });
    const names = cleanNicknames(b.names);
    const custom = await this.custom();
    if (names.length) custom[pick] = names; else delete custom[pick];
    await this.write(custom);
    await this.rebuild();
    return json({ pick, names });
  }

  /** Sign-ups closed: forget it all. */
  async drop() {
    await this.storage.delete(GP_NICKNAMES_KEY);
    await this.storage.delete(GP_NICKKIDS_KEY);
  }
}

/** @param {import('./registry.js').Registry} registry @param {() => GpNicknames} store */
export function mountGpNicknames(registry, store) {
  registry.add('GET', '/v1/grandprix/nicknames', 'session', async () => json(await store().list()));
  registry.add('PUT', '/v1/grandprix/nicknames', 'session', async ({ body }) => store().save(await body(GP_NICKNAMES_BODY_MAX)));
}
