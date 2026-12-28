// The sync service's whole behaviour, independent of Cloudflare: one class
// over a tiny async key-value store (a Durable Object's storage in
// production, a Map in the tests), the Worker's env, and an injected fetch and
// clock. src/index.js only routes requests into it.
//
// WHAT IT HOLDS (owner, 2026-10-01: "type kennebec and have it sync
// everything up", with the laptop off):
//   auth       {epoch, changedAt, v2?: {salt, iter, verifier}, salt?, hash?}: the
//              epoch (a change bumps it, which signs every screen out); the v2
//              verifier SHA-256(authKey) a client derives from the passphrase
//              (routes.md "Sign-in, passphrase v2"); and the BOOTSTRAP: the
//              salted HMAC of INITIAL_PASSPHRASE (`salt`, `hash`), made on first
//              use, which only the one upgrade login {passphrase, authKey} reads
//              (it stores the first verifier; the Worker never runs PBKDF2). The
//              first v2 login after that, or a v2 passphrase change, deletes it.
//              The old plain {passphrase} login is gone (owner 2026-10-16).
//   secret     the session-signing secret, made on first use
//   displayKey the church's sealing key; handed to a screen at login. The
//              check-in laptop logs in like any screen and seals with it.
//   settings   the shared settings, {rev, publishedAt, settings} (contract v6)
//   slides     the published deck, {deckRev, publishedAt, slides} (contract v5)
//   template   the "new screen" template, {savedAt, config}
//   journey    the Journey kiosk's room settings, {savedAt, settings}
//   calendar   the church calendar, {version, generatedAt, checkedAt, sourceUrl, events}
//   screens    the screen registry and each screen's own settings (screens.js)
//
// WHO MAY DO WHAT (owner's choice B): anyone holding the passphrase can read
// and change everything. So the passphrase is the one lock, and guessing it
// is ONLINE only, against limits: IP_MAX_FAILS wrong tries from one address
// lock that address out for IP_LOCK_MS, and GLOBAL_MAX_FAILS across all
// addresses in an hour lock logins for everyone for GLOBAL_LOCK_MS, but only when
// they came from at least GLOBAL_MIN_NETS different networks (an IPv4 address, an
// IPv6 /64: netOf), so one person cannot lock the church out. A screen
// already signed in never needs to log in again while it is used (sessions roll:
// SESSION_IDLE_DAYS unused ends one), so a lock only ever delays
// setting up a new one. (The old design sealed the keys under the passphrase
// on a public channel, where a short word could be guessed offline in
// seconds; that is the hole this closes.)

import { keepPickupSwitches, sanitizeSharedValues } from '../../lobby/src/lib/sharedSettings.js';
import { isVideoSlide, sanitizeSlides } from '../../lobby/src/lib/slides.js';
import { sanitizeEvents } from '../../lobby/src/lib/calendarParse.js';
import {
  normalizeSyncPassphrase,
  sanitizeJourney,
  sanitizeTemplate,
} from '../../lobby/src/lib/syncSpecs.js';
import { PBKDF2_ITER, PBKDF2_ITER_MAX, PBKDF2_ITER_MIN, authVerifier, churchNight } from '../../shared/cloud-crypto.js';
import { fromBase64, hmac, kidFor, newDisplayKey, randomBytes, safeEqual, seal, toBase64, toBase64Url } from './crypto.js';
import { DEFAULT_CALENDAR_URL, scrapeCalendar } from './calendar.js';
import { twoTimTwoOff, twoTimTwoBatchOnly, isTwoTimTwoUrl } from './twotimtwo.js';
import { Batch, mountBatch } from './batch.js';
import { DOORBELL_EVENT, REPLAYED, checkPublish, frameText, replayKey } from './live.js';
import { Recent } from './recent.js';
import { Watcher } from './watcher.js';
import { Friends } from './friends.js';
import { mountBarf } from './barf.js';
import { Screens } from './screens.js';
import { JourneyRemote, mountJourneyRemote } from './journeyRemote.js';
import { Classroom, mountClassroom } from './classroom.js';
import { Cast, mountCast, presenterGuard } from './cast.js';
import { Invites, mountInvites } from './castinvite.js';
import { Slides, mountSlides } from './slides.js';
import { buildCount } from '../../shared/castSlides.js';
import { Turn, mountTurn } from './turn.js';
import { Presentation, mountPresentation } from './presentation.js';
import { Tally, mountTally } from './tally.js';
import { Scoreboard, mountScoreboard } from './scoreboard.js';
import { Prints, mountPrints } from './prints.js';
import { ClubMail, mountClubMail } from './clubmail.js';
import { GiveShares, mountGiveShares } from './givershares.js';
import { Inactivate, mountInactivate } from './inactivate.js';
import { parseSession, sessionBody } from './session.js';
import { BadRequest, fail, json } from './http.js';
import { Registry } from './registry.js';
import { Ledger, Tags } from './ledger.js';
import { PrintQueue } from './printq.js';
import { Stations } from './stations.js';
import { Adopter } from './adopt.js';
import { YmCheckout } from './ymcheckout.js';
import { StationFeeds, mountStationFeeds } from './stationfeeds.js';
import { Shares, mountShares } from './shares.js';
import { TopUp } from './topup.js';
import { Theme, mountTheme } from './theme.js';
import { ChurchEvents, mountChurchEvents } from './churchevents.js';
import { Photos, mountPhotos } from './photos.js';
import { Wording, mountWording } from './wording.js';
import { Scripture, mountScripture } from './scripture.js';
import { Desk } from './desk.js';
import { mountCheckin } from './checkinRoutes.js';
import { History, mountHistory } from './history.js';
import { Publisher, mountPublisher } from './publisher.js';
import { TonightBook } from './tonight.js';
import { UNKNOWN_DEVICE, deviceOf } from './device.js';
import { Changes, changedSince, changedSinceRefusal, diffKeys, mountChanges } from './changes.js';
import { Switches, mountSwitches } from './switches.js';
import { Church, mountChurch } from './church.js';
import { Notices, mountNotice } from './notice.js';
import { mountOverview } from './overview.js';
import { mountHealth } from './health.js';
import { HealthCall } from './healthcall.js';
import { KeyHealth } from './keys.js';
import { mountHandbook } from './handbook.js';
import { TvPairing, mountTv } from './tv.js';
import { GrandPrix, mountGrandPrix } from './grandprix.js';
import { GpLookup, mountGpLookup } from './gplookup.js';
import { GpJobs, mountGpJobs } from './gpjobs.js';
import { GpEmails, mountGpEmails } from './gpemails.js';
import { GpReminder, mountGpReminder } from './gpreminder.js';
import { GpNotMe, mountGpNotMe } from './gpnotme.js';
import { mountPeek } from './peek.js';
import { netOf } from './netof.js';

export { json, netOf };

export const IP_MAX_FAILS = 5;
export const IP_LOCK_MS = 15 * 60 * 1000;
export const GLOBAL_MAX_FAILS = 30;
export const GLOBAL_WINDOW_MS = 60 * 60 * 1000;
export const GLOBAL_LOCK_MS = 60 * 60 * 1000;
/**
 * The global lock needs wrong tries from this many different networks within the
 * window. One address can make at most 20 tries an hour (5 per 15 minutes), so a
 * single attacker, a household or a few phones can never lock everyone out; a
 * guessing run spread over ten or more networks (what the global lock is for) still
 * does. An IPv6 /64 counts as one network, as it does for the per-address limit.
 */
export const GLOBAL_MIN_NETS = 10;
/**
 * Sessions are ROLLING (security review 2026-11-09): one not used for this many days
 * is refused (the screen asks for the passphrase again). Every use counts, written at
 * most once a day (`sess:<hash>` = {day}), so a screen, station or socket in use never
 * notices. A token from before this rule has no stamp: it is let in and stamped while
 * the rule is younger than this (`sess:since`), so nothing signed in is dropped at deploy.
 */
export const SESSION_IDLE_DAYS = 120;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Guesses being checked at once (memory only). A guess is counted the moment it
 * arrives, before any await (the body, the verifier's hash), so many wrong logins
 * fired in parallel cannot all pass the lock check before the first one is
 * recorded: one address may have at most its tries left in flight, everyone
 * together GUESSES_IN_FLIGHT_MAX.
 */
export const GUESSES_IN_FLIGHT_MAX = 20;
/** Same cap the print server keeps: every settings frame seals into 4096. */
export const SETTINGS_JSON_MAX = 3800;
/** The slide chunker's budget and count (print-server/events.js). */
export const SLIDES_CHUNK_JSON_BUDGET = 3900;
export const SLIDES_TOTAL_MAX = 12;
/** "Refresh calendar now" reads the church page at most this often (the 6-hour run is not held to it). */
const CALENDAR_MANUAL_GAP_MS = 30 * 1000;

export const BODY_MAX = 128 * 1024;   // bytes; the entry point refuses a longer Content-Length before reading


/**
 * @typedef {{ get(key: string): Promise<any>, put(key: string, value: any): Promise<void>, delete(key: string): Promise<any> }} Store
 */

/**
 * The published deck: text slides only, in the wire's shape (what the print
 * server's buildSlidesDeck produces, and what sanitizeSlidesChunk accepts).
 * @param {unknown} raw
 */
export function buildDeck(raw) {
  return sanitizeSlides(raw)
    .filter((s) => !isVideoSlide(s))
    .map((s) => {
      /** @type {Record<string, unknown>} */
      const out = {
        eyebrow: String(s.eyebrow || '').replace(/\n/g, ' '),
        text: s.text,
        theme: s.theme,
        textSize: s.textSize,
        durationSec: s.durationSec,
      };
      if (s.showFrom) out.showFrom = s.showFrom;
      if (s.showUntil) out.showUntil = s.showUntil;
      if (s.holdCheckIns === true) out.holdCheckIns = true;
      if (typeof s.id === 'string' && s.id.length <= 64) out.id = s.id;
      return out;
    });
}

const byteLength = (/** @type {unknown} */ v) => new TextEncoder().encode(JSON.stringify(v)).length;

/**
 * Greedy chunking, byte for byte the print server's buildSlidesChunks. null
 * when the deck needs more than SLIDES_TOTAL_MAX chunks.
 * @param {object[]} deck @param {number} deckRev @param {string} publishedAt
 */
export function buildSlidesChunks(deck, deckRev, publishedAt) {
  /** @type {object[][]} */
  const groups = [[]];
  let groupBytes = 0;
  for (const slide of deck) {
    const bytes = byteLength(slide) + 1;
    if (groups[groups.length - 1].length > 0 && groupBytes + bytes > SLIDES_CHUNK_JSON_BUDGET) {
      groups.push([]);
      groupBytes = 0;
    }
    groups[groups.length - 1].push(slide);
    groupBytes += bytes;
  }
  if (groups.length > SLIDES_TOTAL_MAX) return null;
  return groups.map((slides, seq) => ({ deckRev, publishedAt, seq, total: groups.length, slides }));
}

export class SyncCore {
  /**
   * @param {{ storage: Store, env: Record<string, any>, fetchFn?: typeof fetch, now?: () => number,
   *   broadcast?: (text: string) => number, closeAll?: (code: number, reason: string) => void,
   *   alarms?: { set(atMs: number): Promise<void>|void, get(): Promise<number|null>|number|null },
   *   liveScreens?: () => Set<string>, sleep?: (ms: number) => Promise<void> }} deps
   */
  constructor({ storage, env, fetchFn, now, broadcast, closeAll, alarms, liveScreens, sleep, ringStations }) {
    this.storage = storage;
    /** Guesses (logins, passphrase changes) being checked right now, per address and all together. @type {Map<string, number>} */
    this.guessing = new Map();
    this.guessingAll = 0;
    /** Each session's last-used day as stored (signature -> day), a cache. @type {Map<string, number>} */
    this.sessionDays = new Map();
    /** @type {number | null} */
    this.rollingDay = null;
    // The runtime switches (switches.js, routes.md 10.2): every module gets the
    // EFFECTIVE env (wrangler.toml's values are the defaults, a stored switch
    // overrides one), so their existing env reads need no edit.
    this.rawEnv = env || {};
    this.switches = new Switches({ storage: this.storage, rawEnv: this.rawEnv, now: now || (() => Date.now()) });
    this.env = this.switches.effectiveEnv();
    this.fetchFn = fetchFn || ((...args) => fetch(...args));
    this.now = now || (() => Date.now());
    /** Sends a frame to the print stations' sockets only (index.js). @type {(text: string) => number} */
    this.ringStations = ringStations || (() => 0);
    /** A pause between tries (barf.js's redo); a test's clock moves time instead. */
    this.sleep = sleep || ((/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms)));
    // The live channel: every screen's socket (index.js) carries everything.
    this.broadcast = broadcast || (() => 0);
    this.closeAll = closeAll || (() => {});
    // Cloud check-in (ROADMAP.md#cloud-check-in), phase 1: the read-only report watcher.
    this.watcher = new Watcher({ storage: this.storage, env: this.env, fetchFn: this.fetchFn, now: this.now, alarms, sleep });
    // ...and who brought a friend tonight (BARF Night's email; friends.js).
    this.friends = new Friends({ storage: this.storage, watcher: this.watcher, now: this.now });
    // Online check-in (ROADMAP.md#online-check-in): the night's claims, the print
    // lease queue, the registered stations, what the watcher does with the
    // report (P4) and the desk's check-in claim logic. Every module that owns
    // routes adds them to the registry with ONE line below.
    this.registry = new Registry();
    this.tags = new Tags(() => this.watcher.creds()?.password);
    this.ledger = new Ledger({ storage: this.storage, now: this.now });
    this.printq = new PrintQueue({ storage: this.storage, now: this.now });
    this.stations = new Stations({ storage: this.storage, now: this.now });
    this.adopt = new Adopter({
      ledger: this.ledger, printq: this.printq, stations: this.stations, tags: this.tags,
      secret: () => this.watcher.creds()?.password, env: this.env, now: this.now, storage: this.storage, friends: this.friends,
    });
    this.watcher.adopt = this.adopt;
    this.desk = new Desk({ watcher: this.watcher, ledger: this.ledger, printq: this.printq, stations: this.stations, tags: this.tags, now: this.now, adopt: this.adopt });
    this.desk.wake = () => this.wakeStations();
    // Who came the last two club nights (recent.js): the watcher records each report, the roster asks.
    this.recent = new Recent({ env: this.env, watcher: this.watcher, now: this.now });
    this.desk.recent = this.recent;
    this.watcher.recent = this.recent;
    // The watcher warms the desk's check-in page for the night and catches its families up.
    this.watcher.desk = this.desk;
    mountCheckin(this.registry, this);   // stations, print lease, desk (routes.md 4, 5, 6)
    this.history = new History({ storage: this.storage, env: this.env, now: this.now });
    mountHistory(this.registry, this);   // history routes, the desk's row check and hooks (routes.md 2, 3)
    // P5, the one publisher (publisher.js): tonight's book (first names + clubs, sealed under
    // the state key, purged at the end of the night), the tally / tonight / still-here frames
    // and the /v1/publish gate. The watcher feeds it each applied report, the desk its hooks.
    this.book = new TonightBook({ storage: this.storage, secret: () => this.watcher.creds()?.password, now: this.now, names: () => this.singlePublisher });
    this.publisher = new Publisher({
      storage: this.storage, book: this.book, stations: this.stations, printq: this.printq, ledger: this.ledger, tags: this.tags,
      now: this.now, enabled: () => this.singlePublisher,
      publish: (event, payload, sealed) => (sealed ? this.publishSealed(event, payload) : this.relay(event, payload)),
    });
    this.watcher.publisher = this.publisher;
    this.desk.hooks.afterCheckin.push((e) => this.publisher.deskCheckin(e));
    // A desk check-in with Brought a friend ticked: who, for the 6:30 BARF email (friends.js).
    this.desk.hooks.afterCheckin.push(async (e) => {
      if (e.friend && e.name) await this.friends.record({ name: e.name, club: e.club, clubberId: e.clubberId, friendName: e.friendName || '', friendClub: e.friendClub || '' });
    });
    this.desk.hooks.afterUndo.push((e) => this.publisher.deskUndo(e));
    this.desk.hooks.afterCheckout.push((e) => this.publisher.deskCheckout(e));
    // The roster marks who is checked out tonight, so every phone's check-out grid agrees.
    this.desk.checkedOutIds = async () => { await this.publisher.book.load(); return this.publisher.book.state().checkedOut.ids; };
    // The youth check-out (ymcheckout.js, YM_CHECKOUT): Trek and Journey checked out on
    // TwoTimTwo from 7:15 pm, from the watcher's alarm; each one comes off tonight's count.
    this.ym = new YmCheckout({ storage: this.storage, env: this.env, now: this.now, watcher: this.watcher, publisher: this.publisher });
    this.watcher.ym = this.ym;
    // What the Chrome extension fed the print server besides check-ins (stationfeeds.js): the
    // roster export and the completed books, sealed to the stations, and the meeting report's
    // counts and award slips. From the watcher's alarm, on the one read clock.
    this.feeds = new StationFeeds({ storage: this.storage, watcher: this.watcher, stations: this.stations, printq: this.printq, tags: this.tags, publisher: this.publisher, now: this.now });
    this.watcher.feeds = this.feeds;
    mountStationFeeds(this.registry, this);   // GET /v1/station/roster, books (routes.md 4)
    // Store night share balances on the labels (shares.js, routes.md 10.20): read by the feeds' turns.
    this.shares = new Shares({
      storage: this.storage, watcher: this.watcher, now: this.now, secret: () => this.watcher.creds()?.password,
      // Automatic also follows TwoTimTwo's own check-in page (owner 2026-11-22: the church calendar alone missed 11-18).
      tttSaysStore: () => {
        // Batch mode: Tuesday's check-in page said so (batch.js).
        if (this.batch && this.batch.on()) return this.batch.storeNightOnPage();
        const c = this.desk.cache; return !!c && c.night === churchNight(this.now()) && c.page && c.page.storeNight === true;
      },
    });
    this.feeds.shares = this.shares;
    // Batch mode (batch.js, TWOTIMTWO_ACCESS = "batch", owner 2026-12-12): TwoTimTwo twice a week
    // only; the desk checks in from Tuesday's copy; the 6:15 file goes to the owner by mail.
    this.batch = new Batch({ storage: this.storage, now: this.now, env: () => this.rawEnv || this.env || {}, watcher: this.watcher, core: this, log: (line) => console.warn(line) });
    this.desk.batch = this.batch;
    this.feeds.batch = this.batch;
    mountBatch(this.registry, this);   // /v1/batch/status, /v1/batch/import, /v1/store/kids, /v1/store/spend
    // The no-photo list (photos.js, routes.md 10.27): kept from the feeds' roster reads.
    this.photos = new Photos({ storage: this.storage, now: this.now, secret: () => this.watcher.creds()?.password });
    this.feeds.photos = this.photos;
    mountPhotos(this.registry, this);   // GET /v1/photos/no-photo
    this.desk.shares = this.shares;
    this.adopt.shares = this.shares;
    // Store night: every checked-in child topped up to 10 shares in TwoTimTwo itself (topup.js, routes.md 10.20).
    this.topup = new TopUp({ storage: this.storage, watcher: this.watcher, shares: this.shares, now: this.now, secret: () => this.watcher.creds()?.password });
    this.watcher.topup = this.topup;
    this.shares.topup = this.topup;
    mountShares(this.registry, this);   // GET, PUT /v1/store-night
    // Church events (churchevents.js, routes.md 10.26): the lobby's "Church events" screen.
    this.churchEvents = new ChurchEvents({ storage: this.storage, now: this.now });
    mountChurchEvents(this.registry, this);   // GET, PUT /v1/church-events
    // Backwards Night (theme.js, routes.md 10.22): the switch, the screens' answer, the name tags' flag;
    // and the Christmas tags, which follow the church events' Christmas look.
    this.theme = new Theme({ storage: this.storage, now: this.now, churchEvents: this.churchEvents });
    this.desk.theme = this.theme;
    this.adopt.theme = this.theme;
    mountTheme(this.registry, this);   // GET, PUT /v1/theme
    // Wording suggestions for the events (wording.js, routes.md 10.28): Cloudflare's free AI.
    this.wording = new Wording({ storage: this.storage, env: this.env, now: this.now, secret: () => this.watcher.creds()?.password });
    this.feeds.wording = this.wording;
    mountWording(this.registry, this);   // POST /v1/church-events/suggest
    // The ESV for Scripture by reference (owner 2026-11-29; routes.md 10.24).
    this.scripture = new Scripture({ env: () => this.env, now: this.now, fetchFn: this.fetchFn, note: (ok, status) => { if (this.keys) this.keys.note('esv', ok, status); } });
    mountScripture(this.registry, this);   // GET /v1/scripture/esv
    mountPublisher(this.registry, this);   // /v1/desk/tonight, /v1/station/extras, /v1/publisher/status (routes.md 8)
    // The screen registry (ROADMAP.md#settings-page, phase 2): its doorbells ride the live
    // channel only, for the one screen they name.
    this.screens = new Screens({
      storage: this.storage,
      now: this.now,
      liveScreens,
      ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); },
    });
    // The Journey phone remote (journeyRemote.js, routes.md 10.9): one press to every
    // Journey kiosk, and what each one shows while a phone watches. Memory only.
    this.journeyRemote = new JourneyRemote({
      screens: this.screens,
      now: this.now,
      ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); },
    });
    mountJourneyRemote(this.registry, this);   // /v1/journey/remote, /v1/journey/remote/state (routes.md 10.9)
    // The downstairs classroom's Sparks remote (classroom.js, routes.md 10.13): the shared
    // buttons, their files, what the classroom TV shows, and its report.
    this.classroom = new Classroom({
      storage: this.storage,
      now: this.now,
      fetchFn: this.fetchFn,
      ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); },
    });
    mountClassroom(this.registry, this);   // /v1/classroom/* (routes.md 10.13)
    // Cast (cast.js, routes.md 10.18): the lobby computer's AirServer-like screen, the
    // Sparks remote's engine in a second room, joined with the code on the TV.
    this.cast = new Cast({
      storage: this.storage,
      now: this.now,
      fetchFn: this.fetchFn,
      prints: () => this.prints,
      env: () => this.rawEnv || {},
      ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); },
    });
    mountCast(this.registry, this);   // /v1/cast/* (routes.md 10.18)
    // Invite a presenter (castinvite.js, routes.md 10.18): things sent ahead, outliving the room.
    this.invites = new Invites({
      storage: this.storage,
      now: this.now,
      cast: this.cast,
      ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); },
    });
    mountInvites(this.registry, this, presenterGuard(this));   // /v1/cast/invite*, /v1/cast/desk/invites*
    // Cast slides (slides.js, routes.md 10.25; KVBC Awana 12): the lobby computer's decks and
    // their pictures and videos, kept (not the room's). Read by the TV and a presenter too.
    this.slides = new Slides({
      storage: this.storage,
      now: this.now,
      ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); },
      // A deleted deck's slides leave the Cast plan.
      onDeleted: (id) => this.cast.planWithoutDeck(id),
      // A saved deck with a slide on the TV: its build count follows (KVBC Awana 12.1).
      onSaved: (deck) => this.cast.engine.deckSaved(deck.id, (slideId) => {
        const slide = deck.slides.find((/** @type {any} */ x) => x.id === slideId);
        return slide ? buildCount(slide) : null;
      }),
    });
    // A Cast slide going up: its build steps, from the deck as stored (12.1).
    // The counts are kept in the deck's index line on save (slides.js slideBuilds): no deck parse.
    this.cast.engine.slideBuilds = (deckId, slideId) => this.slides.slideBuilds(deckId, slideId);
    mountSlides(this.registry, this, presenterGuard(this));   // /v1/cast/desk/slides*, /v1/cast/screen/slides/*, /v1/cast/slides/*
    // The screen share's relay (turn.js, routes.md 10.18): STUN always, Cloudflare TURN
    // credentials when its secrets are set, capped inside the free allowance.
    this.turn = new Turn({ storage: this.storage, now: this.now, env: () => this.rawEnv || {}, fetchFn: this.fetchFn });
    // A share that ends (or is replaced) has its relay credentials revoked at once (turn.js).
    this.classroom.onShareEnd = (id) => { this.turn.revoke(id).catch(() => {}); };
    this.cast.engine.onShareEnd = (id) => { this.turn.revoke(id).catch(() => {}); };
    mountTurn(this.registry, this);   // /v1/cast/ice, /v1/cast/screen/ice, /v1/classroom/ice
    // The presentation (presentation.js, routes.md 10.14): the sealed congregation deck the
    // weekly AwanaReports job sends, and the slide every presentation screen shows.
    this.presentation = new Presentation({
      storage: this.storage,
      now: this.now,
      env: () => this.rawEnv || {},
      historyKid: async () => (await this.storage.get('history:pub'))?.kid || null,
      ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); },
    });
    mountPresentation(this.registry, this);   // /v1/presentation/* (routes.md 10.14)
    // The poster contest vote tally (tally.js, routes.md 10.15): six shared counts.
    this.tally = new Tally({ storage: this.storage, now: this.now, ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); } });
    mountTally(this.registry, this);   // /v1/tally (routes.md 10.15)
    // The game time scoreboard (scoreboard.js, routes.md 10.17): four teams per club, a shared stopwatch.
    this.scoreboard = new Scoreboard({ storage: this.storage, now: this.now, ring: (payload) => { this.broadcast(frameText(DOORBELL_EVENT, payload)); } });
    mountScoreboard(this.registry, this);   // /v1/scoreboard (routes.md 10.17)
    // Print from the letterhead page (prints.js, routes.md 10.16): a PDF or the
    // handbook sheets, started as a GitHub Actions job (PRINT_DISPATCH_TOKEN).
    // The keys the service runs on and whether each still works (keys.js): the places that
    // use one tell it what the other side answered; a key that stops working is mailed once.
    this.keys = new KeyHealth({
      storage: this.storage, now: this.now, env: () => this.rawEnv || {}, log: (line) => console.warn(line),
      tell: (subject, text) => this.clubMail.tell({ name: 'Awana', replyTo: this.clubMail.from() }, subject, text),
    });
    this.prints = new Prints({ storage: this.storage, now: this.now, env: () => this.rawEnv || {}, fetchFn: this.fetchFn, keys: this.keys });
    // The Wednesday health check, started on time from the alarm (healthcall.js).
    this.healthCall = new HealthCall({
      storage: this.storage, now: this.now, clubToday: () => this.watcher.clubToday(),
      // Batch mode (owner 2026-12-12): no live TwoTimTwo reading to check, so no health check job.
      configured: () => this.prints.configured() && !(this.batch && this.batch.on()),
      dispatch: (wf, inputs, opts) => this.prints.dispatch(wf, inputs, opts),
    });
    mountPrints(this.registry, this);   // /v1/prints/* (routes.md 10.16)
    // Club email (clubmail.js, routes.md 10.19): a director emails their club's parents
    // from the Awana mailbox (Microsoft Graph; MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET).
    this.clubMail = new ClubMail({
      storage: this.storage, now: this.now, env: () => this.rawEnv || {}, fetchFn: this.fetchFn,
      client: () => this.watcher.clientFor(), log: (line) => console.warn(line), keys: this.keys,
      alarms: () => this.watcher.alarms,   // send later: its steps run from the alarm (clubMail.tick)
    });
    mountClubMail(this.registry, this);   // /v1/mail/* (routes.md 10.19)
    this.clubMail.batch = () => this.batch;   // batch mode: the parents' addresses from Tuesday's batch
    // Hand out shares (givershares.js, routes.md 10.23): the owner's page, TwoTimTwo's Special Share Awards.
    this.giveShares = new GiveShares({ storage: this.storage, now: this.now, secret: () => this.watcher.creds()?.password, client: () => this.watcher.clientFor() });
    mountGiveShares(this.registry, this);   // GET /v1/shares/tonight, POST /v1/shares/give
    // Inactivate children who have not come (inactivate.js, routes.md 10.37): the owner's list, no TwoTimTwo request.
    this.inactivate = new Inactivate({ batch: this.batch, recent: () => this.recent, now: this.now });
    mountInactivate(this.registry, this);
    // The change log (changes.js, routes.md 10.5): every write path below logs who
    // (device.js), when, which keys, before and after; a module that owns an
    // undoable kind adds its undoer to `undoers`.
    /** @type {Record<string, (u: { entry: any, before: any, device: any, undoOf: number }) => Promise<any>>} */
    this.undoers = {};
    this.changes = new Changes({ storage: this.storage, now: this.now, enabled: () => String(this.env.CHANGE_LOG || 'on').trim().toLowerCase() !== 'off' });
    mountChanges(this.registry, this);   // /v1/changes, /v1/changes/:seq/undo (routes.md 10.5)
    this.undoers.shared = (u) => this.undoShared(u);
    this.undoers.screen = (u) => this.undoScreen(u);
    this.undoers['screen-name'] = (u) => this.undoScreenName(u);
    mountSwitches(this.registry, this);   // /v1/switches (routes.md 10.2)
    this.church = new Church({ storage: this.storage, now: this.now });
    mountChurch(this.registry, this);   // /v1/church/settings (routes.md 10.3)
    this.notices = new Notices({ storage: this.storage, now: this.now });
    mountNotice(this.registry, this);   // /v1/notice (routes.md 10.4)
    mountOverview(this.registry, this);   // /v1/tonight/overview (routes.md 10.6)
    mountHealth(this.registry, this);   // /v1/health/checkin: is check-in ready tonight, no passphrase (routes.md 10.10)
    mountBarf(this.registry, this);   // /v1/desk/barf, /v1/desk/barf-late: a late BARF friend (routes.md 5.1)
    mountPeek(this.registry, this);   // GET /v1/twotimtwo/shape: a share page's form, look only (routes.md 10.21)
    mountHandbook(this.registry, this);   // /v1/print/handbook-form: the handbook page's form, a setup aid (routes.md 10.11)
    // Send to a TV (tv.js, routes.md 10.29): a TV paired with a code a signed-in phone types. Memory only.
    this.tv = new TvPairing({ now: this.now });
    mountTv(this.registry, this);   // /v1/tv/pair, /v1/tv/approve, /v1/tv/collect
    // The Grand Prix sign-up (grandprix.js, routes.md 10.30): sealed in the parent's browser; the
    // confirmation email goes through the club email's Microsoft app.
    this.grandPrix = new GrandPrix({ storage: this.storage, now: this.now, mail: () => this.clubMail, log: (line) => console.warn(line) });
    mountGrandPrix(this.registry, this);   // /v1/grandprix, /v1/grandprix/signups/*, /v1/grandprix/admin|season|key|clear
    // The Grand Prix sibling suggestions (gplookup.js, routes.md 10.31): an index built from the
    // roster reads the feeds already make, sealed by name; masks only in the answer.
    this.gpLookup = new GpLookup({ storage: this.storage, now: this.now, mail: () => this.clubMail, grandPrix: () => this.grandPrix, log: (line) => console.warn(line),
      wantRoster: () => this.feeds.want('roster'), batchOn: () => !!(this.batch && this.batch.on()) });
    this.feeds.gpLookup = this.gpLookup;
    mountGpLookup(this.registry, this);   // POST /v1/grandprix/lookup, /lookup/confirm, GET /lookup/status
    // New family emails (gpemails.js, routes.md 10.34): a typed email not on the matched family's
    // record waits for a leader's OK; only then (TWOTIMTWO_WRITES) is it added in TwoTimTwo.
    this.gpEmails = new GpEmails({ storage: this.storage, now: this.now, env: () => this.rawEnv || {}, grandPrix: () => this.grandPrix,
      client: () => this.watcher.clientFor(), logChange: (fields, request) => this.logChange(request, {}, fields), log: (line) => console.warn(line) });
    this.gpLookup.onSignup = (s) => this.gpEmails.note(s);
    this.grandPrix.emails = this.gpEmails;
    mountGpEmails(this.registry, this);   // /v1/grandprix/new-emails, /new-emails/:id/add|done|dismiss
    // The Grand Prix print and sheet jobs (gpjobs.js, routes.md 10.33): the copier stack, Drive and the spreadsheet.
    this.gpJobs = new GpJobs({ storage: this.storage, now: this.now, prints: () => this.prints, grandPrix: () => this.grandPrix, lookup: () => this.gpLookup, log: (line) => console.warn(line) });
    this.grandPrix.jobs = this.gpJobs;
    mountGpJobs(this.registry, this);   // /v1/grandprix/jobs/*
    // The build-day reminder (gpreminder.js, routes.md 10.32): addresses sealed until it goes, from the alarm.
    this.gpReminder = new GpReminder({ storage: this.storage, now: this.now, mail: () => this.clubMail, grandPrix: () => this.grandPrix, alarms: () => this.watcher.alarms, log: (line) => console.warn(line) });
    this.grandPrix.reminders = this.gpReminder;
    mountGpReminder(this.registry, this);   // GET /v1/grandprix/reminders, POST /v1/grandprix/reminders/test
    // "This wasn't me" (gpnotme.js, routes.md 10.35): the confirmation's cancel link, the blocked
    // and already-signed-up families the lookup leaves unfilled.
    this.gpNotMe = new GpNotMe({ storage: this.storage, now: this.now, mail: () => this.clubMail, grandPrix: () => this.grandPrix, env: () => this.rawEnv || {}, log: (line) => console.warn(line) });
    this.grandPrix.notMe = this.gpNotMe;
    mountGpNotMe(this.registry, this);   // POST /v1/grandprix/not-me, GET /v1/grandprix/blocked, POST /blocked/:id/unblock
  }

  /**
   * Who sent this request, for the change log (device.js). Never throws.
   * @param {Request} request @returns {Promise<import('./device.js').Device>}
   */
  async deviceOf(request) {
    try {
      return await deviceOf(request, {
        station: async (id) => { await this.stations.load(); return this.stations.get(id); },
        screen: async (id) => Screens.pick(await this.screens.index(), id),
      });
    } catch (err) {
      console.error('[changes] could not tell the device', err);
      return { ...UNKNOWN_DEVICE };
    }
  }

  /**
   * Log a change made by this request (or by `by.device` for an undo). Never
   * throws and never fails the write it describes.
   * @param {Request|null} request @param {{ device?: any, undoOf?: number }} by @param {Record<string, any>} fields
   * @returns {Promise<number|null>}
   */
  async logChange(request, by, fields) {
    try {
      const device = by.device || (request ? await this.deviceOf(request) : { ...UNKNOWN_DEVICE });
      return await this.changes.log(/** @type {any} */ ({ ...fields, device, ...(by.undoOf ? { undoOf: by.undoOf } : {}) }));
    } catch (err) {
      console.error('[changes] could not log a change', err);
      return null;
    }
  }

  /** The Durable Object's alarm: the watcher's 5 s read (it sets the next one). */
  async alarm() {
    await this.switches.load();   // stored switches before anything reads env (a restart reloads them here)
    // An outbox waiting for D1 drains with nobody asking (cheap: nothing without HISTORY_DB).
    await this.history.flush().catch((err) => console.error('[history] flush failed', err));
    const r = await this.watcher.tick();
    // Batch mode: the weekly batches and the stations' seals (batch.js; never throws).
    await this.batch.tick();
    await this.wakeStations();   // a TwoTimTwo-page check-in the tick queued
    await this.healthCall.tick();   // 5:12, 5:47 and 6:15 pm on a club night: start the health check job (never throws, waits at most 8 s)
    // Club email's "send later" (clubmail.js): one step of a message whose time has come,
    // then the alarm pulled earlier if one is still waiting (after the watcher set its own).
    await this.clubMail.tick();
    await this.clubMail.arm().catch((err) => console.error('[mail] could not set the alarm', err));
    await this.gpReminder.tick();   // the Grand Prix build-day reminders, from their time (never throws)
    await this.gpReminder.arm();
    await this.gpJobs.tick();   // a Drive purge due again after a failed start (gpjobs.js; never throws)
    return r;
  }

  /**
   * The wake-up call (owner 2026-10-15: "add the instant wake-up call"): when a
   * station could lease a label now, ring the stations' sockets so they ask at
   * once rather than at their next poll (5 s idle). The poll stays the fallback.
   * Counts only: nothing is read from TwoTimTwo, nothing named. Never throws.
   */
  async wakeStations() {
    try {
      await Promise.all([this.printq.load(), this.ledger.load()]);
      if (this.printq.readyCount((night, tag) => this.ledger.peek(night, tag)) > 0) {
        return this.ringStations(frameText(DOORBELL_EVENT, { what: 'print' }));
      }
    } catch (err) { console.error('[print] wake-up call failed', err); }
    return 0;
  }

  /** Send a frame to every live screen, and keep it for late joiners. */
  async relay(event, payload) {
    const text = frameText(event, payload);
    if (REPLAYED.includes(event)) await this.storage.put(replayKey(event), text);
    if (event === 'slides') {
      // The newest chunks (sealed, so their deck is unreadable here): enough
      // for the largest deck. A joiner's assembler keeps only the newest
      // complete deck, by its own strictly-newer rule, so stale chunks in
      // the buffer are harmless.
      const prev = (await this.storage.get('live:slides')) || { chunks: [] };
      await this.storage.put('live:slides', { chunks: [...prev.chunks, text].slice(-SLIDES_TOTAL_MAX) });
    }
    return this.broadcast(text);
  }

  /** What a screen is handed the moment it connects. */
  async replayFrames() {
    const out = [];
    for (const event of REPLAYED) {
      let text = await this.storage.get(replayKey(event));
      // The owner's notice (notice.js) with the seconds it has left; never an expired one.
      if (event === 'notice') text = await this.notices.replay(text);
      if (typeof text === 'string') out.push(text);
    }
    const slides = await this.storage.get('live:slides');
    if (slides?.chunks) out.push(...slides.chunks);
    return out;
  }

  /** Is this token a current session? (The socket upgrade cannot send headers.) @param {string} token */
  async sessionValid(token) {
    return this.authorized(new Request('https://sync.internal/', { headers: { Authorization: `Bearer ${token}` } }));
  }

  // ── storage helpers ────────────────────────────────────────────────────────

  async secret() {
    let s = await this.storage.get('secret');
    if (!s) {
      s = toBase64(randomBytes(32));
      await this.storage.put('secret', s);
    }
    return s;
  }

  async displayKey() {
    let k = await this.storage.get('displayKey');
    if (!k) {
      k = newDisplayKey();
      await this.storage.put('displayKey', k);
    }
    return k;
  }

  /** A stamp strictly after `prev`, so two quick changes still order. @param {string|undefined} prev */
  stampAfter(prev) {
    const p = prev ? Date.parse(prev) : 0;
    return new Date(Math.max(this.now(), (Number.isFinite(p) ? p : 0) + 1)).toISOString();
  }

  // ── passphrase + sessions ──────────────────────────────────────────────────

  /** @param {string} normalized @param {string} saltB64 */
  async hashPassphrase(normalized, saltB64) {
    return toBase64(await hmac(fromBase64(saltB64) || new Uint8Array(0), normalized));
  }

  /**
   * The stored auth, made from INITIAL_PASSPHRASE (a Worker secret, set once at
   * deploy) the first time anything asks; after that only storage counts, so a
   * later change survives redeploys. Null when there is neither.
   * @returns {Promise<any|null>}
   */
  async ensureAuth() {
    let auth = await this.storage.get('auth');
    if (!auth) {
      const initial = normalizeSyncPassphrase(this.env.INITIAL_PASSPHRASE);
      if (!initial) return null;
      const salt = toBase64(randomBytes(16));
      auth = { salt, hash: await this.hashPassphrase(initial, salt), epoch: 1, changedAt: new Date(this.now()).toISOString() };
      await this.storage.put('auth', auth);
    }
    return auth;
  }

  /**
   * Is this the passphrase, by the bootstrap verifier (HMAC(salt, passphrase))?
   * Used only while no v2 verifier is stored: by the one upgrade login of the
   * first v2 client, and by a passphrase change from a session made before it.
   * @param {unknown} raw
   * @returns {Promise<'ok'|'wrong'|'not-configured'>}
   */
  async checkPassphrase(raw) {
    const typed = normalizeSyncPassphrase(raw);
    const auth = await this.ensureAuth();
    if (!auth) return 'not-configured';
    if (!typed || !auth.hash || !auth.salt) return 'wrong';
    return safeEqual(await this.hashPassphrase(typed, auth.salt), auth.hash) ? 'ok' : 'wrong';
  }

  /** For the owner (GET /v1/cloud/status): is the v2 verifier stored, and is the bootstrap hash still kept (it goes at the next v2 login). */
  async authStatus() {
    const auth = await this.storage.get('auth');
    return { v2: !!(auth && auth.v2 && auth.v2.verifier), bootstrap: !!(auth && auth.hash) };
  }

  /** An authKey field: 32 bytes of standard base64, or null. @param {unknown} v */
  cleanAuthKey(v) {
    if (typeof v !== 'string') return null;
    const bytes = fromBase64(v.trim());
    return bytes && bytes.length === 32 ? v.trim() : null;
  }

  /**
   * GET /v1/auth/params: the PBKDF2 salt and count a client derives `authKey`
   * from. The salt is made (and stored) on the first ask, before any verifier
   * exists. `upgrade` is true while no v2 verifier is stored: the first client
   * to sign in then sends {passphrase, authKey} once. `legacy` is true while the
   * bootstrap hash is still kept (the name is the wire's, read by every client).
   */
  async authParams() {
    const auth = await this.ensureAuth();
    if (!auth) return fail('The sync service has no passphrase yet. Finish its setup first.', 503);
    if (!auth.v2) {
      auth.v2 = { salt: toBase64(randomBytes(16)), iter: PBKDF2_ITER, verifier: null };
      await this.storage.put('auth', auth);
    }
    return json({ v: 2, salt: auth.v2.salt, iter: auth.v2.iter, legacy: !!auth.hash, upgrade: !auth.v2.verifier });
  }

  /** @param {number} epoch */
  async mintSession(epoch) {
    const body = sessionBody(epoch, this.now());
    const sig = toBase64Url(await hmac(fromBase64(await this.secret()) || new Uint8Array(0), body));
    await this.stampSession(sig, Math.floor(this.now() / DAY_MS));
    return `${body}.${sig}`;
  }

  /** Where a session's last-used day is kept: a hash of its signature, never the token. @param {string} sig */
  async sessionKey(sig) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sig)));
    return `sess:${[...d.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  }

  /** @param {string} sig @param {number} day */
  async stampSession(sig, day) {
    await this.storage.put(await this.sessionKey(sig), { day });
    this.sessionDays.set(sig, day);
    while (this.sessionDays.size > 500) this.sessionDays.delete(/** @type {string} */ (this.sessionDays.keys().next().value));
  }

  /** The day the rolling rule started here (written once). */
  async rollingSince() {
    if (this.rollingDay == null) {
      const d = await this.storage.get('sess:since');
      if (Number.isInteger(d?.day)) this.rollingDay = d.day;
      else {
        this.rollingDay = Math.floor(this.now() / DAY_MS);
        await this.storage.put('sess:since', { day: this.rollingDay });
      }
    }
    return this.rollingDay;
  }

  /** A genuine session still in use (rolling, SESSION_IDLE_DAYS); stamps today. @param {string} sig */
  async sessionFresh(sig) {
    const today = Math.floor(this.now() / DAY_MS);
    let last = this.sessionDays.get(sig);
    if (last === undefined) {
      const rec = await this.storage.get(await this.sessionKey(sig));
      if (Number.isInteger(rec?.day)) last = rec.day;
    }
    if (last === undefined) {
      if (today - (await this.rollingSince()) > SESSION_IDLE_DAYS) return false;
    } else if (today - last > SESSION_IDLE_DAYS) return false;
    if (last !== today) await this.stampSession(sig, today);
    return true;
  }

  /** Forget last-used stamps past the idle limit (the scheduled run). */
  async pruneSessions() {
    if (!this.storage.list) return 0;
    const today = Math.floor(this.now() / DAY_MS);
    let dropped = 0;
    for (const [key, v] of await this.storage.list({ prefix: 'sess:', limit: 1000 })) {
      if (key === 'sess:since' || !Number.isInteger(v?.day) || today - v.day <= SESSION_IDLE_DAYS) continue;
      await this.storage.delete(key);
      dropped += 1;
    }
    for (const [sig, day] of this.sessionDays) if (today - day > SESSION_IDLE_DAYS) this.sessionDays.delete(sig);
    return dropped;
  }

  /** The session token read by session.js parseSession (the one parser). @param {Request} request @returns {Promise<boolean>} */
  async authorized(request) {
    const session = parseSession(request);
    if (!session) return false;
    const auth = await this.storage.get('auth');
    if (!auth || session.epoch !== auth.epoch) return false;
    const expect = toBase64Url(await hmac(fromBase64(await this.secret()) || new Uint8Array(0), session.signed));
    if (!safeEqual(expect, session.sig)) return false;
    return this.sessionFresh(session.sig);
  }

  /**
   * @param {string} ip @param {number} [pending] guesses from this address in flight, this one included
   * @returns {Promise<number>} ms until this address may try again, 0 if now
   */
  async lockedFor(ip, pending = 0) {
    const t = this.now();
    const all = await this.storage.get('fails:all');
    if (all && all.until > t) return all.until - t;
    const mine = await this.storage.get(`fails:${ip}`);
    if (mine && mine.until > t) return mine.until - t;
    // The tries recorded plus those still being checked must stay within the limit.
    const fresh = !mine || (mine.until && mine.until <= t) || t - mine.first > IP_LOCK_MS;
    if ((fresh ? 0 : mine.count) + pending > IP_MAX_FAILS) return 1000;
    return 0;
  }

  /** @param {string} ip @returns {Promise<number>} tries this address has left */
  async noteFailure(ip) {
    const t = this.now();
    const key = `fails:${ip}`;
    const prev = await this.storage.get(key);
    const fresh = !prev || (prev.until && prev.until <= t) || t - prev.first > IP_LOCK_MS;
    const mine = fresh ? { count: 1, first: t, until: 0 } : { ...prev, count: prev.count + 1 };
    if (mine.count >= IP_MAX_FAILS) mine.until = t + IP_LOCK_MS;
    await this.storage.put(key, mine);

    const prevAll = await this.storage.get('fails:all');
    const allFresh = !prevAll || t - prevAll.first > GLOBAL_WINDOW_MS || (prevAll.until && prevAll.until <= t);
    const all = allFresh ? { count: 1, first: t, until: 0, nets: [] } : { ...prevAll, count: prevAll.count + 1, nets: Array.isArray(prevAll.nets) ? prevAll.nets : [] };
    // Which networks the window's wrong tries came from (only as many as the rule needs).
    const net = netOf(ip);
    if (!all.nets.includes(net) && all.nets.length < GLOBAL_MIN_NETS) all.nets = [...all.nets, net];
    if (all.count >= GLOBAL_MAX_FAILS && all.nets.length >= GLOBAL_MIN_NETS) all.until = t + GLOBAL_LOCK_MS;
    await this.storage.put('fails:all', all);
    return Math.max(0, IP_MAX_FAILS - mine.count);
  }

  /**
   * Forget guess counters whose window and lock are long over, so a scan from
   * many addresses cannot leave a key behind for each one for ever. Run by the
   * scheduled run; a Store without list() (tests) has nothing to prune.
   */
  async pruneFails() {
    if (!this.storage.list) return 0;
    const t = this.now();
    const keep = Math.max(IP_LOCK_MS, GLOBAL_WINDOW_MS, GLOBAL_LOCK_MS);
    let dropped = 0;
    for (const [key, v] of await this.storage.list({ prefix: 'fails:', limit: 1000 })) {
      if (v && v.until > t) continue;
      if (v && typeof v.first === 'number' && t - v.first <= keep) continue;
      await this.storage.delete(key);
      dropped += 1;
    }
    return dropped;
  }

  /** @param {string} ip @param {number} [pending] */
  async lockout(ip, pending = 0) {
    const ms = await this.lockedFor(ip, pending);
    if (!ms) return null;
    return fail('Too many wrong tries. Wait a little, then try again.', 429, { retryAfterSec: Math.ceil(ms / 1000) });
  }

  /**
   * Runs one guess (a login, a passphrase change) holding a slot taken SYNCHRONOUSLY
   * before anything is awaited, then checks the lock counting every guess still in
   * flight; the slot is let go when the guess is answered (its failure, if any, is
   * recorded by then).
   * @param {string} ip @param {() => Promise<Response>} fn
   */
  async guess(ip, fn) {
    const mine = this.guessing.get(ip) || 0;
    if (mine >= IP_MAX_FAILS || this.guessingAll >= GUESSES_IN_FLIGHT_MAX) {
      return fail('Too many tries at once. Wait a little, then try again.', 429, { retryAfterSec: 1 });
    }
    this.guessing.set(ip, mine + 1);
    this.guessingAll += 1;
    try {
      const locked = await this.lockout(ip, this.guessing.get(ip) || 1);
      if (locked) return locked;
      return await fn();
    } finally {
      const n = (this.guessing.get(ip) || 1) - 1;
      if (n > 0) this.guessing.set(ip, n); else this.guessing.delete(ip);
      this.guessingAll = Math.max(0, this.guessingAll - 1);
    }
  }

  // ── the state screens fetch ────────────────────────────────────────────────

  async state() {
    const [settings, slides, template, journey, calendar, key] = await Promise.all([
      this.storage.get('settings'), this.storage.get('slides'), this.storage.get('template'),
      this.storage.get('journey'), this.storage.get('calendar'), this.storage.get('displayKey'),
    ]);
    return {
      settings: settings || null,
      slides: slides || null,
      template: template || null,
      journey: journey || null,
      calendar: calendar || null,
      kid: key ? await kidFor(fromBase64(key) || new Uint8Array(0)) : null,
    };
  }

  /** @param {string} event @param {unknown} payload */
  async publishSealed(event, payload) {
    const envelope = await seal(await this.displayKey(), event, payload);
    if (!envelope) return { ok: false, error: 'cannot-seal' };
    await this.relay(event, envelope);
    return { ok: true };
  }

  /** @param {'calendar'|'journey'|'template'} what @param {string} at */
  async ring(what, at) {
    this.broadcast(frameText(DOORBELL_EVENT, { what, at }));
  }

  // ── routes ─────────────────────────────────────────────────────────────────

  /**
   * @param {Request} request
   * @param {string} [ip] the caller's address (CF-Connecting-IP)
   * @returns {Promise<Response>}
   */
  async handle(request, ip = 'unknown') {
    const res = await this.handleRoute(request, ip);
    // A desk action or a reprint may have queued a label: the wake-up call.
    if (request.method === 'POST' && res.status === 200 && /^\/v1\/(desk\/|print\/reprint$|cloud\/)/.test(new URL(request.url).pathname)) await this.wakeStations();
    return res;
  }

  /** @param {Request} request @param {string} ip */
  async handleRoute(request, ip = 'unknown') {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    try {
      await this.switches.load();   // stored switches before anything reads env (memoized)
      switch (route) {
        case 'GET /v1/health':
          return json({ ok: true });
        case 'POST /v1/login':
          return await this.login(request, ip);
        case 'GET /v1/auth/params':
          return await this.authParams();
        case 'GET /v1/calendar':
          return await this.getCalendar();
        // The scheduled email's read-only link: one night's report, no session.
        case 'GET /v1/cloud/friends-report': {
          const report = await this.friends.reportByLink(url.searchParams.get('token'));
          return report ? json(report) : fail('That link has expired or is not right.', 404);
        }
        default:
          break;
      }
      if (url.pathname === '/v1/screens' || url.pathname.startsWith('/v1/screens/')) return await this.screenRoute(request, url);
      const hit = this.registry.match(request.method, url.pathname);
      if (hit) return await this.runRoute(hit, request, url, ip);
      const known = new Set([
        'GET /v1/state', 'PUT /v1/settings', 'PUT /v1/slides', 'PUT /v1/template',
        'GET /v1/journey', 'PUT /v1/journey', 'POST /v1/calendar/refresh', 'POST /v1/passphrase', 'POST /v1/publish',
        'GET /v1/cloud/status', 'POST /v1/cloud/read-now',
        'POST /v1/cloud/friend', 'GET /v1/cloud/friends', 'POST /v1/cloud/friends-link', 'POST /v1/cloud/barf-bags',
      ]);
      if (!known.has(route)) return fail('Not found.', 404);
      if (!(await this.authorized(request))) {
        return fail('This screen is signed out. Type the passphrase again.', 401, { reason: 'signed-out' });
      }
      switch (route) {
        case 'GET /v1/state': return json(await this.state());
        case 'PUT /v1/settings': return await this.putSettings(request);
        case 'PUT /v1/slides': return await this.putSlides(request);
        case 'PUT /v1/template': return await this.putTemplate(request);
        // The Journey room settings alone (/settings → Journey), without the deck /v1/state carries.
        case 'GET /v1/journey': return json({ journey: (await this.storage.get('journey')) || null });
        case 'PUT /v1/journey': return await this.putJourney(request);
        case 'POST /v1/calendar/refresh': return await this.refreshCalendar({ minGapMs: CALENDAR_MANUAL_GAP_MS });
        case 'POST /v1/passphrase': return await this.changePassphrase(request, ip);
        case 'POST /v1/publish': return await this.livePublish(request);
        // Cloud check-in, phase 1: counts and codes only, never a name or an id.
        case 'GET /v1/cloud/status':
          await this.watcher.arm();
          return json({ ...(await this.watcher.status()), ymCheckout: await this.ym.statusView(), stationFeeds: await this.feeds.statusView(), auth: await this.authStatus() });
        // Who brought a friend (friends.js): recorded by the laptop, read by a
        // signed-in screen, and one read-only link for the scheduled email.
        case 'POST /v1/cloud/friend': {
          const r = await this.friends.record(await this.body(request));
          return r.ok ? json({ ok: true }) : fail(r.error, r.status);
        }
        case 'GET /v1/cloud/friends': return json(await this.friends.report(url.searchParams.get('date')));
        case 'POST /v1/cloud/friends-link': return json(await this.friends.makeLink((await this.body(request)).date));
        // BARF Bag labels: tonight's names to this signed-in page ({list: true}),
        // which seals them to the print stations itself (lobby toolJobs.js), the
        // same path as every name tag (owner 2026-10-14). Nothing is queued here:
        // the laptop relay that once printed the old form is gone, so a request
        // without {list: true} is refused rather than queued for nobody.
        case 'POST /v1/cloud/barf-bags': {
          const asked = await this.body(request);
          if (asked.list !== true) {
            return fail('BARF Bag labels are listed for this page to send to the print stations: ask with {list: true}. Reload the page if it is older than the service.', 400, { reason: 'list-only' });
          }
          const bags = await this.friends.bagNames(asked.date);
          if (!bags.names.length) return json({ ok: false, reason: 'none', ...bags, names: undefined, bags: undefined });
          return json({ ok: true, listed: true, names: bags.names, bags: bags.bags, labels: bags.names.length, kids: bags.kids, friends: bags.friends, unnamed: bags.unnamed, date: bags.date });
        }
        case 'POST /v1/cloud/read-now': {
          // {test: true} is the Settings button: the most recent club night.
          const body = await this.body(request);
          return json(body.test === true ? await this.watcher.testRead() : await this.watcher.readNow());
        }
        default: return fail('Not found.', 404);
      }
    } catch (err) {
      if (err instanceof BadRequest) return fail(err.message, 400);
      console.error('[sync] unexpected error', err);
      return fail('Something went wrong on the sync service.', 500);
    }
  }

  /**
   * A registry route (registry.js): check its auth level, then run it.
   * `station` is a session plus X-Station naming a registered station (no
   * pairing step: any computer with the passphrase may register one).
   * @param {{ route: import('./registry.js').Registry['routes'][number], params: Record<string, string> }} hit
   * @param {Request} request @param {URL} url @param {string} ip
   */
  async runRoute(hit, request, url, ip) {
    const { route, params } = hit;
    if (route.auth !== 'public' && !(await this.authorized(request))) {
      return fail('This screen is signed out. Type the passphrase again.', 401, { reason: 'signed-out' });
    }
    let stationId = null;
    if (route.auth === 'station') {
      stationId = request.headers.get('X-Station') || '';
      await this.stations.load();
      if (!this.stations.get(stationId)) return fail('That station is not registered.', 403, { reason: 'unknown-station' });
      await this.stations.touch(stationId);
    }
    return route.handler({ core: this, request, url, params, ip, stationId, body: (max) => this.body(request, max) });
  }

  /**
   * The screen registry's routes (screens.js), all behind a session:
   *   GET    /v1/screens                  every screen
   *   POST   /v1/screens/hello            {id, kind, name?, pendingRoleChange?, status?}
   *   POST   /v1/screens/now              {id, now?}  a Journey kiosk's phone-remote poll (routes.md 10.9)
   *   GET    /v1/screens/<id>/settings    {screen, settings}
   *   PUT    /v1/screens/<id>/settings    {settings}
   *   PUT    /v1/screens/<id>/name        {name}
   *   POST   /v1/screens/<id>/action      {action, data?}
   *   GET    /v1/screens/<id>/log         {at, lines}  a computer's display log tail (routes.md 10.7a)
   *   PUT    /v1/screens/<id>/log         {lines}      sent by that computer
   *   DELETE /v1/screens/<id>
   * @param {Request} request @param {URL} url
   */
  async screenRoute(request, url) {
    const m = /^\/v1\/screens(?:\/([^/]+)(?:\/(settings|name|action|log))?)?$/.exec(url.pathname);
    if (!m) return fail('Not found.', 404);
    const [, id = '', part = ''] = m;
    // 'hello' and 'now' are never ids (an id is 16 to 64 characters).
    const route = !id ? `${request.method} list` : (id === 'hello' || id === 'now') && !part ? `${request.method} ${id}` : `${request.method} ${part}`;
    const known = ['GET list', 'POST hello', 'POST now', 'GET settings', 'PUT settings', 'PUT name', 'POST action', 'GET log', 'PUT log', 'DELETE '];
    if (!known.includes(route)) return fail('Not found.', 404);
    if (!(await this.authorized(request))) {
      return fail('This screen is signed out. Type the passphrase again.', 401, { reason: 'signed-out' });
    }
    let res;
    switch (route) {
      case 'GET list': res = await this.screens.list(); break;
      case 'POST hello': {
        const body = await this.body(request);
        res = await this.screens.hello(body);
        // A Journey kiosk's hello also hands over its phone-remote presses and whether a phone watches.
        if (res.ok && body.kind === 'journey') res = { ok: true, body: { ...res.body, ...this.journeyRemote.helloExtras(body.id) } };
        break;
      }
      case 'POST now': res = await this.journeyRemote.kioskPoll(await this.body(request)); break;
      case 'GET settings': res = await this.screens.get(id); break;
      case 'PUT settings': res = await this.screenSettings(id, await this.body(request), request, {}); break;
      case 'PUT name': res = await this.screenRename(id, await this.body(request), request, {}); break;
      case 'POST action': res = await this.screens.act(id, await this.body(request)); break;
      case 'GET log': res = await this.screens.getLog(id); break;
      case 'PUT log': res = await this.screens.putLog(id, await this.body(request)); break;
      default:
        res = await this.screens.forget(id);
        this.journeyRemote.forget(id);
        if (res.ok && /** @type {any} */ (res.body).forgotten) await this.logChange(request, {}, { what: 'screen-forget', target: id, keys: [], undoable: false });
    }
    return res.ok ? json(res.body) : fail(res.error, res.status);
  }

  /**
   * A screen's own settings, logged (which keys, before and after; no change, no
   * entry). The one path a PUT and an Undo take.
   * @param {string} id @param {any} body @param {Request|null} request @param {{ device?: any, undoOf?: number }} by
   * @returns {Promise<any>}
   */
  async screenSettings(id, body, request, by) {
    const prev = await this.screens.settingsOf(id);
    const res = await this.screens.putSettings(id, body);
    if (!res.ok) return res;
    const d = diffKeys(prev?.settings, /** @type {any} */ (res.body).settings);
    const seq = d.keys.length ? await this.logChange(request, by, { what: 'screen', target: id, ...d }) : null;
    return { ...res, seq };
  }

  /** A screen's name, logged. @param {string} id @param {any} body @param {Request|null} request @param {{ device?: any, undoOf?: number }} by @returns {Promise<any>} */
  async screenRename(id, body, request, by) {
    const was = Screens.pick(await this.screens.index(), id);
    const res = await this.screens.rename(id, body);
    if (!res.ok || !was) return res;
    const name = /** @type {any} */ (res.body).screen.name;
    const seq = name !== was.name ? await this.logChange(request, by, { what: 'screen-name', target: id, keys: ['name'], before: { name: was.name }, after: { name } }) : null;
    return { ...res, seq };
  }

  /** @param {{ entry: any, before: any, device: any, undoOf: number }} u */
  async undoScreen({ entry, before, device, undoOf }) {
    const id = entry.target;
    if (!Screens.pick(await this.screens.index(), id)) return { ok: false, status: 410, reason: 'gone', error: 'That screen has been forgotten.' };
    const cur = (await this.screens.settingsOf(id))?.settings || {};
    const keys = Object.keys(before);
    const moved = changedSince(entry, Object.fromEntries(keys.map((k) => [k, cur[k] ?? null])));
    if (moved.length) return changedSinceRefusal(moved);
    const next = { ...cur };
    for (const k of keys) { if (before[k] === null) delete next[k]; else next[k] = before[k]; }
    const r = await this.screenSettings(id, { settings: next }, null, { device, undoOf });
    return r.ok ? { ok: true, seq: r.seq } : { ok: false, status: r.status, reason: 'refused', error: r.error };
  }

  /** @param {{ entry: any, before: any, device: any, undoOf: number }} u */
  async undoScreenName({ entry, before, device, undoOf }) {
    const id = entry.target;
    const r0 = Screens.pick(await this.screens.index(), id);
    if (!r0) return { ok: false, status: 410, reason: 'gone', error: 'That screen has been forgotten.' };
    const moved = changedSince(entry, { name: r0.name });
    if (moved.length) return changedSinceRefusal(moved);
    const r = await this.screenRename(id, { name: before.name }, null, { device, undoOf });
    return r.ok ? { ok: true, seq: r.seq } : { ok: false, status: r.status, reason: 'refused', error: r.error };
  }

  /** @param {Request} request */
  async body(request, max = BODY_MAX) {
    // Bytes, not UTF-16 units: a body of CJK or emoji was measured at half
    // its size. The Content-Length check in index.js stops a long body from
    // being buffered at all; this is the backstop for one that lied.
    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > max) throw new BadRequest('That is too big to save.');
    const text = await request.text();
    if (new TextEncoder().encode(text).length > max) throw new BadRequest('That is too big to save.');
    try {
      const parsed = JSON.parse(text || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape');
      return parsed;
    } catch {
      throw new BadRequest('The request was not readable.');
    }
  }

  /**
   * Sign in. Two shapes (routes.md section 1): `{authKey}` (v2), and `{passphrase,
   * authKey}` (the one upgrade, while no v2 verifier is stored: the bootstrap).
   * The old `{passphrase}` alone is refused 401 `legacy-off`, uncounted.
   * @param {Request} request @param {string} ip
   */
  async login(request, ip) {
    const who = netOf(ip);
    return this.guess(who, () => this.loginChecked(request, who));
  }

  /** Is the stored auth still the one a login read before its crypto awaits? @param {any} auth */
  async authUnchanged(auth) {
    const cur = await this.storage.get('auth');
    return !!cur && cur.epoch === auth.epoch
      && (cur.v2 && cur.v2.verifier) === (auth.v2 && auth.v2.verifier)
      && (cur.v2 && cur.v2.salt) === (auth.v2 && auth.v2.salt);
  }

  /** The login, inside its guess slot. @param {Request} request @param {string} ip */
  async loginChecked(request, ip) {
    const body = await this.body(request);
    const auth = await this.ensureAuth();
    if (!auth) return fail('The sync service has no passphrase yet. Finish its setup first.', 503);
    const wrong = async () => {
      const triesLeft = await this.noteFailure(ip);
      return fail('That is not the passphrase.', 401, { reason: 'wrong', triesLeft });
    };
    // The passphrase changed while this login was being checked (crypto lets it in):
    // what it proved is the OLD word, so it is the plain wrong-passphrase answer, uncounted.
    const stale = () => fail('That is not the passphrase.', 401, { reason: 'wrong' });
    /** @type {Record<string, any>} */
    const extra = {};
    const wantsV2 = body.authKey !== undefined;
    if (wantsV2) {
      const authKey = this.cleanAuthKey(body.authKey);
      if (!authKey) return fail('That sign-in key is not the right shape.', 400, { reason: 'bad-authkey' });
      if (!auth.v2) return fail('Ask GET /v1/auth/params first.', 409, { reason: 'no-params' });
      const verifier = await authVerifier(authKey);
      if (auth.v2.verifier) {
        if (!safeEqual(verifier, auth.v2.verifier)) return wrong();
        // A v2 login proves the verifier is current: the bootstrap hash goes now.
        // (Unless a passphrase change landed during the crypto above: then it proved the old word.)
        if (!(await this.authUnchanged(auth))) return stale();
        if (auth.hash) {
          const { salt: _salt, hash: _hash, ...rest } = auth;
          await this.storage.put('auth', rest);
        }
      } else {
        // The upgrade (the bootstrap): the passphrase once, against the bootstrap hash, with its authKey.
        if (typeof body.passphrase !== 'string') return fail('Send the passphrase once with the sign-in key.', 401, { reason: 'upgrade-needed' });
        if ((await this.checkPassphrase(body.passphrase)) !== 'ok') return wrong();
        if (!(await this.authUnchanged(auth))) return stale();
        await this.storage.put('auth', { ...auth, v2: { ...auth.v2, verifier } });
        extra.upgraded = true;
      }
    } else {
      // The old {passphrase} login (owner 2026-10-16: off and gone). Not a counted guess.
      return fail('This service now needs the updated app or page. Reload it.', 401, { reason: 'legacy-off' });
    }
    await this.storage.delete(`fails:${ip}`);
    // The check-in laptop signs in FIRST with the key it already seals with,
    // so screens set up before this service keep reading names. Only ever
    // into an empty slot: once a key exists, every login adopts it.
    if (!(await this.storage.get('displayKey')) && typeof body.seedKey === 'string') {
      const bytes = fromBase64(body.seedKey.trim());
      if (bytes && bytes.length === 32) await this.storage.put('displayKey', body.seedKey.trim());
    }
    return json({
      session: await this.mintSession(auth.epoch),
      displayKey: await this.displayKey(),
      state: await this.state(),
      ...(wantsV2 ? { history: await this.history.keyForLogin() } : {}),
      ...extra,
    });
  }

  async getCalendar() {
    const calendar = await this.storage.get('calendar');
    return calendar ? json(calendar) : fail('No calendar has been read yet.', 404);
  }

  /** @param {Request} request */
  async putSettings(request) {
    const body = await this.body(request);
    // A publisher older than the pickup off switches (owner 2026-12-09) sends
    // none: keep the stored ones, so an OFF never silently turns back on. Not
    // on the Undo path, which may mean to remove a key.
    const prev = await this.storage.get('settings');
    const r = await this.writeShared(keepPickupSwitches(sanitizeSharedValues(body.settings), prev?.settings), request, {});
    return r.ok ? json(r.body) : fail(r.error, r.status);
  }

  /**
   * Store, seal and publish the shared settings, and log which keys changed (no
   * change, no entry). The one path a PUT and an Undo take.
   * @param {Record<string, unknown>} settings already through sanitizeSharedValues
   * @param {Request|null} request @param {{ device?: any, undoOf?: number }} by
   * @returns {Promise<{ ok: true, seq: number|null, body: Record<string, unknown> } | { ok: false, status: number, error: string }>}
   */
  async writeShared(settings, request, by) {
    if (byteLength(settings) > SETTINGS_JSON_MAX) return { ok: false, status: 413, error: 'Those settings are too long to share. Shorten the club lines or the welcome text.' };
    const prev = await this.storage.get('settings');
    const next = { rev: (prev?.rev || 0) + 1, publishedAt: this.stampAfter(prev?.publishedAt), settings };
    await this.storage.put('settings', next);
    const sent = await this.publishSealed('settings', next);
    const d = diffKeys(prev?.settings, settings);
    const seq = d.keys.length ? await this.logChange(request, by, { what: 'shared', ...d }) : null;
    return { ok: true, seq, body: { rev: next.rev, publishedAt: next.publishedAt, keyCount: Object.keys(settings).length, broadcast: sent.ok } };
  }

  /** Undo a shared-settings change: its keys back to `before`, if they still hold `after`. @param {{ entry: any, before: any, device: any, undoOf: number }} u */
  async undoShared({ entry, before, device, undoOf }) {
    const cur = (await this.storage.get('settings'))?.settings || {};
    const keys = Object.keys(before);
    const moved = changedSince(entry, Object.fromEntries(keys.map((k) => [k, cur[k] ?? null])));
    if (moved.length) return changedSinceRefusal(moved);
    const next = { ...cur };
    for (const k of keys) { if (before[k] === null) delete next[k]; else next[k] = before[k]; }
    const r = await this.writeShared(sanitizeSharedValues(next), null, { device, undoOf });
    return r.ok ? { ok: true, seq: r.seq } : { ok: false, status: r.status, reason: 'refused', error: r.error };
  }

  /** @param {Request} request */
  async putSlides(request) {
    const body = await this.body(request);
    const raw = Array.isArray(body.slides) ? body.slides : [];
    const deck = buildDeck(raw);
    const prev = await this.storage.get('slides');
    const deckRev = (prev?.deckRev || 0) + 1;
    const publishedAt = this.stampAfter(prev?.publishedAt);
    const chunks = buildSlidesChunks(deck, deckRev, publishedAt);
    if (!chunks) return fail('That deck is too big to publish. Remove a few slides or shorten them.', 413);
    await this.storage.put('slides', { deckRev, publishedAt, slides: deck });
    let broadcast = true;
    for (const chunk of chunks) broadcast = (await this.publishSealed('slides', chunk)).ok && broadcast;
    await this.logChange(request, {}, { what: 'slides', keys: ['slides'], after: { slideCount: deck.length }, undoable: false });
    return json({ deckRev, publishedAt, slideCount: deck.length, droppedCount: raw.length - deck.length, broadcast });
  }

  /** @param {Request} request */
  async putTemplate(request) {
    const body = await this.body(request);
    const prev = await this.storage.get('template');
    const next = { savedAt: new Date(this.now()).toISOString(), config: sanitizeTemplate(body.config) };
    await this.storage.put('template', next);
    await this.ring('template', next.savedAt);
    const changed = diffKeys(prev?.config, next.config).keys;
    if (changed.length) await this.logChange(request, {}, { what: 'template', keys: changed, undoable: false });
    return json(next);
  }

  /** @param {Request} request */
  async putJourney(request) {
    const body = await this.body(request);
    const prev = await this.storage.get('journey');
    const next = { savedAt: this.stampAfter(prev?.savedAt), settings: sanitizeJourney(body.settings) };
    await this.storage.put('journey', next);
    await this.ring('journey', next.savedAt);
    const changed = diffKeys(prev?.settings, next.settings).keys;
    if (changed.length) await this.logChange(request, {}, { what: 'journey', keys: changed, undoable: false });
    return json(next);
  }

  /**
   * Read the church calendar now. Keeps the last good copy on any failure.
   * The URL is the shared settings' calendarUrl when set (https only, already
   * enforced by the settings allowlist), else the church's page.
   */
  /** @param {{ minGapMs?: number, batch?: boolean }} [opts] `batch`: the weekly batch's own read (batch.js) */
  async refreshCalendar({ minGapMs = 0, batch = false } = {}) {
    const settings = await this.storage.get('settings');
    const url = settings?.settings?.calendarUrl || DEFAULT_CALENDAR_URL;
    const prev = await this.storage.get('calendar');
    // A button pressed again at once is answered from the copy just read, not
    // another fetch of the church's page.
    if (minGapMs && prev?.checkedAt && this.now() - Date.parse(prev.checkedAt) < minGapMs) {
      return json({ changed: false, throttled: true, generatedAt: prev.generatedAt, checkedAt: prev.checkedAt, eventCount: prev.events?.length ?? 0 });
    }
    const checkedAt = new Date(this.now()).toISOString();
    // The kill switch (twotimtwo.js twoTimTwoOff): the church's TwoTimTwo calendar is not read.
    // Batch mode (twotimtwo.js twoTimTwoBatchOnly): only Tuesday's batch reads it.
    if ((twoTimTwoOff(this.rawEnv) || (twoTimTwoBatchOnly(this.rawEnv) && !batch)) && isTwoTimTwoUrl(url)) {
      return json({ changed: false, off: true, generatedAt: prev?.generatedAt, checkedAt: prev?.checkedAt, eventCount: prev?.events?.length ?? 0 });
    }
    const res = await scrapeCalendar(url, { fetchFn: this.fetchFn, now: this.now });
    if (!res.ok) {
      // The read took a while: another refresh may have stored a newer calendar
      // meanwhile, so the error is noted on what is stored NOW, not on `prev`.
      const latest = (await this.storage.get('calendar')) || prev;
      if (latest) await this.storage.put('calendar', { ...latest, checkedAt, lastError: res.error });
      return fail(res.error, 502, { checkedAt, generatedAt: latest?.generatedAt || null });
    }
    const events = sanitizeEvents(res.feed.events);
    const changed = !prev || JSON.stringify(prev.events) !== JSON.stringify(events);
    const next = {
      ...res.feed,
      events,
      // generatedAt moves only when the events did, so it reads "last changed".
      generatedAt: changed ? checkedAt : prev.generatedAt,
      checkedAt,
    };
    await this.storage.put('calendar', next);
    if (changed) await this.ring('calendar', next.generatedAt);
    return json({ changed, generatedAt: next.generatedAt, checkedAt, clubCount: res.clubCount, eventCount: events.length });
  }

  /**
   * A new passphrase. Needs the current one too (and counts against the same
   * limits), so a signed-in screen left unattended cannot lock the church out.
   * It signs EVERY screen out and, unless told otherwise, replaces the display
   * key, because whoever learned the old word also learned the old key.
   *
   * v2 only (`{currentAuthKey, next: {salt, iter, verifier}, wrapped}`): the
   * client derived everything, the Worker never sees the new word, and the
   * bootstrap hash is deleted in the same atomic put. While no verifier is stored
   * yet, `current` (the passphrase) proves the caller against the bootstrap hash
   * instead. The old shape (`next` a string) is refused 400 `legacy-off`.
   * @param {Request} request @param {string} ip
   */
  async changePassphrase(request, ip) {
    const who = netOf(ip);
    return this.guess(who, () => this.changePassphraseChecked(request, who));
  }

  /** The change, inside its guess slot. @param {Request} request @param {string} ip */
  async changePassphraseChecked(request, ip) {
    const body = await this.body(request);
    if (!body.next || typeof body.next !== 'object') {
      return fail('This service now needs the updated app or page. Reload it.', 400, { reason: 'legacy-off' });
    }
    const auth0 = await this.ensureAuth();
    if (!auth0) return fail('The sync service has no passphrase yet. Finish its setup first.', 503);
    const refuse = async () => {
      const triesLeft = await this.noteFailure(ip);
      return fail('The current passphrase is not right.', 401, { reason: 'wrong', triesLeft });
    };
    // Who is asking: the current authKey when a verifier exists, else the passphrase against the bootstrap hash.
    let proven = false;
    const curKey = this.cleanAuthKey(body.currentAuthKey);
    if (auth0.v2 && auth0.v2.verifier && curKey) proven = safeEqual(await authVerifier(curKey), auth0.v2.verifier);
    else if (!(auth0.v2 && auth0.v2.verifier) && body.current !== undefined) proven = (await this.checkPassphrase(body.current)) === 'ok';
    if (!proven) return refuse();

    const prev = auth0;
    const changedAt = new Date(this.now()).toISOString();
    const n = body.next;
    const saltBytes = typeof n.salt === 'string' ? fromBase64(n.salt) : null;
    const vBytes = typeof n.verifier === 'string' ? fromBase64(n.verifier) : null;
    if (!saltBytes || saltBytes.length < 16 || saltBytes.length > 64 || !vBytes || vBytes.length !== 32
      || !Number.isInteger(n.iter) || n.iter < PBKDF2_ITER_MIN || n.iter > PBKDF2_ITER_MAX) {
      return fail('The new sign-in values are not the right shape.', 400, { reason: 'bad-next' });
    }
    const auth = { epoch: prev.epoch + 1, changedAt, v2: { salt: n.salt, iter: n.iter, verifier: n.verifier } };
    // The history key's wrap changes in the SAME atomic put as the passphrase, or
    // the passphrase does not change (history.js rewrapWrites).
    const h = await this.history.rewrapWrites(body.wrapped);
    if (h.error) return h.error;
    await this.storage.put({ auth, ...h.writes });
    const rotateKey = body.rotateKey !== false;
    if (rotateKey) await this.storage.put('displayKey', newDisplayKey());
    // Every open socket was opened with the old word: close them all, so each
    // screen finds out now (its reconnect is refused and it asks again).
    this.closeAll(4001, 'passphrase changed');
    for (const event of REPLAYED) await this.storage.delete(replayKey(event));
    await this.storage.delete('live:slides');
    await this.logChange(request, {}, { what: 'passphrase', keys: [], undoable: false });
    return json({
      session: await this.mintSession(auth.epoch),
      displayKey: await this.displayKey(),
      rotatedKey: rotateKey,
    });
  }

  /**
   * The switches as the stations see them (church.js, the print lease). Batch mode:
   * SINGLE_PUBLISHER reads "off", because the Worker reads no report and publishes no
   * tally; each station counts and publishes from its own history, as before cloud
   * check-in. The rev moves with it, so a station fetches the change.
   */
  stationSwitches() {
    const v = this.switches.values();
    return this.batch && this.batch.on() ? { ...v, SINGLE_PUBLISHER: 'off' } : v;
  }

  stationSwitchesRev() {
    return this.batch && this.batch.on() ? this.switches.rev + 1000000 : this.switches.rev;
  }

  /** SINGLE_PUBLISHER = "on" and cloud check-in is running: the Worker is the only publisher of the tally and the pickup list. */
  get singlePublisher() {
    return String(this.env.SINGLE_PUBLISHER || '').trim().toLowerCase() === 'on' && this.watcher.mode !== 'off' && !!this.watcher.creds();
  }

  /**
   * The check-in laptop's events (and anything else a signed-in device sends),
   * relayed to every live screen exactly as given: sealed frames stay sealed.
   * @param {Request} request
   */
  async livePublish(request) {
    const res = checkPublish(await this.body(request));
    if (!res.ok) return fail(res.error, res.status);
    // ONE publisher (ROADMAP.md#online-check-in, publisher.js gate): in cloud mode the
    // Worker publishes the tally, the ticker and the still-here list itself, so the
    // laptop's are dropped (answered 200 so the print server owes no resend), and so
    // is every greeting but the one a registered station sends with its print job.
    // The owner's notice (notice.js) is never overwritten by the laptop's /msg/admin mirror.
    const ownerNotice = await this.notices.gate(res.event);
    if (ownerNotice) return json(ownerNotice);
    const dropped = await this.publisher.gate(request, res.event, res.payload, res.meta);
    if (dropped) return json(dropped);
    // Batch mode: a station's greeting that names the child it printed with no
    // print job is a check-in made on TwoTimTwo's own page (the Chrome extension
    // sent it to the station). Kept for tonight, marked `ttt`: never in a file.
    if (res.event === 'checkin' && this.batch && this.batch.on() && request.headers.get('X-Station') && !request.headers.get('X-Job')) {
      const id = res.meta && res.meta.greet && typeof res.meta.greet === 'object' ? String(res.meta.greet.clubberId ?? '').trim() : '';
      if (/^\d{1,12}$/.test(id)) {
        await this.stations.load();
        if (this.stations.get(request.headers.get('X-Station'))) await this.batch.recordCheckIn(id, { ttt: true });
      }
    }
    const screens = await this.relay(res.event, res.payload);
    return json({ ok: true, screens });
  }

  /**
   * The laptop relay and the relayed phone check-in were deleted (KVBC Awana
   * 10.0.0 has no relay), and so was the old passphrase login. What they left
   * in storage goes on the first run: an uncollected relay answer could hold a
   * roster's names. Cheap once gone.
   */
  async forgetRelay() {
    const held = [...((await this.storage.get('relay:held')) || []), ...((await this.storage.get('cloud:acts')) || [])];
    const keys = ['relay:queue', 'relay:laptop', 'relay:busy', 'relay:held', 'cloud:acts', 'auth:legacyLastAt'];
    for (const h of held) if (h && typeof h.id === 'string') keys.push(`relay:ans:${h.id}`, `cloud:act:${h.id}`);
    for (const k of keys) if ((await this.storage.get(k)) !== undefined) await this.storage.delete(k);
  }

  /** The scheduled run: keep the calendar fresh without anyone pressing a button. */
  async cron() {
    await this.switches.load();
    await this.forgetRelay();
    await this.pruneFails();
    await this.pruneSessions();
    // Keeps the watcher's alarm set (it sets its own after each run; this is
    // the safety net if one was ever lost).
    await this.watcher.arm();
    await this.batch.arm();   // batch mode: the next batch moment (batch.js)
    // Who brought a friend is kept a few nights, then deleted (friends.js).
    await this.friends.purge();
    // The Grand Prix sign-ups are deleted GP_PURGE_DAYS after race day (grandprix.js).
    await this.grandPrix.purge().catch((err) => console.error('[grandprix] purge failed', err));
    await this.gpJobs.tick();   // a Drive purge still due (gpjobs.js; never throws)
    // The sibling index: deleted once sign-ups close or it goes stale (gplookup.js).
    await this.gpLookup.purge().catch((err) => console.error('[gplookup] purge failed', err));
    // New family emails waiting for a leader: deleted after 60 days (gpemails.js).
    await this.gpEmails.purge().catch((err) => console.error('[gpemails] purge failed', err));
    // The build-day reminders' sealed addresses: gone at build day's start; the alarm armed (gpreminder.js).
    await this.gpReminder.purge().catch((err) => console.error('[gpreminder] purge failed', err));
    await this.gpNotMe.purge().catch((err) => console.error('[gpnotme] purge failed', err));
    // Test days (desk.js): the check-ins made on a day with no club are undone overnight.
    await this.desk.sweepTestDay();
    // "Not here the last two club nights": a club night with no rows is read from TwoTimTwo once.
    await this.recent.backfill();
    // Club email: a weekly warning in the last month of its Microsoft secret (never throws).
    await this.clubMail.secretCheck();
    // Cast's invites: past ones (their files, their things in the plan) deleted (castinvite.js).
    await this.invites.sweep().catch((err) => console.error('[cast] invite sweep failed', err));
    // Club email's "send later": the safety net for its alarm.
    await this.clubMail.arm().catch((err) => console.error('[mail] could not set the alarm', err));
    await this.history.flush().catch((err) => console.error('[history] flush failed', err));
    const res = await this.refreshCalendar();
    return res.status;
  }
}

