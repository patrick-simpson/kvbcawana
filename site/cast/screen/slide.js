// Cast slides on the TV (KVBC Awana 12; docs/CAST-SLIDES-FORMAT.md sections 2 and 5): the
// parts of drawing a stage item `{kind: 'slide', deck, slide, title}` that need no page of
// their own, so screen.js stays the one place that decides what is up.
//
// - The decks the TV has drawn, in memory by id with their rev (createDeckCache): read
//   through GET /v1/cast/screen/slides/:id with the TV's session, a few kept. A save rings
//   `changed {what: 'cast', deck, rev}` (deckRing): a deck that is up is read again and its
//   slide redrawn in place; one that is not up is only forgotten (read when next shown), so
//   an editor saving every few seconds costs the TV nothing until its slide is on the TV.
//   A delete rings `{deck, rev: 0, deleted: true}`: forgotten, and a slide of it that is up
//   gives way to the house slide.
// - The pictures, read through GET /v1/cast/screen/slides/assets/:id into blob: URLs, kept
//   by id (an asset never changes: a new picture is a new id) and revoked once no deck kept
//   here names them. Video files are not kept here: the player that plays one owns its URL.
// - patchStage: a redraw in place without a flash. The new stage is built (and its pictures
//   loaded) out of sight, then its items replace the old stage's, the old stage element
//   staying where it is; a video whose settings did not change keeps its box, so an edit
//   to a caption never restarts the video under it.

// No imports: the deck cleaner (shared castSlides.js) is handed in by screen.js, so this file
// also loads as it is in a test (the Cast site copies shared/ beside the pages at build).

/** A deck's id (castSlides.js: `d` + 10-20 [a-z0-9]). */
const DECK_ID_RE = /^d[a-z0-9]{10,20}$/;

/**
 * A deck ring off the live channel: `{deck, rev, deleted}`, or null for any other frame.
 * @param {unknown} data the frame's text
 * @returns {{ deck: string, rev: number, deleted: boolean } | null}
 */
export function deckRing(data) {
  if (typeof data !== 'string' || data === 'pong') return null;
  let f;
  try { f = JSON.parse(data); } catch { return null; }
  const d = f && f.e === 'changed' && f.d && typeof f.d === 'object' ? f.d : null;
  if (!d || d.what !== 'cast' || typeof d.deck !== 'string' || !DECK_ID_RE.test(d.deck)) return null;
  const rev = Number.isInteger(d.rev) && d.rev >= 0 ? d.rev : 0;
  return { deck: d.deck, rev, deleted: d.deleted === true };
}

/**
 * The slide an item names, out of its deck: the cleaned slide, or null (gone).
 * @param {any} deck a cleaned deck @param {string} slideId
 */
export function findSlide(deck, slideId) {
  if (!deck || !Array.isArray(deck.slides)) return null;
  return deck.slides.find((s) => s.id === slideId) || null;
}

/**
 * The asset ids a slide's pictures need before it is shown (background and images; never
 * a video file, which its player reads).
 * @param {any} slide a cleaned slide
 */
export function slidePictures(slide) {
  const out = new Set();
  if (!slide) return [];
  if (slide.background && slide.background.asset) out.add(slide.background.asset);
  for (const it of slide.items) if (it.kind === 'image' && it.asset) out.add(it.asset);
  return [...out];
}

/**
 * The settings that make a video item a different video: the same key = the same player,
 * kept across a redraw (its box may move).
 * @param {any} item a cleaned video item
 */
export function videoKey(item) {
  return JSON.stringify([item.id, item.youtube || '', item.asset || '', item.start || 0, item.end || 0, item.muted === true, item.volume ?? 100, item.loop === true, item.onEnd]);
}

/**
 * Decks and their pictures in memory.
 * @param {{
 *   getDeck: (id: string) => Promise<{ status: number, body: any }>,
 *   getAsset: (id: string) => Promise<Blob | null>,
 *   sanitizeDeck: (v: unknown) => any, deckAssets: (deck: any) => string[],
 *   max?: number,
 *   createUrl?: (b: Blob) => string, revokeUrl?: (u: string) => void,
 * }} o
 */
export function createDeckCache({ getDeck, getAsset, sanitizeDeck, deckAssets, max = 6, createUrl = (b) => URL.createObjectURL(b), revokeUrl = (u) => URL.revokeObjectURL(u) }) {
  /** @type {Map<string, { rev: number, deck: any }>} newest last */
  const decks = new Map();
  /** @type {Map<string, { promise: Promise<string>, url: string }>} */
  const assets = new Map();
  /** Asset ids something on the TV shows now (never revoked while up). */
  let pinned = new Set();

  /** Drop the URLs no kept deck (nor what is up) names. */
  function prune() {
    const keep = new Set(pinned);
    for (const { deck } of decks.values()) for (const id of deckAssets(deck)) keep.add(id);
    for (const [id, a] of assets) {
      if (keep.has(id)) continue;
      assets.delete(id);
      if (a.url) revokeUrl(a.url);
    }
  }

  return {
    /** The kept deck (any rev), or null. @param {string} id */
    peek(id) { return decks.get(id) || null; },
    /**
     * The deck: from memory unless `fresh`, else read. `{deck}`, `{gone: true}` (404: deleted),
     * or `{failed: true}` (no answer: try again later). @param {string} id @param {boolean} [fresh]
     */
    async load(id, fresh) {
      const kept = decks.get(id);
      if (kept && !fresh) {
        decks.delete(id);
        decks.set(id, kept);
        return { deck: kept.deck };
      }
      const r = await getDeck(id);
      if (r.status === 404) { this.forget(id); return { gone: true }; }
      const deck = r.status === 200 && r.body ? sanitizeDeck(r.body.deck) : null;
      if (!deck || deck.id !== id) return { failed: true };
      // A slower read must never put an older deck back over a newer one.
      const now = decks.get(id);
      if (now && now.rev > deck.rev) return { deck: now.deck };
      decks.delete(id);
      decks.set(id, { rev: deck.rev, deck });
      while (decks.size > max) decks.delete(/** @type {string} */ (decks.keys().next().value));
      prune();
      return { deck };
    },
    /** A deck gone (deleted, or changed while not up): out of memory, its pictures revoked. @param {string} id */
    forget(id) {
      if (decks.delete(id)) prune();
    },
    /** Every deck may have changed unseen (the live channel was down): read each again when next wanted. */
    forgetAll() {
      decks.clear();
      prune();
    },
    /** What is up now: these pictures stay whatever happens to the decks. @param {Iterable<string>} ids */
    pin(ids) {
      pinned = new Set(ids);
      prune();
    },
    /** A picture's blob: URL (read once, kept). A failure is forgotten, so a later draw asks again. @param {string} id */
    assetUrl(id) {
      const kept = assets.get(id);
      if (kept) return kept.promise;
      const entry = { url: '', promise: /** @type {Promise<string>} */ (Promise.resolve('')) };
      entry.promise = getAsset(id).then((blob) => {
        if (!blob) throw new Error('no asset');
        // Revoked (its deck went) while it was on its way: no URL to keep.
        if (assets.get(id) !== entry) return '';
        entry.url = createUrl(blob);
        return entry.url;
      });
      entry.promise.catch(() => { if (assets.get(id) === entry) assets.delete(id); });
      assets.set(id, entry);
      return entry.promise;
    },
    /** For tests: what is held. */
    held() { return { decks: [...decks.keys()], assets: [...assets.keys()] }; },
  };
}

/**
 * Wait (at most `ms`) for a stage's pictures: the asset reads, then each <img> decoded.
 * @param {HTMLElement} stage @param {Promise<unknown>[]} reads @param {number} ms
 */
export async function picturesReady(stage, reads, ms) {
  const all = (async () => {
    await Promise.allSettled(reads);
    // The renderer sets each src a microtask after its read: let it.
    await new Promise((r) => setTimeout(r, 0));
    await Promise.allSettled([...stage.querySelectorAll('img')].map((img) => (img.getAttribute('src') ? img.decode() : null)));
  })();
  await Promise.race([all, new Promise((r) => setTimeout(r, ms))]);
}

/**
 * Put `next`'s drawing into `old` in place: the old stage element stays (its scale, its
 * place in the page), its items are replaced by the new ones, and every box in `next`
 * marked `data-keep="<item id>"` is the old box of that video instead (moved to its new
 * place, never taken out of the page, so its player keeps playing). `keep` maps item id
 * -> old box. Returns false (and changes nothing) when the kept boxes changed order, which
 * a redraw cannot do without moving one: the caller draws afresh.
 * @param {HTMLElement} old @param {HTMLElement} next @param {Map<string, HTMLElement>} keep
 */
export function patchStage(old, next, keep) {
  const wanted = [...next.children].map((ch) => {
    const id = /** @type {HTMLElement} */ (ch).dataset.keep;
    if (!id || !keep.has(id)) return ch;
    const box = /** @type {HTMLElement} */ (keep.get(id));
    box.style.cssText = /** @type {HTMLElement} */ (ch).style.cssText;
    return box;
  });
  const keptNew = wanted.filter((n) => n.parentElement === old);
  const keptOld = [...old.children].filter((n) => keptNew.includes(n));
  if (keptNew.some((n, i) => keptOld[i] !== n)) return false;
  old.style.backgroundColor = next.style.backgroundColor;
  for (const k of ['slide', 'hidden']) {
    if (next.dataset[k] === undefined) delete old.dataset[k];
    else old.dataset[k] = /** @type {string} */ (next.dataset[k]);
  }
  for (const ch of [...old.children]) if (!wanted.includes(ch)) ch.remove();
  wanted.forEach((node, i) => {
    if (old.children[i] !== node) old.insertBefore(node, old.children[i] || null);
  });
  return true;
}
