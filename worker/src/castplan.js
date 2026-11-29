// Cast's plan (KVBC Awana 12, owner 2026-11-29: the line-up becomes "a plan with sections",
// every slide its own item; docs/CAST-SLIDES-FORMAT.md section 5, routes.md 10.18 "The plan").
//
// Kept like worker/src/doc.js keeps a document: in memory while the Durable Object runs, so
// a rev check and the change it guards are ONE synchronous step, and written through to
// storage. A plan can be bigger than one storage value (300 entries, up to
// CAST_PLAN_CHARS_MAX characters of items), so it is stored in parts:
//   cast:plan            { rev, savedAt, on, button, parts }   (the head, written last of all
//                         in the same put, so a reader never sees a head without its parts)
//   cast:planpart:<n>    one piece of the sections' JSON, PLAN_PART_CHARS characters at most
// A room that still has today's line-up (`cast:lineup`, before 12.0) reads it as one section
// titled "Plan" (shared planFromLineup); the old key is deleted on the plan's first save.

import { CAST_PLAN_CHARS_MAX, planFromLineup, sanitizePlan } from '../../shared/classroomRemote.js';

/** The most one plan edit may send (bytes): its items' characters plus the sections around them; UTF-8 may take more than a byte a character. */
export const PLAN_BODY_MAX = 2 * CAST_PLAN_CHARS_MAX;
export const PLAN_KEY = 'cast:plan';
export const PLAN_PART_PREFIX = 'cast:planpart:';
/** The line-up's key before KVBC Awana 12 (read once, as the plan's first section). */
export const OLD_LINEUP_KEY = 'cast:lineup';
/**
 * Characters in one part. A storage value holds 128 KiB; a string is stored at most two bytes
 * a character, so 32 Ki characters is 64 KiB at worst, and a full plan is about 25 parts
 * (one put takes up to 128 keys).
 */
export const PLAN_PART_CHARS = 32 * 1024;

export class PlanStore {
  /** @param {{ get(k: string): Promise<any>, put(k: any, v?: any): Promise<void>, delete(k: string): Promise<any> }} storage */
  constructor(storage) {
    this.storage = storage;
    /** The plan as the pages read it (shared sanitizePlan's shape). @type {any} */
    this.data = null;
    /** @type {Promise<void> | null} */
    this.loading = null;
    /** Parts stored now (the ones past a smaller save are deleted). */
    this.parts = 0;
    /** True while the old `cast:lineup` key is still stored (deleted on the first save). */
    this.oldLineup = false;
  }

  /** Load the stored plan once (or today's line-up, as one section). After this, `data` is usable synchronously. */
  load() {
    if (!this.loading) {
      this.loading = (async () => {
        const head = await this.storage.get(PLAN_KEY);
        let plan;
        if (head && Number.isInteger(head.parts) && head.parts >= 0) {
          let text = '';
          for (let i = 0; i < head.parts; i += 1) text += String((await this.storage.get(PLAN_PART_PREFIX + i)) ?? '');
          let sections;
          try { sections = JSON.parse(text || '[]'); } catch { sections = []; }
          plan = sanitizePlan({ ...head, sections });
          this.parts = head.parts;
        } else {
          const old = await this.storage.get(OLD_LINEUP_KEY);
          this.oldLineup = old !== undefined && old !== null;
          plan = this.oldLineup ? planFromLineup(old) : sanitizePlan(null);
        }
        if (this.data === null) this.data = plan;
      })().catch((err) => { this.loading = null; throw err; });
    }
    return this.loading;
  }

  /** Persist what is in memory now: every part and the head in ONE put, then any stale parts go. */
  async save() {
    const d = this.data;
    const text = JSON.stringify(d.sections);
    const batch = /** @type {Record<string, any>} */ ({});
    let n = 0;
    for (let at = 0; at < text.length; at += PLAN_PART_CHARS) batch[PLAN_PART_PREFIX + (n++)] = text.slice(at, at + PLAN_PART_CHARS);
    batch[PLAN_KEY] = { rev: d.rev, savedAt: d.savedAt, on: d.on, button: d.button, parts: n };
    await this.storage.put(batch);
    for (let i = n; i < this.parts; i += 1) await this.storage.delete(PLAN_PART_PREFIX + i);
    this.parts = n;
    if (this.oldLineup) {
      this.oldLineup = false;
      await this.storage.delete(OLD_LINEUP_KEY);
    }
  }

  /** Forget the plan (the room cleared: open, close, reset). */
  async drop() {
    this.data = sanitizePlan(null);
    // A restarted object has not read the head yet: its stored parts go too.
    const head = await this.storage.get(PLAN_KEY);
    const parts = Math.max(this.parts, Number.isInteger(head?.parts) ? head.parts : 0);
    this.parts = 0;
    this.oldLineup = false;
    await this.storage.delete(PLAN_KEY);
    for (let i = 0; i < parts; i += 1) await this.storage.delete(PLAN_PART_PREFIX + i);
    await this.storage.delete(OLD_LINEUP_KEY);
  }
}
