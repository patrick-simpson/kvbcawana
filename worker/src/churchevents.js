// @ts-check
// Church events (owner 2026-12-02: the lobby TV's "Church events" screen and
// "an easy place for new events to be added"): the church's upcoming events,
// edited on awana.kvbchurch.org/settings (Slides & look → Church events),
// read by every lobby screen. Rules shared/churchEvents.js. Storage
// `church:events` {rev, events, at, by}; until the first save it answers the
// seed list (the December 2026 sign); `windowDays` (default 31) = how many
// days ahead the TV shows, later events queued. GET /v1/church-events answers every
// screen; PUT {events, baseRev} replaces the list and rings
// `changed {what: 'church-events'}` so screens read it at once. Not private:
// the events are public notices. routes.md 10.26.

import { Doc } from './doc.js';
import { deviceName } from './device.js';
import { fail, json } from './http.js';
import { DOORBELL_EVENT, frameText } from './live.js';
import { localTime } from './watcher.js';
import {
  CHURCH_EVENTS_LAYOUTS, CHURCH_EVENTS_LOOKS, CHURCH_EVENTS_SEED, churchEventsLayout, churchEventsLook, churchEventsWindowDays,
  isChurchEventsWindow, sanitizeChurchEvents,
} from '../../shared/churchEvents.js';

export class ChurchEvents {
  /** @param {{ storage: any, now: () => number }} deps */
  constructor({ storage, now }) {
    this.now = now;
    this.doc = new Doc(storage, 'church:events', () => ({ rev: 0, events: CHURCH_EVENTS_SEED.map((e) => ({ ...e })), at: null, by: null }));
  }

  async view() {
    await this.doc.load();
    const d = this.doc.data;
    return { rev: d.rev, events: sanitizeChurchEvents(d.events), layout: churchEventsLayout(d.layout), look: churchEventsLook(d.look), windowDays: churchEventsWindowDays(d.windowDays), changedAt: d.at, changedBy: d.by };
  }

  /**
   * Replace the list, the layout, the look and/or how many days ahead the TV
   * looks (one left out stays as it is). Null = a stale `baseRev`.
   * @param {unknown} events @param {unknown} baseRev @param {any} by @param {unknown} [layout] @param {unknown} [look] @param {unknown} [windowDays]
   */
  async save(events, baseRev, by, layout, look, windowDays) {
    await this.doc.load();
    const d = this.doc.data;
    if (typeof baseRev === 'number' && baseRev !== d.rev) return null;
    if (Array.isArray(events)) d.events = sanitizeChurchEvents(events, localTime(this.now()).date);
    if (typeof layout === 'string' && CHURCH_EVENTS_LAYOUTS.includes(layout)) d.layout = layout;
    if (typeof look === 'string' && CHURCH_EVENTS_LOOKS.includes(look)) d.look = look;
    if (isChurchEventsWindow(windowDays)) d.windowDays = windowDays;
    d.rev += 1;
    d.at = new Date(this.now()).toISOString();
    d.by = by && typeof by.name === 'string' ? { name: by.name.slice(0, 60) } : null;
    await this.doc.save();
    return this.view();
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountChurchEvents(registry, core) {
  registry.add('GET', '/v1/church-events', 'session', async () => json(await core.churchEvents.view()));
  registry.add('PUT', '/v1/church-events', 'session', async ({ body, request }) => {
    const b = await body();
    const layoutOk = b && typeof b.layout === 'string' && CHURCH_EVENTS_LAYOUTS.includes(b.layout);
    const lookOk = b && typeof b.look === 'string' && CHURCH_EVENTS_LOOKS.includes(b.look);
    const windowOk = b && isChurchEventsWindow(b.windowDays);
    if (b && b.windowDays !== undefined && !windowOk) return fail('Days ahead must be a whole number from 1 to 365.', 400, { reason: 'bad-window' });
    if (!b || (!Array.isArray(b.events) && !layoutOk && !lookOk && !windowOk)) return fail('Send the list of events, a layout, a look or the days ahead.', 400, { reason: 'bad-events' });
    const name = deviceName(request.headers.get('X-Device-Name'));
    const v = await core.churchEvents.save(b.events, b.baseRev, { name: name ? String(name) : null }, b.layout, b.look, b.windowDays);
    if (!v) return json({ reason: 'stale', ...(await core.churchEvents.view()) }, 409);
    core.broadcast(frameText(DOORBELL_EVENT, { what: 'church-events' }));
    return json(v);
  });
}
