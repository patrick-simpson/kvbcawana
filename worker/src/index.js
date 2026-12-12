/* global WebSocketPair, WebSocketRequestResponsePair -- Cloudflare Workers runtime globals */
// The Cloudflare Worker: CORS at the edge, then every request goes to ONE
// Durable Object, so all state lives in one place and every change is applied
// in order. The behaviour is SyncCore (./sync.js); this file is only wiring.

import { BODY_MAX, SyncCore, json } from './sync.js';
import { isScreenId } from '../../lobby/src/lib/syncSpecs.js';
import { CAST_NOTES_MAX_BYTES, CLASSROOM_CLIP_PART_BYTES, CLASSROOM_FILE_MAX_BYTES } from '../../shared/classroomRemote.js';
import { PLAN_BODY_MAX } from './castplan.js';
import { IMPORT_BODY_MAX, ROWS_BODY_MAX } from './history.js';
import { readLimited } from './classroom.js';
import { SLIDES_ASSET_REQ_BYTES, SLIDES_BODY_MAX } from './slides.js';
import { PHOTO_BODY_MAX } from './wording.js';
import { GP_BODY_MAX, GP_SHEETS_BODY_MAX } from './grandprix.js';
import { GP_NOT_ME_BODY_MAX } from './gpnotme.js';
import { GP_LOOKUP_BODY_MAX } from './gplookup.js';
import { GP_MAIL_BODY_MAX } from './gpjobs.js';

/** A live socket opened by a registered screen carries this tag (screens.js). */
const SCREEN_TAG = 'screen:';
/** A print station's socket (?station=<id>): it hears only the wake-up call (owner 2026-10-15). */
const STATION_TAG = 'station:';
const STATION_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;
/** Live sockets kept open at once (the church has a few dozen screens at most). */
const MAX_SOCKETS = 200;

/** The pages that may call this service from a browser. */
const ALLOWED_ORIGINS = [
  // The one site (same origin through its /api, but a page served from a
  // preview deploy or the bare Worker address still calls in cross-origin).
  'https://awana.kvbchurch.org',
  'https://kvbcawana.pages.dev',
  // Cast's own site (owner 2026-11-09; site/cast-site/, Pages project kvbc-cast):
  // same origin through its own /api too, listed for the same reasons.
  'https://cast.kvbchurch.org',
  'https://kvbc-cast.pages.dev',
];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * The few routes that take more than BODY_MAX, each with its own cap (bytes). Every
 * other route keeps BODY_MAX. The route code checks the exact size again.
 *   file parts: a picture/PDF part is 96 KiB, a video clip's request is ten of them
 *     (CLASSROOM_CLIP_PART_BYTES), sent as raw bytes (site/cast/app.js,
 *     classroom/public/remote/remote.js);
 *   the converted PowerPoint: the whole PDF in one PUT (scripts/cast/convert.mjs,
 *     PDF_MAX = CLASSROOM_FILE_MAX_BYTES, which storeBytes takes at most);
 *   history rows and the laptop's import (history.js's own caps);
 *   Cast slides (slides.js): a whole deck (2 MiB of JSON plus headroom, SLIDES_BODY_MAX) on a
 *     new deck and a save, and an asset's upload request (ten 96 KiB parts, as a clip's).
 * @type {{ method: string, path: RegExp, max: number }[]}
 */
export const BODY_CAPS = [
  { method: 'PUT', path: /^\/v1\/(classroom|cast|cast\/desk|cast\/invite)\/files\/[^/]+\/\d+$/, max: CLASSROOM_CLIP_PART_BYTES },
  // The job's PDF and its lobby-computer twin (owner 2026-11-29: PowerPoint on the lobby computer).
  { method: 'PUT', path: /^\/v1\/cast\/(screen\/)?convert\/[^/]+\/result$/, max: CLASSROOM_FILE_MAX_BYTES },
  // The sealed speaker notes (cast.js), the job's and the lobby computer's: at most
  // CAST_NOTES_MAX_BYTES, over the default cap.
  { method: 'PUT', path: /^\/v1\/cast\/(screen\/)?convert\/[^/]+\/notes$/, max: CAST_NOTES_MAX_BYTES },
  // Cast's plan (KVBC Awana 12): the whole plan in one edit (castplan.js PLAN_BODY_MAX).
  { method: 'PUT', path: /^\/v1\/cast\/(desk\/)?plan$/, max: PLAN_BODY_MAX },
  // A photo of the church's events sign (wording.js PHOTO_BYTES_MAX, base64 in JSON).
  { method: 'POST', path: /^\/v1\/church-events\/from-photo$/, max: PHOTO_BODY_MAX },
  // The Grand Prix sign-up (grandprix.js): a public route, so a cap BELOW the default.
  { method: 'POST', path: /^\/v1\/grandprix\/signups$/, max: GP_BODY_MAX },
  { method: 'PUT', path: /^\/v1\/grandprix\/signups\/[^/]+$/, max: GP_BODY_MAX },
  // The Grand Prix sibling suggestions (gplookup.js): small public bodies.
  { method: 'POST', path: /^\/v1\/grandprix\/lookup$/, max: GP_LOOKUP_BODY_MAX },
  // "This wasn't me" (gpnotme.js): an id, a token and a key.
  { method: 'POST', path: /^\/v1\/grandprix\/not-me$/, max: GP_NOT_ME_BODY_MAX },
  // The confirmation with the race sheets the page made (grandprix.js GP_SHEETS_BODY_MAX).
  { method: 'POST', path: /^\/v1\/grandprix\/lookup\/confirm$/, max: GP_SHEETS_BODY_MAX },
  { method: 'POST', path: /^\/v1\/grandprix\/signups\/[^/]+\/mail$/, max: GP_SHEETS_BODY_MAX },
  // The Grand Prix print job's family email (gpjobs.js): the race sheets as base64 (machine token).
  { method: 'POST', path: /^\/v1\/grandprix\/jobs\/[a-f0-9]{16}\/mail$/, max: GP_MAIL_BODY_MAX },
  { method: 'POST', path: /^\/v1\/history\/rows$/, max: ROWS_BODY_MAX },
  { method: 'POST', path: /^\/v1\/history\/import$/, max: IMPORT_BODY_MAX },
  { method: 'POST', path: /^\/v1\/cast\/desk\/slides$/, max: SLIDES_BODY_MAX },
  { method: 'PUT', path: /^\/v1\/cast\/desk\/slides\/d[a-z0-9]+$/, max: SLIDES_BODY_MAX },
  { method: 'PUT', path: /^\/v1\/cast\/desk\/slides\/assets\/[^/]+\/\d+$/, max: SLIDES_ASSET_REQ_BYTES },
];

/** The most a request to this route may send (bytes). @param {string} method @param {string} pathname */
export function bodyCapFor(method, pathname) {
  const hit = BODY_CAPS.find((c) => c.method === method && c.path.test(pathname));
  return hit ? hit.max : BODY_MAX;
}

/** @param {string|null} origin */
export function allowedOrigin(origin) {
  if (!origin) return null;
  return ALLOWED_ORIGINS.includes(origin) || LOCAL_ORIGIN.test(origin) ? origin : null;
}

/** @param {Response} res @param {string|null} origin */
function withCors(res, origin) {
  const out = new Response(res.body, res);
  if (origin) {
    out.headers.set('Access-Control-Allow-Origin', origin);
    out.headers.set('Vary', 'Origin');
  }
  return out;
}

/**
 * The whole service paused for maintenance (owner 2026-12-12: "The entire
 * project and website should be temporarily paused"). `PAUSED = "on"` in
 * wrangler.toml: every request but GET /v1/health/build (the deploy's own
 * check) answers 503 `paused`, no socket opens, and neither the cron nor the
 * Durable Object's alarm runs anything. Only a deploy changes it.
 * @param {Record<string, any>} env
 */
export function servicePaused(env) {
  return String((env && env.PAUSED) || '').trim().toLowerCase() === 'on';
}

/** @param {string} pathname */
const pauseExempt = (pathname) => pathname === '/v1/health/build';

const pausedAnswer = () => json({ error: 'This service is paused for maintenance.', reason: 'paused' }, 503);

export class SyncStore {
  /** @param {DurableObjectState} state @param {Record<string, any>} env */
  constructor(state, env) {
    this.state = state;
    this.env = env || {};
    this.core = new SyncCore({
      storage: state.storage,
      env,
      broadcast: (text) => {
        let sent = 0;
        for (const ws of state.getWebSockets()) {
          try { ws.send(text); sent += 1; } catch { /* a dying socket; its close handler tidies up */ }
        }
        return sent;
      },
      closeAll: (code, reason) => {
        for (const ws of state.getWebSockets()) {
          try { ws.close(code, reason); } catch { /* already gone */ }
        }
      },
      alarms: {
        set: (at) => state.storage.setAlarm(at),
        get: () => state.storage.getAlarm(),
      },
      // Which registered screens are on the live channel right now: their
      // sockets carry the screen's id as a tag (live() below).
      // The wake-up call: a label is ready, so a station's socket asks for it at once
      // instead of at its next poll (job-puller.js). Station sockets only.
      ringStations: (text) => {
        let sent = 0;
        for (const ws of state.getWebSockets()) {
          if (!state.getTags(ws).some((t) => t.startsWith(STATION_TAG))) continue;
          try { ws.send(text); sent += 1; } catch { /* its close handler tidies up */ }
        }
        return sent;
      },
      liveScreens: () => {
        const ids = new Set();
        for (const ws of state.getWebSockets()) {
          for (const tag of state.getTags(ws)) if (tag.startsWith(SCREEN_TAG)) ids.add(tag.slice(SCREEN_TAG.length));
        }
        return ids;
      },
    });
    // A screen's keep-alive "ping" is answered without waking this object, so
    // a room of idle TVs costs nothing between frames.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** @param {Request} request */
  async fetch(request) {
    const url = new URL(request.url);
    if (servicePaused(this.env) && !pauseExempt(url.pathname)) return pausedAnswer();
    if (url.pathname === '/internal/cron') return json({ status: await this.core.cron() });
    if (url.pathname === '/v1/live') return this.live(request, url);
    return this.core.handle(request, request.headers.get('x-client-ip') || 'unknown');
  }

  /**
   * The live channel. A browser cannot put a header on a socket upgrade, so
   * the session rides the query string (?session=). Wrong or old session:
   * a plain 401 before any socket exists, so the screen knows to ask for the
   * passphrase again.
   * @param {Request} request @param {URL} url
   */
  async live(request, url) {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket.' }, 426);
    const token = url.searchParams.get('session') || '';
    if (!(await this.core.sessionValid(token))) {
      return json({ error: 'This screen is signed out. Type the passphrase again.', reason: 'signed-out' }, 401);
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    // A registered screen names itself (?screen=<id>), so /settings can say it
    // is online. Only a well-formed id is kept; anything else is a plain socket.
    const screen = url.searchParams.get('screen');
    // A bound on sockets: the oldest go first (a dead peer's, usually), so one
    // misbehaving page reconnecting in a loop cannot grow the set without end.
    const open = this.state.getWebSockets();
    for (const old of open.slice(0, Math.max(0, open.length - (MAX_SOCKETS - 1)))) {
      try { old.close(1013, 'busy'); } catch { /* already closed */ }
    }
    // A print station names itself (?station=<id>, the id it leases with): its socket
    // is for the wake-up call alone, so it gets no catch-up frames.
    const station = url.searchParams.get('station');
    if (station && STATION_ID_RE.test(station)) {
      this.state.acceptWebSocket(server, [`${STATION_TAG}${station}`]);
      return new Response(null, { status: 101, webSocket: client });
    }
    this.state.acceptWebSocket(server, isScreenId(screen) ? [`${SCREEN_TAG}${screen}`] : []);
    // Catch it up: the last tally, recap, birthdays and the rest, and the
    // newest deck's chunks, as the printer's rebroadcasts would within minutes.
    for (const text of await this.core.replayFrames()) {
      try { server.send(text); } catch { break; }
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  /** The cloud check-in watcher's alarm. It never throws, so Cloudflare never retries it. */
  async alarm() {
    // Paused: nothing runs and no next alarm is set (the cron arms it again once unpaused).
    if (servicePaused(this.env)) return;
    try {
      await this.core.alarm();
    } catch (err) {
      console.error('[cloud] alarm failed', err);
      // The watcher sets its own next alarm; one that died first is set here.
      try { await this.state.storage.setAlarm(Date.now() + 60 * 1000); } catch { /* the cron re-arms it */ }
    }
  }

  /** Screens only listen; anything they send but "ping" is ignored. */
  webSocketMessage() {}

  /** @param {WebSocket} ws @param {number} code */
  webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* already closed */ }
  }

  /** A socket that errored is closed, so it stops counting against the bound. */
  webSocketError(ws) {
    try { ws.close(1011, 'error'); } catch { /* already closed */ }
  }
}

/** @param {Record<string, any>} env */
function store(env) {
  return env.SYNC.get(env.SYNC.idFromName('main'));
}

export default {
  /** @param {Request} request @param {Record<string, any>} env */
  async fetch(request, env) {
    const origin = allowedOrigin(request.headers.get('Origin'));
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: origin ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
          // X-Device / X-Device-Name: who made a change (routes.md 10.1), sent on every call.
          'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Station, X-Device, X-Device-Name, X-Cast-Token, X-Cast-Invite, X-Mail-Token, X-Mail-Owner, X-GP-Token',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        } : {},
      });
    }
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/v1/')) return withCors(json({ error: 'Not found.' }, 404), origin);
    if (servicePaused(env) && !pauseExempt(url.pathname)) return withCors(pausedAnswer(), origin);
    // A socket upgrade goes straight through: its 101 cannot be re-wrapped,
    // and it carries no CORS (the session in its query string is the lock).
    if (url.pathname === '/v1/live') return store(env).fetch(request);
    // Refuse a body too big for its route BEFORE buffering it (the login route is
    // public), and stop reading one that passes the cap with no Content-Length.
    const tooBig = () => withCors(json({ error: 'That is too big to save.', reason: 'too-big' }, 413), origin);
    const cap = bodyCapFor(request.method, url.pathname);
    const declared = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(declared) && declared > cap) return tooBig();
    const headers = new Headers(request.headers);
    headers.set('x-client-ip', request.headers.get('CF-Connecting-IP') || 'unknown');
    let body;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      body = await readLimited(request, cap);
      if (!body) return tooBig();
      headers.delete('Transfer-Encoding');
      headers.delete('Content-Length');
    }
    const forwarded = new Request(request.url, { method: request.method, headers, body });
    return withCors(await store(env).fetch(forwarded), origin);
  },

  /** @param {unknown} _event @param {Record<string, any>} env */
  async scheduled(_event, env) {
    if (servicePaused(env)) return;
    await store(env).fetch('https://sync.internal/internal/cron');
  },
};
