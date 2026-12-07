// @ts-check
// Backwards Night (owner 2026-11-23; rules shared/backwards.js): is tonight a
// backwards night? Mode `auto` (the church calendar's event says "backwards")
// / `on` / `off`, storage `theme:backwards`, /settings → Tonight →
// "Backwards Night". GET /v1/theme answers every screen; PUT changes the mode
// and rings `changed {what: 'theme', backwards}` so screens switch at once.
// The desk's roster and the TwoTimTwo-page jobs carry it to the name tags
// (`awanaBackwards` on the /print body). routes.md 10.22.
//
// Christmas tags (owner 2026-12-05: Krita ink doodles on the name tags, "Both.
// Make sure it's high quality"): the tags follow the lobby's Christmas look
// (churchevents.js `look`, shared christmasLookOn: Automatic = every day of
// December, Christmas = on, Plain = off), so ONE switch dresses the screens
// and the tags. The roster answers `season: 'christmas'` and the jobs carry
// `awanaSeason: 'christmas'`; Backwards Night wins on a night that is both
// (its own doodles). routes.md 10.22.

import { Doc } from './doc.js';
import { deviceName } from './device.js';
import { fail, json } from './http.js';
import { DOORBELL_EVENT, frameText } from './live.js';
import { localTime } from './watcher.js';
import { BACKWARDS_MODES, calendarSaysBackwards } from '../../shared/backwards.js';
import { christmasLookOn } from '../../shared/churchEvents.js';

export class Theme {
  /** @param {{ storage: any, now: () => number, churchEvents?: { view: () => Promise<{ look: string }> } }} deps */
  constructor({ storage, now, churchEvents }) {
    this.storage = storage;
    this.now = now;
    this.churchEvents = churchEvents || null;
    this.doc = new Doc(storage, 'theme:backwards', () => ({ mode: 'auto', at: null, by: null, date: null }));
    /** @type {{ date: string, says: boolean, at: number }|null} */
    this.cal = null;
    /** The Christmas look as last read (prepare()); null = not known, no Christmas tags. @type {string|null} */
    this.look = null;
  }

  get mode() {
    const d = this.doc.data;
    const m = d && d.mode;
    if (!BACKWARDS_MODES.includes(m)) return 'auto';
    // On lasts for the Eastern day it was set (IP-20261125-05); an On with no date, or from an earlier day, is Automatic.
    // Off is tonight only too (owner 2026-11-29): an Off left on silently overrode every later night's calendar.
    if (m !== 'auto' && !(d.date && d.date === localTime(this.now()).date)) return 'auto';
    return m;
  }

  async prepare() {
    await this.doc.load();
    const today = localTime(this.now()).date;
    if (!this.cal || this.cal.date !== today || this.now() - this.cal.at > 10 * 60 * 1000) {
      let feed;
      try { feed = await this.storage.get('calendar'); } catch { feed = null; }
      this.cal = { date: today, says: calendarSaysBackwards(feed, today), at: this.now() };
    }
    if (this.churchEvents) {
      // A failed read means no Christmas tags tonight, never a failed roster or job.
      try { this.look = (await this.churchEvents.view()).look; } catch (err) { this.look = null; console.error('[theme] the Christmas look could not be read', err); }
    }
  }

  /** Is it Backwards Night (sync; after prepare())? */
  backwards() {
    const m = this.mode;
    if (m === 'on') return true;
    if (m === 'off') return false;
    return !!this.cal && this.cal.date === localTime(this.now()).date && this.cal.says;
  }

  /** Do tonight's name tags wear the Christmas doodles (sync; after prepare())? Backwards Night wins. */
  christmasTags() {
    if (this.look === null || this.backwards()) return false;
    return christmasLookOn(this.look, localTime(this.now()).date);
  }

  view() {
    return {
      backwards: this.backwards(),
      mode: this.mode,
      calendarSaysBackwards: !!this.cal && this.cal.says,
      changedAt: this.doc.data ? this.doc.data.at : null,
      changedBy: this.doc.data ? this.doc.data.by : null,
    };
  }

  /** @param {unknown} mode @param {any} by */
  async setMode(mode, by) {
    await this.doc.load();
    if (typeof mode !== 'string' || !BACKWARDS_MODES.includes(mode)) return null;
    const d = this.doc.data;
    d.mode = mode;
    d.date = mode === 'auto' ? null : localTime(this.now()).date;
    d.at = new Date(this.now()).toISOString();
    d.by = by && typeof by.name === 'string' ? { name: by.name.slice(0, 60) } : null;
    await this.doc.save();
    return this.view();
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountTheme(registry, core) {
  registry.add('GET', '/v1/theme', 'session', async () => {
    await core.theme.prepare();
    return json(core.theme.view());
  });
  registry.add('PUT', '/v1/theme', 'session', async ({ body, request }) => {
    const b = await body();
    await core.theme.prepare();
    const name = deviceName(request.headers.get('X-Device-Name'));
    const v = await core.theme.setMode(b && b.mode, { name: name ? String(name) : null });
    if (!v) return fail('Mode must be auto, on or off.', 400, { reason: 'bad-mode' });
    core.broadcast(frameText(DOORBELL_EVENT, { what: 'theme', backwards: v.backwards }));
    return json(v);
  });
}
