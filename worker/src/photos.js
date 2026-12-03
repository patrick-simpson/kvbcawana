// @ts-check
// The no-photo list (owner 2026-12-02: "What kids in trek can't have their
// photo taken?", then "Yes please, build that"; picked: any leader with the
// church passphrase, everyone enrolled by club with an "Only here tonight"
// switch). Rules: shared/photoRelease.js, the name tags' own (the crossed-out
// camera). Page: awana.kvbchurch.org/tools/photos/. routes.md 10.27.
//
// No extra TwoTimTwo read: every roster read the print stations already get
// (stationfeeds.js readRoster) hands its parsed rows here first, and this keeps
// ONLY the no-photo children's id, first and last name and club, SEALED under
// the state key (watcher.js sealState, the key of the TwoTimTwo password, as
// the store-night balances and the desk's held page), storage `photos:none`.
// No medical note, no other column ever rests here. "Only here tonight" is the
// page's own: it reads the desk roster the check-in page already reads.

import { json } from './http.js';
import { openState, sealState } from './watcher.js';
import { noPhotoKids } from '../../shared/photoRelease.js';

export const PHOTOS_KEY = 'photos:none';

export class Photos {
  /** @param {{ storage: any, now: () => number, secret: () => (string|undefined|null) }} deps */
  constructor({ storage, now, secret }) {
    this.storage = storage;
    this.now = now;
    this.secret = secret;
    /** @type {{ at: number, total: number, columns: boolean, kids: import('../../shared/photoRelease.js').NoPhotoKid[] }|null} */
    this.list = null;
  }

  /**
   * A fresh roster read (stationfeeds.js): keep its no-photo children.
   * @param {{ header: string[], rows: string[][] }} roster @param {number} now
   */
  async takeRoster(roster, now) {
    const { kids, total, columns } = noPhotoKids(roster);
    this.list = { at: now, total, columns, kids };
    const secret = this.secret();
    if (!secret) return;
    try { await this.storage.put(PHOTOS_KEY, await sealState(secret, this.list)); } catch (err) { console.error('[photos] could not keep the list', err); }
  }

  /** The list, from memory or opened from storage; null before any roster read. */
  async read() {
    if (this.list) return this.list;
    const secret = this.secret();
    if (!secret) return null;
    const sealed = await this.storage.get(PHOTOS_KEY).catch(() => null);
    const open = sealed ? await openState(secret, sealed) : null;
    if (open && Array.isArray(open.kids)) this.list = open;
    return this.list;
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountPhotos(registry, core) {
  registry.add('GET', '/v1/photos/no-photo', 'session', async () => {
    const list = await core.photos.read();
    if (!list) {
      // Nothing read yet (a new Worker, or the roster never read): ask the feeds for one.
      try { await core.feeds?.want?.('roster'); } catch { /* the next read brings it */ }
      return json({ readAt: null, total: 0, columns: true, kids: [], waiting: true });
    }
    return json({ readAt: new Date(list.at).toISOString(), total: list.total, columns: list.columns, kids: list.kids });
  });
}
