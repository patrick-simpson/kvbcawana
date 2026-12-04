// Cast slides: the editor's requests (docs/CAST-SLIDES-FORMAT.md sections 3-4, the Worker's
// /v1/cast/desk/slides routes). Signed in exactly as the rest of the desk: the computer's own
// sign-in as `Authorization: Bearer` (desk.js hands over its headers and its 401 handling).
//
// Pictures and video files are assets: sent in parts (the start answer says how many requests
// and how big each is), then drawn from GET .../assets/:id read WITH the sign-in into an object
// URL, cached by id. Every asset's bytes this session has seen are kept in memory by id, so a
// picture the Worker deleted (a save without it, then Undo) can be sent again unseen.

const SLIDES = '/v1/cast/desk/slides';

/**
 * @param {{ base: string, headers: () => Record<string, string>, refused?: () => void,
 *   fetchFn?: typeof fetch }} conn
 */
export function createSlidesApi(conn) {
  const fetchFn = conn.fetchFn || ((...a) => fetch(...a));
  /** id -> Promise<string> (an object URL) */
  const urls = new Map();
  /** id -> Blob (what was sent or read this session) */
  const blobs = new Map();
  /** id -> { type, bytes, name } */
  const info = new Map();

  /**
   * One request: JSON in and out (or bytes in). Never throws: `{ ok, status, body }`, status 0
   * when the network failed or it took too long. `keepalive` lets the request outlive the page
   * (the last try as the window closes; the browser caps such a body at 64 KiB).
   */
  async function call(path, { method = 'GET', body, timeoutMs = 20000, signal, keepalive = false } = {}) {
    const headers = { ...conn.headers() };
    const bytes = body instanceof Uint8Array || body instanceof Blob;
    if (body !== undefined) headers['Content-Type'] = bytes ? 'application/octet-stream' : 'application/json';
    let res;
    try {
      const timer = AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
      res = await fetchFn(conn.base + path, {
        method, headers, cache: 'no-store', ...(keepalive ? { keepalive: true } : {}),
        body: body === undefined ? undefined : (bytes ? body : JSON.stringify(body)),
        signal: signal && timer && AbortSignal.any ? AbortSignal.any([signal, timer]) : (signal || timer),
      });
    } catch {
      return { ok: false, status: 0, body: null };
    }
    let b = null;
    try { b = await res.json(); } catch { b = null; }
    if (res.status === 401 && conn.refused) conn.refused();
    return { ok: res.ok, status: res.status, body: b };
  }

  const list = () => call(SLIDES);
  const get = (id) => call(`${SLIDES}/${id}`);
  const create = (title, deck) => call(SLIDES, { method: 'POST', body: deck ? { title, deck } : { title }, timeoutMs: 30000 });
  const save = (id, baseRev, deck) => call(`${SLIDES}/${id}`, { method: 'PUT', body: { baseRev, deck }, timeoutMs: 30000 });
  const remove = (id) => call(`${SLIDES}/${id}`, { method: 'DELETE' });

  /**
   * Send a picture or a video file as an asset. `onProgress(fraction)` after each request.
   * `{ ok: true, id, type, bytes }` or `{ ok: false, status, reason }`.
   * @param {Blob} blob @param {{ name?: string, type?: string, onProgress?: (f: number) => void, signal?: AbortSignal }} [o]
   */
  async function upload(blob, { name = '', type = blob.type, onProgress = () => {}, signal } = {}) {
    const start = await call(`${SLIDES}/assets`, { method: 'POST', body: { type, bytes: blob.size, name: String(name).slice(0, 80) }, signal });
    if (!start.ok || !start.body || !start.body.id) return { ok: false, status: start.status, reason: reasonOf(start) };
    const { id, parts, partBytes } = start.body;
    const n = Math.max(1, Number(parts) || 1);
    const size = Math.max(1, Number(partBytes) || blob.size);
    for (let i = 0; i < n; i += 1) {
      if (signal && signal.aborted) return { ok: false, status: 0, reason: 'cancelled' };
      const piece = new Uint8Array(await blob.slice(i * size, (i + 1) * size).arrayBuffer());
      let r = null;
      for (let tries = 0; tries < 3; tries += 1) {
        r = await call(`${SLIDES}/assets/${id}/${i}`, { method: 'PUT', body: piece, timeoutMs: 60000, signal });
        if (r.ok || r.status === 401 || (r.status >= 400 && r.status < 500 && r.status !== 409 && r.status !== 429)) break;
        await new Promise((res) => setTimeout(res, 600 * (tries + 1)));
      }
      if (!r || !r.ok) return { ok: false, status: r ? r.status : 0, reason: reasonOf(r) };
      onProgress((i + 1) / n);
    }
    const done = await call(`${SLIDES}/assets/${id}/done`, { method: 'POST', body: {}, signal });
    if (!done.ok) return { ok: false, status: done.status, reason: reasonOf(done) };
    const asset = (done.body && done.body.asset) || { id, type, bytes: blob.size };
    keep(asset.id || id, blob, { type, bytes: blob.size, name });
    return { ok: true, id: asset.id || id, type: asset.type || type, bytes: asset.bytes || blob.size };
  }

  /** Remember an asset's bytes (and draw it from them at once). */
  function keep(id, blob, meta = {}) {
    blobs.set(id, blob);
    info.set(id, { type: meta.type || blob.type, bytes: meta.bytes || blob.size, name: meta.name || '' });
    if (!urls.has(id)) urls.set(id, Promise.resolve(URL.createObjectURL(blob)));
  }

  /** The address to draw an asset from: read once with the sign-in, then an object URL. */
  function assetUrl(id) {
    if (!id) return Promise.resolve('');
    if (!urls.has(id)) {
      const p = (async () => {
        try {
          const res = await fetchFn(`${conn.base}${SLIDES}/assets/${id}`, { headers: { ...conn.headers() }, cache: 'force-cache' });
          if (res.status === 401 && conn.refused) conn.refused();
          if (!res.ok) throw new Error(String(res.status));
          const blob = await res.blob();
          blobs.set(id, blob);
          if (!info.has(id)) info.set(id, { type: blob.type, bytes: blob.size, name: '' });
          return URL.createObjectURL(blob);
        } catch {
          urls.delete(id); // try again next time it is drawn
          return '';
        }
      })();
      urls.set(id, p);
    }
    return urls.get(id);
  }

  /**
   * Shorter or better words from the writing helper (Cloudflare's free AI; worker
   * routes.md 10.28): `{ ok, status, body: { suggestions } }`.
   * @param {{ kind: string, text: string, max?: number }} q
   */
  const suggest = (q) => call('/v1/helper/suggest', { method: 'POST', body: q, timeoutMs: 45000 });

  return {
    call, list, get, create, save, remove, upload, assetUrl, keep, suggest,
    /** The bytes of an asset seen this session (for sending it again), or null. */
    blobOf: (id) => blobs.get(id) || null,
    infoOf: (id) => info.get(id) || null,
  };
}

/** The Worker's reason word from an answer ('' when none). */
export function reasonOf(r) {
  if (!r) return 'network';
  if (r.status === 0) return 'network';
  const b = r.body || {};
  return String(b.reason || b.error || '');
}

/** An upload refusal in plain words. */
export function uploadWords(r, what = 'picture') {
  const why = r && r.reason;
  if (!r || r.status === 0 || why === 'network') return `The ${what} did not send (the internet?). Try again.`;
  if (why === 'cancelled') return '';
  if (why === 'too-big' || (r.status === 413 && why !== 'storage-full')) return what === 'video' ? 'That video is too big: up to 200 MB.' : what === 'sound' ? 'That sound is too big: up to 50 MB.' : 'That picture is too big: up to 15 MB.';
  if (why === 'storage-full' || why === 'full') return 'Slides storage is full. Delete a slideshow you no longer need, then try again.';
  if (why === 'type') return what === 'video' ? 'That is not a video this can play (MP4, WebM or MOV).' : what === 'sound' ? 'That is not a sound this can play (MP3, M4A, WAV or OGG).' : 'That is not a picture this can show (JPEG, PNG, WebP or GIF).';
  if (r.status === 429) return 'Too many uploads just now. Wait a minute, then try again.';
  return `The ${what} could not be added. Try again.`;
}

/** The kinds the Worker takes (docs/CAST-SLIDES-FORMAT.md section 3). */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
export const IMAGE_MAX = 15 * 1000 * 1000;
export const VIDEO_MAX = 200 * 1000 * 1000;
/** Sounds (12.1): MP3, M4A, WAV, OGG up to 50 MB (the file picker's list; logic.js audioTypeOf names each). */
export const AUDIO_ACCEPT = 'audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav,audio/ogg,.mp3,.m4a,.wav,.ogg';
export const AUDIO_MAX = 50 * 1024 * 1024;
