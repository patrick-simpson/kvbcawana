// The entry point (src/index.js): what it lets through to the Durable Object. The
// other suites call SyncCore directly and so never saw the edge's body cap.
import { describe, expect, it } from 'vitest';
import worker, { BODY_CAPS, bodyCapFor } from '../src/index.js';
import { GP_SHEETS_BODY_MAX } from '../src/grandprix.js';
import { GP_MAIL_BODY_MAX } from '../src/gpjobs.js';
import { GP_NOT_ME_BODY_MAX } from '../src/gpnotme.js';
import { readLimited as readCapped } from '../src/classroom.js';
import { BODY_MAX } from '../src/sync.js';
import { CAST_NOTES_MAX_BYTES, CLASSROOM_CLIP_PART_BYTES, CLASSROOM_FILE_MAX_BYTES } from '../../shared/classroomRemote.js';
import { PLAN_BODY_MAX } from '../src/castplan.js';
import { IMPORT_BODY_MAX, ROWS_BODY_MAX } from '../src/history.js';
import { PHOTO_BYTES_MAX } from '../src/wording.js';
import { SLIDES_BODY_MAX } from '../src/slides.js';
import { SLIDES_DECK_MAX_BYTES } from '../../shared/castSlides.js';

/** A stand-in Durable Object namespace that records what reached it. */
function rig() {
  const seen = [];
  const env = {
    SYNC: {
      idFromName: () => 'main',
      get: () => ({
        fetch: async (req) => {
          const buf = req.method === 'GET' ? null : new Uint8Array(await req.arrayBuffer());
          seen.push({ method: req.method, path: new URL(req.url).pathname, bytes: buf ? buf.length : 0, ip: req.headers.get('x-client-ip') });
          return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
        },
      }),
    },
  };
  return { env, seen };
}

const call = (env, method, path, body, headers = {}) => worker.fetch(new Request(`https://sync.example${path}`, { method, body, headers, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) }), env);

/** A body with no Content-Length (chunked), `n` bytes in 64 KiB pieces. */
function chunked(n) {
  let left = n;
  return new ReadableStream({
    pull(c) {
      if (left <= 0) { c.close(); return; }
      const k = Math.min(left, 64 * 1024);
      left -= k;
      c.enqueue(new Uint8Array(k));
    },
  });
}

describe('the edge body caps', () => {
  it('gives each big route its own cap and every other route BODY_MAX', () => {
    expect(bodyCapFor('PUT', '/v1/cast/files/fabc/3')).toBe(CLASSROOM_CLIP_PART_BYTES);
    expect(bodyCapFor('PUT', '/v1/classroom/files/fabc/0')).toBe(CLASSROOM_CLIP_PART_BYTES);
    expect(bodyCapFor('PUT', '/v1/cast/convert/cabc/result')).toBe(CLASSROOM_FILE_MAX_BYTES);
    expect(bodyCapFor('PUT', '/v1/cast/convert/cabc/notes')).toBe(CAST_NOTES_MAX_BYTES);
    // The lobby computer's twins (PowerPoint on the lobby computer, owner 2026-11-29).
    expect(bodyCapFor('PUT', '/v1/cast/screen/convert/cabc/result')).toBe(CLASSROOM_FILE_MAX_BYTES);
    expect(bodyCapFor('PUT', '/v1/cast/screen/convert/cabc/notes')).toBe(CAST_NOTES_MAX_BYTES);
    expect(bodyCapFor('POST', '/v1/history/rows')).toBe(ROWS_BODY_MAX);
    expect(bodyCapFor('POST', '/v1/history/import')).toBe(IMPORT_BODY_MAX);
    expect(bodyCapFor('PUT', '/v1/cast/convert/cabc/2')).toBe(BODY_MAX);
    expect(bodyCapFor('POST', '/v1/login')).toBe(BODY_MAX);
    expect(bodyCapFor('POST', '/v1/cast/files/fabc/3')).toBe(BODY_MAX);
    // Cast's plan (KVBC Awana 12): the whole plan in one edit, the phone's and the desk's.
    expect(bodyCapFor('PUT', '/v1/cast/plan')).toBe(PLAN_BODY_MAX);
    expect(bodyCapFor('PUT', '/v1/cast/desk/plan')).toBe(PLAN_BODY_MAX);
    expect(bodyCapFor('POST', '/v1/cast/plan/show')).toBe(BODY_MAX);
    // Cast slides (slides.js, KVBC Awana 12): a deck up to its 2 MiB cap plus headroom; an
    // asset's upload request as a clip's (ten 96 KiB parts). Reads and the rest stay at BODY_MAX.
    expect(bodyCapFor('POST', '/v1/cast/desk/slides')).toBe(SLIDES_BODY_MAX);
    expect(bodyCapFor('PUT', '/v1/cast/desk/slides/dabcdefghij12')).toBe(SLIDES_BODY_MAX);
    expect(SLIDES_BODY_MAX).toBeGreaterThan(SLIDES_DECK_MAX_BYTES);
    expect(bodyCapFor('PUT', '/v1/cast/desk/slides/assets/aabcdefghij12/4')).toBe(CLASSROOM_CLIP_PART_BYTES);
    expect(bodyCapFor('POST', '/v1/cast/desk/slides/assets')).toBe(BODY_MAX);
    expect(bodyCapFor('POST', '/v1/cast/desk/slides/assets/aabcdefghij12/done')).toBe(BODY_MAX);
    expect(bodyCapFor('PUT', '/v1/cast/desk/slides/assets')).toBe(BODY_MAX);
    expect(bodyCapFor('DELETE', '/v1/cast/desk/slides/dabcdefghij12')).toBe(BODY_MAX);
    // A photo of the church's events sign (wording.js, owner 2026-12-03): the image as base64 in
    // JSON, under the photo's own byte cap; the other helper routes stay at BODY_MAX.
    expect(bodyCapFor('POST', '/v1/church-events/from-photo')).toBeGreaterThan(PHOTO_BYTES_MAX * 4 / 3);
    expect(bodyCapFor('POST', '/v1/church-events/suggest')).toBe(BODY_MAX);
    expect(bodyCapFor('POST', '/v1/helper/proofread')).toBe(BODY_MAX);
    // The Grand Prix sign-up (grandprix.js, owner 2026-12-11): a public route, capped BELOW BODY_MAX.
    expect(bodyCapFor('POST', '/v1/grandprix/signups')).toBeLessThan(BODY_MAX);
    expect(bodyCapFor('PUT', '/v1/grandprix/signups/abc')).toBeLessThan(BODY_MAX);
    // The Grand Prix sibling lookup (gplookup.js): small public bodies, one row for both routes.
    expect(bodyCapFor('POST', '/v1/grandprix/lookup')).toBeLessThan(BODY_MAX);
    // The race sheets a confirmation carries (grandprix.js GP_SHEETS_BODY_MAX): base64 PDFs, still capped.
    expect(bodyCapFor('POST', '/v1/grandprix/signups/abc/mail')).toBe(GP_SHEETS_BODY_MAX);
    expect(bodyCapFor('POST', '/v1/grandprix/lookup/confirm')).toBe(GP_SHEETS_BODY_MAX);
    // The Grand Prix print job's family email (gpjobs.js): the sheets as base64, machine token only.
    expect(bodyCapFor('POST', '/v1/grandprix/jobs/0123456789abcdef/mail')).toBe(GP_MAIL_BODY_MAX);
    // "This wasn't me" (gpnotme.js): an id, a token and a key.
    expect(bodyCapFor('POST', '/v1/grandprix/not-me')).toBe(GP_NOT_ME_BODY_MAX);
    expect(BODY_CAPS.length).toBe(17);
  });

  it('lets a video clip part (960 KiB) through to the object', async () => {
    const { env, seen } = rig();
    const res = await call(env, 'PUT', '/v1/cast/files/fabc/0', new Uint8Array(CLASSROOM_CLIP_PART_BYTES), { 'CF-Connecting-IP': '1.2.3.4' });
    expect(res.status).toBe(200);
    expect(seen).toEqual([{ method: 'PUT', path: '/v1/cast/files/fabc/0', bytes: CLASSROOM_CLIP_PART_BYTES, ip: '1.2.3.4' }]);
  });

  it('lets a whole Cast slides deck (up to its cap) through, and refuses one past it before reading', async () => {
    const { env, seen } = rig();
    const ok = await call(env, 'PUT', '/v1/cast/desk/slides/dabcdefghij12', new Uint8Array(SLIDES_BODY_MAX));
    expect(ok.status).toBe(200);
    expect(seen[0]).toMatchObject({ method: 'PUT', bytes: SLIDES_BODY_MAX });
    const big = await call(env, 'POST', '/v1/cast/desk/slides', chunked(SLIDES_BODY_MAX + 1));
    expect(big.status).toBe(413);
    expect(seen).toHaveLength(1);
  });

  it('lets the converted PowerPoint (a whole PDF, up to 20 MB) through', async () => {
    const { env, seen } = rig();
    const res = await call(env, 'PUT', '/v1/cast/convert/cabc/result', new Uint8Array(CLASSROOM_FILE_MAX_BYTES));
    expect(res.status).toBe(200);
    expect(seen[0].bytes).toBe(CLASSROOM_FILE_MAX_BYTES);
  });

  it('lets a history import (1 MiB) through but not more', async () => {
    const { env, seen } = rig();
    expect((await call(env, 'POST', '/v1/history/import', new Uint8Array(IMPORT_BODY_MAX))).status).toBe(200);
    expect((await call(env, 'POST', '/v1/history/import', new Uint8Array(IMPORT_BODY_MAX + 1))).status).toBe(413);
    expect((await call(env, 'POST', '/v1/history/rows', new Uint8Array(ROWS_BODY_MAX))).status).toBe(200);
    expect(seen.length).toBe(2);
  });

  it('refuses a body over its route cap by Content-Length, before the object sees it', async () => {
    const { env, seen } = rig();
    const res = await call(env, 'POST', '/v1/login', new Uint8Array(BODY_MAX + 1));
    expect(res.status).toBe(413);
    expect((await res.json()).reason).toBe('too-big');
    expect((await call(env, 'PUT', '/v1/cast/files/fabc/0', new Uint8Array(CLASSROOM_CLIP_PART_BYTES + 1))).status).toBe(413);
    expect(seen).toEqual([]);
  });

  it('stops reading a chunked body (no Content-Length) the moment it passes the cap', async () => {
    const { env, seen } = rig();
    const res = await call(env, 'POST', '/v1/login', chunked(BODY_MAX + 10));
    expect(res.status).toBe(413);
    expect(seen).toEqual([]);
    const ok = await call(env, 'POST', '/v1/login', chunked(1000));
    expect(ok.status).toBe(200);
    expect(seen[0].bytes).toBe(1000);
  });

  it('readCapped gives up past the cap and keeps every byte under it', async () => {
    expect(await readCapped(new Request('https://x', { method: 'POST', body: chunked(300 * 1024), duplex: 'half' }), 256 * 1024)).toBeNull();
    const got = await readCapped(new Request('https://x', { method: 'POST', body: chunked(200 * 1024), duplex: 'half' }), 256 * 1024);
    expect(got?.length).toBe(200 * 1024);
  });
});
