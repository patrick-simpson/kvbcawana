# Online check-in: the Worker's new routes (P0 contract)

The route table the P1–P7 builders work against (root
`ROADMAP.md#online-check-in`). Built so far: the crypto module
(`shared/cloud-crypto.js`), the D1 schema (`../migrations/0001_history.sql`,
`0002_applied_batches.sql`, `0003_trends_import.sql`), sections 2 and 3 (P6, `history.js`) and, in the
Worker core, **the routes marked BUILT below** (stations, the print lease, the
desk's claim API, the one read clock; section 7 says how a module adds its
own). **This file is the single truth for the Worker, the print role
(`printer/print-server/job-puller.js`, `history-sync.js`, `station-keys.js`) and
the desk page (P3): the end-to-end test `printer/scripts/test-cloud-e2e.cjs`
runs all of them against these shapes.** When a route lands, mark it built
here and keep its shape; a change of shape is a change to this file first.

## Rules every route keeps

- **Free forever.** Workers free plan: 10 ms of CPU per request. The Worker
  never derives a key, never runs ECDH, never seals or opens a row or bundle.
  It may hash (SHA-256 of an `authKey`, HMAC identifier tags) and it validates
  shapes and sizes. Every open is a client's (`cloud-crypto.js`). The one kind of
  seal the Worker makes is TO the print stations' public keys, for what only it
  reads from TwoTimTwo (ECDH P-256 in WebCrypto, at most one per alarm tick or
  request): a TwoTimTwo-page check-in's job (`adopt.js`), and the roster, the
  completed books and the award slips (`stationfeeds.js`, section 4). One more, the Grand Prix
  sibling index (10.31, built in the roster read's alarm, never a request's): boxes sealed under keys
  derived from a typed name, and each child's name sealed to the Grand Prix leaders' public key.
  And the Grand Prix reminders' addresses (10.32), sealed under a Worker-only key until the last reminder goes (the family's on file: until race day starts).
- **Paths.** The site serves the Worker under `/api`, so `GET /v1/x` here is
  `https://awana.kvbchurch.org/api/v1/x`. Bodies are JSON; `BODY_MAX` (128 KB)
  holds unless a route says otherwise. The entry point (`src/index.js`
  `BODY_CAPS`) enforces each route's cap BEFORE the Durable Object sees the body,
  by Content-Length and, for a chunked body, by counting bytes as they arrive
  (413 `too-big`): file parts `PUT /v1/(classroom|cast)/files/:id/:n` 960 KiB (a
  clip's ten parts), `PUT /v1/cast/convert/:id/result` 20 MB (the whole PDF; its
  lobby-computer twin `PUT /v1/cast/screen/convert/:id/result` too), the speaker notes
  `PUT /v1/cast/(screen/)convert/:id/notes` `CAST_NOTES_MAX_BYTES` 256 KiB,
  `POST /v1/history/rows` 256 KB, `POST /v1/history/import` 1 MB; everything else
  128 KB. A new route that takes more needs a row there.
- **Auth levels.**
  - `public`: no session.
  - `session`: `Authorization: Bearer <session>` from `POST /v1/login`
    (today's tokens, epoch-bound: a passphrase change signs everyone out;
    ROLLING: a session not used for `SESSION_IDLE_DAYS` 120 days (owner 2026-11-09: covers the summer break) is refused 401,
    every use keeps it, stamped at most once a day under `sess:<hash>`, so a
    screen, station or live socket in use is never signed out).
  - `station`: `session` plus `X-Station: <stationId>` naming a registered
    station. No pairing step (owner): any computer signed in with the
    passphrase may register one. The Worker does not prove key possession; a
    non-station that leases a job cannot open it (it is sealed to the
    stations' keys) and the lease only delays it (see Print).
- **Identifiers.** The Durable Object never stores a plaintext clubber id.
  Claims and job keys are `identityTag(stateKey, night, clubberId)`; a visitor
  with no id is `visitorTag(stateKey, night, name, club)` (both in
  `cloud-crypto.js`, HMAC-SHA256, base64url). `stateKey` is the Worker's own
  secret (HKDF from the TwoTimTwo password secret, as `watcher.js` does).
  `night` is the church's LOCAL date (`churchNight()` /
  `watcher.js localTime().date`), never UTC. Claims and jobs are purged at
  the end of the night (the watcher's alarm after the window closes).
- **Fail closed.** A write that should carry a sealed form and does not
  (no `historyRow`, no station `bundle` when stations exist) writes NOTHING
  and answers 400 `{reason: 'unsealed'}`.
- **TwoTimTwo read budget.** TwoTimTwo allows ONE read every 5 seconds, every
  read combined. The Worker makes at most ONE read every 5 seconds, all its
  reads combined (`READ_INTERVAL_MS = 5000` in `readbudget.js`; it was 15000
  from 2026-10-12 only while the laptop's extension tab still read beside it,
  and went back to 5000 when the extension was retired, KVBC Awana 10.0.0,
  2026-10-16): the watcher's report,
  the check-in page, the Checkout page, the household export, the roster CSV,
  every sign-in hop, a manual read-now. One shared clock in the Durable Object
  (section 7 says how the 12 slots a minute are shared). A route that needs a
  read waits its turn (up to `INTERACTIVE_WAIT_MS`, 20 s), then answers from the
  last read with its `readAt`, or 429 `{retryAfterMs}` when it has none. Posts
  (check in, undo, check out) are writes, not reads, and a desk check-in, undo
  or check-out normally reads nothing at all (section 5).
- **Single publisher** (`SINGLE_PUBLISHER = "on"` with cloud check-in
  running; section 8 has the design). The Worker publishes `tally`, `tonight`
  and the still-here list (`checkout`) from its own state with the shared
  count (`shared/tonight.js`), and `POST /v1/publish` drops the laptop's
  `tally`, `tonight`, `checkout` and `checkin` frames with 200
  `{dropped: true}` so the print server owes no resend, keeping every other
  event. The ONE exception is a `checkin` greeting sent by a registered
  station with the print job it printed (`X-Station`, `X-Job`): it goes
  through once per job, because only the station can make it (birthday,
  first-timer, milestone). The Worker no longer greets anyone itself.

## Wire shapes (all from `cloud-crypto.js`)

```
Row      { id, night, kind, v: 1, kid, epk, iv, ct }   id 22 base64url chars, night YYYY-MM-DD,
                                                       kind /^[a-z][a-z0-9-]{0,31}$/, kid 16 hex,
                                                       ct = AES-GCM of exactly ROW_PAD (1024) bytes:
                                                       base64 length 1388, every row
Wrapped  { v: 1, salt, iter, iv, ct }                  history private key, iter 600000..2000000
Bundle   { v: 1, id, night, kind, to: [{ v, kid, epk, iv, ct }] }   one entry per station
Verifier SHA-256(authKey), base64                       what the Worker stores
```

The Worker checks a row's shape and that `kid` is the current history kid
(or the previous one during a re-key, which this design does not offer) and
that `ct` is exactly 1388 base64 characters; a bundle's `to[].kid` must each be
a registered station and `ct` a ladder size.

## 1. Sign-in, passphrase v2 (P1)

The passphrase never reaches the Worker once a client is on v2: clients send
`authKey` from `deriveKeys(passphrase, salt, iter)`.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/auth/params` | public | | `{v: 2, salt, iter, legacy, upgrade}`: the PBKDF2 salt and count for `authKey`. The salt is made (and stored) on first ask, before any v2 verifier exists. `legacy` is true while the bootstrap HMAC hash is still kept (the field keeps its wire name); `upgrade` is true while no v2 verifier is stored (a client then sends `{passphrase, authKey}` in its first sign-in). 503 with no passphrase configured. |
| `POST /v1/login` (v2) | public, lockout as today (a guess takes its slot before anything is awaited: an address may have no more in flight than its tries left, everyone at most `GUESSES_IN_FLIGHT_MAX` 20, else 429; the same for `POST /v1/passphrase`) | `{authKey}` | `{session, displayKey, state, history: {pub, kid, wrapped} \| null}`. 401 `wrong` (counted) on a bad key; 401 `upgrade-needed` (not counted) while no verifier is stored and no passphrase came with it; 409 `no-params` before `GET /v1/auth/params` was ever asked; 400 `bad-authkey` for a malformed key. A v2 login that matches the stored verifier deletes the bootstrap hash if it is still kept. |
| `POST /v1/login` (upgrade, the bootstrap) | public | `{passphrase, authKey}` when no v2 verifier exists | checks the passphrase against the bootstrap HMAC hash; on success stores `verifier = SHA-256(authKey)` under the params' salt, answers as v2 plus `upgraded: true`. |
| `POST /v1/login` `{passphrase}` alone | public | | always 401 `legacy-off` (not counted, nothing stored): the old login is gone (owner 2026-10-16). |
| `POST /v1/passphrase` | session, lockout as today | `{currentAuthKey \| current, next: {salt, iter, verifier}, wrapped}` (`currentAuthKey` proves it against the stored verifier; ONLY while no verifier is stored yet, `current`, the passphrase, is checked against the bootstrap hash instead) (`wrapped` is the history key re-wrapped under the new word by `rewrapPrivateKey`, already proved; `null` only when no history key exists) | ONE atomic multi-key put: `auth` (new salt, iter, verifier, epoch + 1), `history:wrapped`, `history:wrapped:prev` (`{wrapped, until: now + 7 days}`), and the bootstrap hash deleted. Signs every screen out and rotates the display key as today. `{session, displayKey, rotatedKey}`. The old shape (`next` a string) answers 400 `legacy-off` and changes nothing. |

**The bootstrap (kept).** The Worker never runs PBKDF2 (the free plan's CPU,
and every key is derived on a client), so it cannot make a v2 verifier from
`INITIAL_PASSPHRASE` itself. `ensureAuth()` makes `auth = {salt, hash:
HMAC(salt, INITIAL_PASSPHRASE), epoch: 1}` the first time anything asks, and the
first client to sign in sends `{passphrase, authKey}` once (the upgrade above),
which stores the verifier. From then on only `{authKey}` signs in, and the next
such login deletes the hash. `GET /v1/cloud/status` shows `auth: {v2, bootstrap}`
(is the verifier stored; is the bootstrap hash still kept).

**The old login is gone** (owner 2026-10-16, with KVBC Awana 10.0.0 out and
every page on v2). Deleted: the plain `{passphrase}` login, the `AUTH_LEGACY`
switch, `auth:legacyLastAt` (removed from storage by the cron), and the old-shape
change `{current, next: string}`; and in every client (`shared/sync-protocol.js`
and its copies, `/checkin`'s `desk-transport.js`, the Journey kiosk, the
screens' passphrase change) the fallback that sent the passphrase to a service
with no `/v1/auth/params`: such a service is now told it is too old, and a
Journey kiosk whose crypto modules cannot load says to reload the page. A client
from before passphrase v2 cannot sign in any more (it is answered 401). `iter`
stays at 600000 (the floor `cloud-crypto.js` enforces on every client).

## 2. The history key (P1)

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/history/key` | session | | `{pub, kid, wrapped, prev: {wrapped, until} \| null}` or 404 when none yet |
| `PUT /v1/history/key` | session | `{pub, kid, wrapped}` from `createHistoryKey(passphrase)` | first writer wins: 201 when stored, 200 when the same `pub` is already there, 409 `{pub, kid}` when another key is. The Worker checks `kid` = first 8 bytes of SHA-256(pub) (a hash, cheap). No replace route: a re-key would be its own explicit flow, and there is no rekey button (owner). |

A client that gets `history` at login unwraps it once
(`unwrapPrivateKey(wrapped, passphrase, pub)`, a NON-extractable key) and
refuses to seal or show history if that fails. No recovery code: lose the
passphrase, lose the history (owner).

## 3. History rows (P2 desk, P5 import, P6 reports)

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `POST /v1/history/rows` | session | `{rows: Row[] (at most 100), summary?: [{night, club, checkedIn, checkedOut, undone, prints}] (deltas)}` | `INSERT OR IGNORE` into `history_rows` (a retried batch is harmless), upsert-add into `night_summary`. `{stored, duplicates}`. 503 `{reason: 'history-off'}` without `HISTORY_DB`. |
| `GET /v1/history/rows?night=YYYY-MM-DD&after=<id>&limit=<=500` | session | | `{rows: Row[], next: id \| null}` |
| `GET /v1/history/nights?from=&to=` | session | | `[{night, rows}]` (a COUNT by night) |
| `GET /v1/history/summary?from=&to=` | session | | `night_summary` lines, plaintext numbers, plus the trends back-fill's imported counts for every night and club with NO live line (`imported: true`; below) |
| `GET /v1/history/import-status` **BUILT** | session | | the trends back-fill (below): `{state: 'idle'\|'running'\|'done'\|'unreadable'\|'not-configured', reason?, seasons: [{season, nights, importedAt}], oldestSeason, lastRunAt, nextDueAt, lastError, unreadableWhy, skipped, ended, currentSeasonLastAt, crosscheck}` (`crosscheck` = the self-check below, or null before the first import), fixed codes and numbers only; asking also sets the alarm sooner when a season read is due |
| `POST /v1/history/import` | session | `{rows: Row[] (at most 500), summary?}`, rows sealed by the KVBC Awana app from the laptop's own history (`kind` `import-checkin`, …) | as `POST /v1/history/rows`; `BODY_MAX` 1 MB for this route only |

**Row kinds** (the plaintext `kind` of a row; the record inside is sealed). One
vocabulary for the desk page, the print role and the history views:

| `kind` | Written by | Record (sealed JSON; the time is inside) |
| --- | --- | --- |
| `checkin` | the desk page (`source: 'desk'`) with `POST /v1/desk/checkin`; the print role for a TwoTimTwo-page check-in once it prints (`source: 'ttt'`, `history-sync.js rowForPrinted`), posted with its own `summary` line `{checkedIn: 1}` for its club in a post holding only that row, so a retry is the same batch and counts once (a phone page check-in is counted here too: the watcher's job meets its label) | `{ts, first, last, club, clubberId?, friend?, friendFirst?, source}`, `ts` epoch MILLISECONDS |
| `visitor` | the desk page, a visitor with no clubber id | as `checkin`, no `clubberId` (the trends count visitors from this kind) |
| `barf-friend` | the desk page with `POST /v1/desk/barf-late` (5.1): a late Brought a friend; no count line | `{ts, first, last, club, clubberId, friendFirst, source}` |
| `undo` | the desk page with `POST /v1/desk/undo` | `{ts, first, last, club, clubberId?, source}`: the child is NOT here after it |
| `checkout` | the desk page with `POST /v1/desk/checkout` | as `undo` |
| `reprint` | the desk page, posted with `POST /v1/history/rows` beside `POST /v1/print/reprint` | `{ts, first, last, club, source}` |
| `import-checkin` | the print role's one-time "Import laptop history" (`POST /v1/history/import`) | `{ts, first, last, club, clubberId?, visitor?, undone?}` |
| `import-attendance` | the same import | `{k, name, dates: [YYYY-MM-DD...]}` (the laptop's season ledger, 50 nights a row) |

Reading attendance back (the print role does, for milestones and "Go to"): a
child is present on a night when the LAST of their `checkin` / `visitor` /
`import-checkin` and `undo` rows (by `ts`, not by row id: ids are random) is not
an `undo`. A desk `historyRow` rides EVERY desk action (a check-in, an undo and a
check-out each store one); the Worker keeps it through `desk.hooks` (below), so
a client never posts the same row twice.

The friend list (BARF, `friends.js`) does NOT move here (owner, 2026-10-12): it
stays sealed under the Worker-derived key with its 3-day retention, for the 6:30
pm email only.

### Built (P6): `history.js`, sections 2 and 3

`history.js` exports `History` (`new History({ storage, env, now })`), which
answers `GET /v1/history/key`, `PUT /v1/history/key`, `POST /v1/history/rows`,
`POST /v1/history/import`, `GET /v1/history/rows`, `/nights`, `/summary`, and
one more, `GET /v1/history/status` (`{db, pending}`: is `HISTORY_DB` bound, and
how many outbox entries wait). Differences from the table above:

- **Nights** answer `[{night, rows, kinds: {checkin: n, visitor: n, ...}}]`
  (`kinds` is a COUNT by the plaintext kind; the trends read visitors from it).
- **Outbox.** A POST is validated, written to the Durable Object's storage
  (`hout:<batchId>`, at most 40 rows each; 400 entries at most, then 503
  `history-backlog`), then copied to D1 in ONE atomic `db.batch` per entry
  (4 s limit). D1 down or slow: the answer is **202** `{stored, duplicates,
  pending}` and the entry waits; `flush()` retries on the next history request.
  `batchId` is a SHA-256 of the row ids and summary, inserted into
  `applied_batches` inside the same batch, so a retried POST or a lost outbox
  delete never counts `night_summary` twice.
- **No `HISTORY_DB`** (not created yet): POSTs are accepted into the outbox
  and answer **202** `{reason: 'history-off', queued, message: 'History
  storage is not set up yet...'}`; every GET answers 503
  `{reason: 'history-off'}`. This replaces the 503 in the table, so a desk's
  check-ins are never lost before D1 exists.
- **Body limits.** `POST /v1/history/rows` 256 KB (100 sealed rows are about
  170 KB, more than `BODY_MAX`), `import` 1 MB, `PUT key` 16 KB. A row with
  any field off its shape, a `kid` that is not the stored key's, or a missing
  history key (409 `no-key`) refuses the WHOLE batch (400 `unsealed`): nothing
  is stored. Fields outside `{id, night, kind, v, kid, epk, iv, ct}` are dropped.
- **Passphrase change.** `PUT /v1/history/key` is first-writer-wins only. The
  re-wrap rides the passphrase change, which `sync.js` owns:
  `History.rewrapWrites(body.wrapped)` returns `{writes}` (the new
  `history:wrapped` and `history:wrapped:prev` = `{wrapped, until: now + 7
  days}`) or `{error}` (a ready 400 `wrap-missing` when a history key exists
  and the body has no valid `wrapped`: the change then writes NOTHING).

#### How `history.js` is registered (DONE in `sync.js`)

1. The constructor makes `this.history = new History(...)` and calls
   `mountHistory(this.registry, this)`: every history route above is a
   `session` route in the registry (no special case in `handle()`).
2. `mountHistory` also sets `desk.checkRow` to `history.checkRow(row, night)`
   (the shape, tonight's date and the CURRENT history `kid`; **a Worker with no
   history key refuses every desk row: 400 `unsealed`, so a client creates the
   key at sign-in, `PUT /v1/history/key`, first writer wins**) and pushes the
   desk hooks `afterCheckin` / `afterUndo` / `afterCheckout`. Each stores the row
   the desk page ALREADY sealed through `History.storeSealed` (the Worker never
   seals: free-plan CPU) plus ONE plaintext `night_summary` line (`checkedIn`,
   `undone` or `checkedOut` = 1 for the child's club; no line when the club is
   not a valid name, e.g. a visitor with none; undo and check-out bodies may
   carry `club` for it).
3. `changePassphrase` calls `history.rewrapWrites(body.wrapped)` after the
   current passphrase is checked: `{error}` (400 `wrap-missing`) changes
   NOTHING; otherwise `{auth, ...writes}` is ONE `storage.put({...})`.
4. `cron()` and `alarm()` call `history.flush()` (nothing without `HISTORY_DB`),
   so an outbox drains with nobody asking.

`wrangler.toml` binds `HISTORY_DB` (database `awana-history`); `ci.yml`'s deploy
job runs `wrangler d1 migrations apply awana-history --remote` before every
Worker deploy (idempotent).

### The trends back-fill (BUILT, `trendsimport.js`; owner 2026-10-13)

"For the trends page, can the worker grab the data off TwoTimTwo, then import it
into the database in Cloudflare." Fully automatic, no button:

- **Source.** `/report/attendance_summary?year_start=<season's first year>&output=csv`
  (`printer/docs/TWOTIMTWO.md` sections 4, 5, 8.1): `"Meeting","Puggles","",...,"TOTAL",""`,
  one row per meeting, newest first, a count per club. ONE read per season.
  NOT verified against the live site: the `year_start` value (the start year,
  `2025` for 2025-26, is assumed), the Meeting cell's date format (a few exact
  shapes are read: `9/10/2025`, `9/10`, `2025-09-10`, `Sep10`, `September 10,
  2025`, ...; a cell with no year takes it from the Aug-1 season boundary), and
  what the blank-headed column beside each club holds (never read beyond being
  number-like).
- **Strict** (`parseAttendanceSummary`): the header must be `Meeting`, then each
  club the app's club table knows (`shared/clubs.js`; stored under its
  name, `T&T` etc.) with a blank partner, then `TOTAL`, `""`; every row the same
  width; counts digits or blank; a row's clubs must add up to its TOTAL; a
  Meeting cell is a date, a summary word (`Total`, `Average`) or blank with no
  counts, else the season is refused; a dated row outside the season, or a night
  listed twice, refuses it too. A refused season stores NOTHING (`lastError
  'unreadable'`, `unreadableWhy` = `header`, `row-shape`, `bad-date`, `bad-count`,
  `total-mismatch`, `duplicate-night`, `out-of-season`, `too-many-rows`, `not-csv`,
  or `shrank`: a re-read with fewer nights than last time), is tried again after
  24 h, 3 times, then skipped (`skipped`; the current season gets 3 fresh tries
  after each club night). Nights after today (today only once its window has
  closed) and nights with no attendance (the next, unheld meeting; TOTAL 0) are
  skipped; counts are clamped 0..2000.
- **When.** From the watcher's alarm (one hook line in `Watcher.tick`), only
  while the watch window is CLOSED and the youth check-out is not due (so after
  midnight on a club night when `YM_CHECKOUT` is on). Order: the current season
  until first imported; then, after each club night's window closes, the current
  season once more (late paper sheets); then the walk back, one season a read,
  until a season has no meetings (`ended: 'empty'`) or 20 seasons (`'cap'`).
  The first of these that is DUE runs (`pick`): a current season refused and
  waiting out its 24 h does not hold up the walk back meanwhile (status
  `'unreadable'` with its `unreadableWhy` until it reads); with nothing due, the
  alarm wakes for the soonest.
  An older season is never read again once done. A season that comes back
  identical to another (same body) or dated in another season means TwoTimTwo
  ignored `year_start`: nothing is stored and the walk ends (`'year-ignored'`).
- **The read clock.** One page on the shared clock with `waitMs` 0 and no
  priority, the lowest of all: a booked clock is "next tick". A failed read backs
  off 5 min, 15 min, 1 h (a refused sign-in at least the client's own back-off);
  TwoTimTwo refusing the report (403, 404) waits a day. The whole back-fill is at
  most 20 reads, once (plus a sign-in's hops); then one read a week.
- **Storage.** D1 `night_summary_import (night, club, attended, imported_at)`
  (`migrations/0003_trends_import.sql`), counts only. A season is ONE atomic
  `db.batch`: a DELETE of its Aug 1..Jul 31 range, then upserts (`INSERT ... ON
  CONFLICT DO UPDATE`) of 32 lines each (97 bound parameters; ~250 lines = 9
  statements). DO storage `trends:import` (a small JSON: seasons with nights,
  time and a body fingerprint, the walk's next season, refusals, times, fixed
  error codes; no name). A restart resumes from it; the attempt is written
  through before each read.
- **Never double counted.** `GET /v1/history/summary` answers, per night and
  club, the LIVE `night_summary` line when one exists, else the imported count
  as `checkedIn` (`checkedOut`, `undone`, `prints` 0) with `imported: true`.
  The live desk always wins. Past `SUMMARY_MAX` the oldest lines are left out.
- **Self-check** (owner 2026-10-13: "after its first run, compare one imported
  night with TwoTimTwo", made automatic). After every season it stores, ONE
  SELECT (a read; nothing more is written to D1) sets the desk beside
  TwoTimTwo for every night and club with BOTH a live `night_summary` line
  (`checked_in > 0`; the desk's number is `checked_in - undone`, never below 0)
  and an imported count, newest first, 2000 lines at most. Kept in
  `trends:import` and answered in `import-status` as `crosscheck: {compared,
  matching, differing, deskHigher, examples: [{night, club, desk, twotimtwo}]
  (5 at most, differing lines, newest first), at}`. Counted by NIGHT: a night
  agrees only when every club on it agrees; `deskHigher` = the differing nights
  where the desk counted MORE in some club (the unexpected way). Dates, club
  table names and whole numbers only (`crossCheckOf` drops anything else). A
  failed SELECT keeps the last result. Limits: it only sees nights the desk
  ran (none before it existed: `compared` 0, "Nothing to compare with the desk
  yet"); a night the desk counted only some children (the rest on paper or the
  laptop) reads LOWER at the desk, which is expected and worded kindly in the
  History section; the summary still answers the desk's live line for those.
- **Not configured** (`state: 'not-configured'`, `reason`): `no-secrets` (no
  `TWOTIMTWO_*`), `cloud-off` (`CLOUD_CHECKIN = "off"`: the alarm does not run),
  `history-off` (no `HISTORY_DB`), `sign-in-refused`, `no-permission` (403 on the
  report). It reads nothing and waits.

## 4. Stations (BUILT: register, list, revoke, the roster and the completed books)

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `POST /v1/station/register` **BUILT** | session | `{stationId, name, pub, kid}`; `stationId` is the KVBC Awana app's `roles.json` `deviceId` (8 to 64 of `A-Za-z0-9._-`); `pub` is the 65-byte raw P-256 key in base64, `kid` must be its `kidOf` (the Worker checks it, a hash); the private key is in Electron safeStorage (the app refuses the station role when safeStorage is unavailable) | stores it in the `stations` document; the same `stationId` may replace its own key (keeps `registeredAt`). `{ok, station, stations: [...list]}`. 409: another station already uses that key, or ten stations are registered (`STATIONS_MAX`) |
| `GET /v1/stations` **BUILT** | session | | `[{stationId, name, pub, kid, registeredAt, lastSeenAt, printer}]` (what a client seals bundles to) |
| `DELETE /v1/stations/<stationId>` **BUILT** | session | | removes a dead computer's key; `{ok, stations}`, 404 when unknown. Bundles already sealed to it stay unreadable to it only. Its calls answer 403 from then on |
| `GET /v1/station/roster-source` **NOT SERVED** (removed 2026-10-16) | | | 404. Not served; the Worker reads and seals the roster itself. TwoTimTwo's raw export (addresses, phones, emails, medical notes) never leaves the Worker: `TwoTimTwoClient.rosterCsv` returns only the parsed rows, which are trimmed (`trimRosterCsv`) before they are sealed |
| `PUT /v1/station/roster` **NOT SERVED** (removed 2026-10-16) | | | 404. Not served; the Worker reads and seals the roster itself (a PUT let a passphrase holder replace the roster, e.g. with blank Notes, and held off the next read for an hour) |
| `GET /v1/station/roster?night=` **BUILT** | station | | `{bundle, night, readAt, rows}`: the NEWEST roster, whatever night it was read (`night` is the bundle's). 404 `{reason: 'none'}` before the first read, `'resealing'` when this station has no copy in it yet (a station registered since: the roster is read and sealed again), and `'old-app'` for a station whose heartbeat reports an app below 10.0.0 (`FEEDS_FROM_VERSION`; it still has the extension, so it is answered as before these routes existed). A stale or missing copy asks for a read at once (the alarm is set a second out, even outside the window) |
| `GET /v1/station/books?night=` **BUILT** | station | | as the roster (`station:books`, `kind: 'books'`, completed books). `PUT /v1/station/books` is **NOT SERVED** (404): not served; the Worker reads and seals the books itself |

**The Worker's own read of both** (BUILT, `src/stationfeeds.js`, owner 2026-10-16:
the Chrome extension goes, so nothing on the laptop reads TwoTimTwo any more). The
watcher's alarm reads them itself and seals them to the stations; the print role's
bundle sync (`job-puller.js createBundleSync`, every minute) GETs and opens them and
feeds its own `/update-csv {csv}` and `/feed/completed-books {entries}`.

- **Roster** (`kind: 'roster'`, record `{csv}`): `/clubber/csv` about hourly in the
  watch window (`ROSTER_FRESH_MS`), once a day outside it, and at once when a station
  asks with a stale or missing copy; only while at least one station runs 10.0.0. The
  CSV is TwoTimTwo's own with the household's contact, address and payment columns left
  out (`twotimtwo.js trimRosterCsv`: parent/guardian, address, city, state, zip, every
  phone, email, emergency contact, others pickup, doctor, church, payments, rate, shirt
  size, invited by, created/updated), every field quoted, with the `Clubber Count=<n>`
  footer: the print server's `parseCSV` reads it unchanged (`test/stationfeeds.test.js`
  runs it). A cut download (footer disagrees), a page, a sign-in form, an empty roster,
  or one that lost more than half its children on one read (a second read must agree)
  keeps the last good copy; a failed read is tried again after 10 minutes. An unchanged
  roster (a keyed digest of the plaintext) is not sealed again.
- **Completed books** (`kind: 'books'`, record `{entries: [{name, book, date}]}`): the
  extension's `runCompletedBooks`, `/report/completed_books?output=csv&club_id=<id>&from_date=<21 days back>&to_date=<today>`
  for clubs 2, 3, 4, 5, 6 (church-config `sharesClubIds`), at most 300 a club, merged
  (at most 500), every 10 minutes in club hours (`CLUB_NIGHTS` 5:30 to 8 pm), one club
  per free slot. A club that cannot be read is skipped (the stations merge what they
  get); a pass where none could keeps the last good copy.
- **The seal** (the free plan's 10 ms CPU): the read keeps the record in MEMORY and each
  following alarm tick seals it to ONE station (an ECIES entry is per station; a
  church-sized roster is about 3 to 4 ms to one station under Node,
  `test/stationfeeds.test.js` prints it); when every station has its entry the bundle
  is stored and the plaintext dropped. A restarted object reads again. What rests is
  ciphertext sealed to the stations' keys only: never the state key, never the history
  key (the medical notes rule).

A job's bundle must be sealed to **every** registered station and nobody else
(`Stations.checkBundle`): a missing station answers 409
`{reason: 'stations-changed', stations}` and the client reseals, so a job is
never unreadable to a station about to lease it. Medical notes are sealed ONLY
to station keys, never to the history key (`sealRow` refuses a record with a
medical key).

## 5. The desk page (the Worker's claim API and the page are BUILT)

Our check-in page, awana.kvbchurch.org/checkin (phones, tablets and the desk,
one page since 2026-10-12; `/desk` 301s there; the page is
`printer/print-server/public/phone.html`, its transport
`site/checkin/desk-transport.js`), and the TwoTimTwo page fallback. "The desk
page" below is that page. The desk page derives keys at sign-in, fetches `/v1/stations` and
`/v1/history/key`, and seals before it posts. The handlers are thin: the
behaviour is `desk.js`, which the page calls through these routes.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/desk/roster` **BUILT** | session | | `awayReady: true` and per child `away` (not seen on either of the last two club nights) once both are known (recent.js, owner 2026-10-15); per child `usual` (minutes after local midnight, rounded) = its average first-seen time over this season's club nights before today (season from August 1; nights the watcher saw live only), absent when never timed (recent.js `usualOf`, owner 2026-10-15); on a day with no club (a TEST DAY since 2026-10-15, below): the same roster read from TwoTimTwo plus `testDay: {today, next, meeting}`; otherwise tonight's check-in page roster `{readAt, stale?, restored?, calendarId?, kids: [{clubberId, first, last, club, clubId, checkedIn}], familiesAt?}` (no medical data; plaintext over TLS, from the last read, held in memory and kept SEALED in storage for the night, see "The held page across a restart" below). After a restart, a page read back from storage is the answer at once, `restored: true` (not `stale`: the page's "TwoTimTwo is not answering" note is for a failed read), and the watcher's alarm reads a fresh one in its next free slot. A page at most 30 s old (`CHECKIN_PAGE_TTL_MS`) is the answer; the watcher's alarm reads it ahead in a free slot while pages poll (pages poll every 15 s), else the request reads it through the read clock, waiting its turn up to 20 s; a clock booked past that answers the last read marked `stale`, or 429 `{reason: 'read-busy', retryAfterMs}` with none. `familiesAt`: when the Worker's household list was read (a page that sees it move asks `/v1/desk/families` again); `calendarId`: tonight's TwoTimTwo meeting (digits only, absent when the page did not carry one), for the page's Record keeping button (owner 2026-10-22) |
| `GET /v1/desk/families` **BUILT** | session | | `{households: string[][], familiesAt?, familiesError?}`: TwoTimTwo's households (names only, two or more active children each), one read of the export per 30 minutes through the read clock, kept in memory only (`families.js`). A child the roster or the report names that the export does not list at all (a family registered tonight) makes the watcher re-read it in a free slot: at most one such read every 5 s and at most once per unknown child per night; `familiesAt` then moves; a failed read is `[]` plus a fixed `familiesError` code (kept five minutes), a clock turn-away is 429 `{reason: 'read-busy', retryAfterMs}` and not kept. The roster answer also carries `items: {bible: [club], friend: [club]}` (which clubs offer them, from the page it already read) |
| `POST /v1/desk/checkin` **BUILT** | session | `{night, clubberId \| visitor: {first, last, club}, items, friendName?, historyRow: Row, job: Bundle \| null}`; `friendName` (the friend's first name, cleaned to 24 characters) is kept only with `Friend` in `items` and goes ONLY to the 6:30 BARF list (`friends.js`, sealed under the Worker's key for 3 days, exactly what the phone path sent); `night` is the church's local date (else 400 `wrong-night`); `items` is `{Bible?, Friend?}` or `['Bible', 'Friend']`; `job.id` is the jobId, `job.kind` is `print-job`, `job.night` is `night`; `job` may be null only while no station is registered | see below |
| `POST /v1/desk/undo` **BUILT** | session | `{night, clubberId \| visitor, historyRow}` | TwoTimTwo's undo (`checkinclubberundo`, accepted on "(checkin undone)"), then the claim goes `undone` (gen + 1), every unprinted job of that child is dropped, and a TwoTimTwo-page check-in of theirs still waiting on the watcher's backlog is forgotten (`adopt.forget`), so it is never adopted: `{ok, droppedJobs}`. A refusal is 409 `{reason}`, a timeout 504 `{reason: 'unsure'}`: nothing is changed here, and the watcher settles what TwoTimTwo has |
| `POST /v1/desk/checkout` **BUILT** | session | `{night, clubberId \| visitor, historyRow}` | TwoTimTwo check-out (accepted only on "OK"): `{ok}`. The claim is left as it is |
| `GET /v1/desk/tonight` **BUILT (P5)** | session | | `{night, source: 'report' \| 'history', checkedIn, checkedOut, byClub, reportAgeMs, enabled}`: `authoritativeTonight()` from the Worker's own state (the shared module, not a port; section 8). Answers in shadow mode too, so the owner can compare it with the laptop's count |

**Test days** (BUILT, `desk.js` TEST DAYS; owner 2026-10-15: "I still want to be able
to check people in when it's not Wednesday ... I want to test and then just hit the undo
button. I want it to be a real test", "Auto-undo overnight"). This REPLACES the desk's
roster/check-in/undo refusals below: on a day with no club the roster reads the page and
answers `testDay`; `POST /v1/desk/checkin` and `/v1/desk/undo` are real (TwoTimTwo,
claim, label), posted into the meeting TwoTimTwo shows (its next one) with `testDay` on
the write so the client's guard lets them through, answer `testDay: true`, and fire NO
hooks (no history row, no count, no book). Each test check-in is kept sealed
(`desk:testday`: night, clubber id, meeting id); a hand undo removes it; the cron after
that night (`sweepTestDay`, the 6-hourly run, about 2 am Eastern) undoes the rest on
TwoTimTwo (3 tries each, then logged). Check-out and the BARF routes keep the
`no-club` refusal. The page shows a
yellow strip and no Check out.

**No club tonight** (BUILT, `desk.js` + `clubday.js`; owner 2026-10-13, after
/checkin sat on "Reading the roster..." on a Monday evening while the Worker
tried TwoTimTwo, whose check-in page on such a day shows some other meeting: a
tap would check a child into it). A club day is decided by THE club-night rule,
`shared/clubNight.js` `clubNightToday` (the one the TVs and the KVBC
Awana app use), given `shared/schedule.json` (bundled at deploy: its time
zone, meeting day and `specialDates`, so a `noClub` date is never a club day and
a special meeting with its own `windows` is one) and the calendar the Worker
keeps (storage `calendar`: an extra club night it lists is a club day, a
cancelled one is not, a date past its last event is past the season). It is the
WHOLE local day, midnight to midnight in the church's zone, not only the watch
window (early arrivals, set-up). On any other day: `GET /v1/desk/roster` answers
at once `{noClub: true, today, next, readAt, kids: [], items: {bible: [],
friend: []}}` (`today` and `next` are YYYY-MM-DD in the church's zone; `next` is
the next club day within 120 days, `null` when none is known, e.g. past the
season), reads nothing and does not mark the roster wanted (so the alarm reads
nothing ahead either); `POST /v1/desk/checkin|undo|checkout` and `POST
/v1/desk/barf-late` (its recheck too) answer 409 `{ok: false, reason: 'no-club',
today, next}` right after the `wrong-night` check (unchanged, first), before any
read, claim, job or post. **Rehearsal** goes through as before: while the print
station's rehearsal mode is on (armed on the laptop from /settings, Printing →
At the laptop; the station sends `rehearsal` in `POST /v1/station/extras` on a
change and every minute or two; `publisher.js rehearsing()`: heard within 5
minutes, memory only, so a laptop gone away armed, or a restart, ends it until
the next post) every route behaves as on a club day. The page shows one note,
"No club tonight" and "Next club night: Wednesday, October 14", and asks again
every 60 s (desk-transport.js maps `no-club` to `DeskError` `no-club`, "There is
no club tonight."). The rule lives in ONE place, `watcher.js clubToday()` (the
desk asks it), and covers every TwoTimTwo write. The older cloud check-in paths
(`POST /v1/cloud/checkin` and the relayed phone check-in of `/checkin/classic`)
were deleted with the laptop relay (2026-10-16): the desk's routes are the only
check-in writes. Under every entry, the TwoTimTwo client's own check-in, undo and
check-out posts ask again (`watcher.clientFor` gives it a `writeGuard`) and are
refused `no-club` unsent, so a path added later cannot post into another
meeting. `test/noclub.test.js`.

Since 2026-10-12 (owner) the page sends no `visitor`: a child not on the list gets
a walk-in name tag (a `reprint:` job on `/print-oneoff`, never counted). The
Worker keeps the `visitor` shape (and `visitorTag`) unchanged; nothing else sends it.

**`POST /v1/desk/checkin`, in order** (nothing is checked-and-set across the
network call):

1. **Fail closed.** No `historyRow` of the Row shape for tonight, or (with
   stations registered) no `job` sealed to exactly the registered stations:
   nothing is written, 400 `{reason: 'unsealed', what}`, or 409
   `{reason: 'stations-changed', stations}`.
2. **Claim** the child: `identityTag` for a clubber id, `visitorTag` for a
   visitor. A child already claimed answers 200 `{ok: true, already: true,
   state, jobId}` and nothing is posted twice, from this desk or a second one.
3. The `job` is stored **with** the claim (not leasable while the claim is
   `checking`).
4. **Post to TwoTimTwo** (a visitor is not on TwoTimTwo: no post). Success, or
   TwoTimTwo already having the child ("already checked in"), settles the claim
   `queued`. A definite refusal releases the claim and drops the job: 409
   `{reason}`. A timeout or network error is AMBIGUOUS (TwoTimTwo may have it):
   the claim is released, the job dropped, 504 `{reason: 'unsure', retry: true}`;
   if TwoTimTwo did record it, the watcher finds the child on the report and
   claims and prints it itself. If the watcher already PROMOTED this claim to
   `queued` while the post was out (slow, failed or refused alike), TwoTimTwo
   has the child: the job is kept, the hooks fire and the answer is the
   ordinary success, the same as a promoted claim at the settle.
5. **Hooks.** `desk.hooks.afterCheckin / afterUndo / afterCheckout` are arrays
   of functions the history (P6, registered) and the count (P5, `publisher.js`,
   registered) modules push to; each gets
   `{night, tag, clubberId?, gen, jobId, club, name, visitor, historyRow, source}` (`name`
   is in memory for the call; the count keeps only the FIRST name, sealed: section 8). A hook
   that throws never fails the check-in. The answer is `{ok, already: false, jobId, gen, history: 'hooked'}`:
   the sealed row is stored (section 3), counted in `night_summary`, and
   ciphertext only. The `historyRow` is **sealed by the desk page, never the
   Worker**; `desk.checkRow` (history.js) accepts only a row of the Row shape for
   tonight under the current history `kid`.

**The print job the desk page seals** (`job`, a Bundle of `kind: 'print-job'`,
`id` = the jobId, one `to` entry per registered station). Its sealed record is
exactly what the print role runs:
`{route: '/print', body: {name, clubName, clubberId?, visitor?, friend?, friendName?}, clubberId, source: 'desk'}` (`body` is the print server's own `POST /print` body: `name` is split there, a visitor has no `clubberId` and `visitor: true`; Bible is an `items` flag for TwoTimTwo and is not a print field).
`route` is one of the print server's own print routes (`/print`, `/reprint`,
`/print-barf-bags`, `/print-barf-tag` (9.3.1+, 5.1), `/print-custom`, `/print-oneoff`,
`/print-leader`, `/print-award`, `/print-welcome` (9.4.8+: the `/checkin/ym` check-in, the
same body as `/print`, the TV's welcome and the history row with NO label; owner 2026-10-15)),
`body` that route's own JSON. The page does NOT know the claim's
`gen` (the Worker assigns it): the lease carries it, plaintext (section 6), and
the print role uses that over any `gen` in the record. The Worker adds
`cloud: true` / `regen` itself on the print server side; the page never sends
them.

**A check-in never waits for a read** (owner 2026-10-12: "When someone is
checking in a child it should be instantaneous as much as possible, never a
wait"; TwoTimTwo still confirms before the label prints, unless EARLY below). What check-in, undo
and check-out need from the check-in page (the meeting's `calendar_id`, the
items and their clubs, each child's club) does not change within a meeting:
the desk keeps the page for the whole club night (`hasNightPage`), warmed by
the watcher when the watch window opens (and again after a restart) and
refreshed by the roster's reads. A desk action uses it and reads nothing. Only
with nothing held for tonight, or a child the held page does not list, does it
read, and then URGENT: the head of the read queue, ahead of every queued
roster, households, Checkout-page or report read, never inside 5 s of a read
already started (`readbudget.js`). A post that meets a lapsed session (the
login form) signs in again at the head of the queue and is made once more
(`TwoTimTwoClient.write`, `{desk: true}`).

Read failures on the way answer 429 `{reason: 'read-busy', retryAfterMs}`,
502 `{reason: 'twotimtwo-unreadable'}` or 503 `{reason: 'not-configured'}`.

**The held page across a restart** (BUILT, `desk.js`; owner 2026-10-12, after
/checkin sat on "Reading the roster..." past a Worker deploy: every deploy
empties the object's memory, and a cold read waits for the clock and a fresh
TwoTimTwo sign-in, about a minute). After each read (the desk's, the roster's
read ahead, the watcher's warm read) the page held is written to storage as
`desk:page`: ONE blob sealed under the state key (`watcher.js sealState`, as
`cloud:snap` and `tonight:book`), holding `{at, night, page}` where `page` is
exactly what the desk reads (`compactPage`: `calendarId`, the items `{id,
clubs, automatic, label}`, per child `{clubberId, clubId, name, club,
checkedIn}`). Written only while the watch window is open, at most once a
minute unless the list or a checked-in mark moved (bounded writes), never
over 120 KB (300 children are about 52 KB; a bigger page is not written at
all, never cut down). A new object reads it back once, lazily, on the first
roster or desk call: only when it is tonight's (`churchNight`), opens, and is
under 6 hours old; another night's, an older one, or one that will not open is
deleted and the call goes on as before, never an error. A look that could not
run yet (cloud check-in off, no TwoTimTwo secret, a storage error) is not the
one look: it is tried again on a later call, at most once a minute, so a mode
turned back on mid-evening still finds the page. A restored page counts
as held (`hasNightPage`): desk actions read nothing, and `rosterRefreshInMs()`
is 0, so the alarm's next free slot replaces it with a fresh read (no read is
started from the request path). A failed read with a restored copy in hand is
the ordinary `stale`. Deleted when the watch window closes (the watcher's
end-of-night purge, with `tonight:book`; also `arm()` from the cron with the
watcher switched off), so it never reaches the next night.

**Privacy (owner may veto):** this puts a sealed copy of tonight's whole
check-in page roster at rest in the Worker's storage until the window closes:
every child the page lists (all active clubbers, not only those who came),
with clubber id, FULL name, club and checked-in mark. It is the pattern of
`cloud:snap` (ids and clubs) and `tonight:book` (first names), but it ALSO
keeps LAST names at rest, sealed, for the whole roster, which nothing did
before (the friends list keeps full names only of children who brought a
friend, and the print backlog only for seconds). Storage alone opens nothing
(the key comes from the TwoTimTwo password secret); no plaintext name or id is
stored (`test/deskpage.test.js`).

**The claim ledger** (`ledger.js`): `checking` (60 s, `CHECKING_TTL_MS`) ->
`queued` -> `printed`, or `undone`. `gen` only goes up: undo (or the child
vanishing from the report) bumps it, and so does checking the child in again;
a ttl-expired `checking` is taken over at gen + 1, so the old attempt cannot
settle. A claim a failed post releases goes `undone` at the same gen (never
deleted, so a gen is never reused). Every check-and-set is one synchronous step
in memory with a write-through to Durable Object storage, loaded once after a
restart. Claims are purged when the watch window closes (`adopt.endOfNight`).

**The TwoTimTwo page fallback** (BUILT in the watcher, `adopt.js`, switched by
`CLOUD_PRINT = "on"`). A check-in made on TwoTimTwo's own page is seen by the
watcher as a child newly on the report:

- no claim (or an undone one): claim `source: 'ttt'` (gen + 1 over an undone
  one) and a job **sealed to the stations in the Worker** with
  `sealForStations`, record `{route: '/print', body: {name, clubName?,
  clubberId}, clubberId, gen, source: 'ttt'}` (`adopt.js printRecord`: the same
  record the desk page's jobs carry, with the claim's gen; the owner's
  2026-10-12 decision, which supersedes the earlier `raw`-leased design). The
  PRINT ROLE then writes the `checkin` history row for it (`source: 'ttt'`,
  section 3) when it prints, since the Worker cannot seal one;
- a `checking` claim (the desk's post went through, its answer was lost):
  promoted to `queued`, its stored job prints;
- a claim already `queued` / `printed`: nothing;
- gone from the report (an applied read only): `queued` / `printed` -> `undone`,
  gen + 1, the unprinted job dropped.

**CPU on the free plan (10 ms per invocation).** One seal is ~2.6 to 4.2 ms for
3 stations (Node; `test/adopt.test.js` measures it). The report read only does
the cheap part (an HMAC per child) and puts the child on a backlog sealed under
the Worker's state key (it holds the name); **at most one job is sealed per
alarm tick or per `GET /v1/print/next`** (`SEAL_PER_TICK = 1`), and while any
wait the watcher asks for another tick `SPILL_MS` (1 s) later. With no station
registered the job waits as a `raw` body (sealed under the state key; the Worker's
own, never leased and never shown to a station) and `drain()` seals it to the
stations once one registers. Brought a friend: a child the report marks Brought a friend gets `friend: true` in the
job body, so the station also prints the BARFED tag on a BARF night (section 8, "BARF on
the TwoTimTwo-page fallback").

**Early labels** (BUILT, `desk.js`; owner 2026-10-15: "labels print sooner ... before
TwoTimTwo processes", "only print sooner when safe", "last 3 went fine"). The desk keeps the
last `EARLY_AFTER` (3) posts' outcomes in memory; while all went through first time in under
`EARLY_FAST_MS` (10 s), a check-in's job is stored `early` and may be leased while its claim
is still `checking` (`printq.verdict`). A station's done on a `checking` claim marks it
`printedEarly` (`settle`/`promote` then make it `printed`). When the post fails: a job no
station leased is dropped and the claim released as ever; a leased or done one stays, the
claim goes live (`queued`, or `printed`) with `recheck: {bible, friend, early: true}`
(`ledger.keepForRecheck`; never undone by the report's gap, never adopted), and the answer is
the refusal with `printed: true` (same status). The next `POST /v1/desk/checkin` of that child
is the post alone (`desk.recheckEarly`): no new job, success clears `recheck`, fires the hooks
(history row, count) and answers `{ok, already: false, recheck: true, jobId, gen}`; a failure is
`printed: true` again. The page retries a `printed` failure by itself unless it is a flat
refusal (`CLAUDE.md` "ONE check-in page"). Tests `test/early.test.js`.

### 5.1 A late BARF friend (BUILT, `barf.js`; owner 2026-10-12)

A child already checked in tonight brought a friend after all. The page's green
BARF button (shown only on a BARF night) picks the child and the friend's first
name; ONE Worker operation does the rest, so nothing prints, greets or counts twice.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/desk/barf` | session | | `{night, barfNight: true \| false \| null, friends: [clubberId], recheck: [{clubberId, items: {Bible, Friend: true}}], tagRoute, stations}`. `barfNight` = the church settings' `barfNights` (10.3) holds tonight, the station's own rule; `null` (the page hides the button) with no church settings or `CHURCH_SETTINGS` off. `friends`: children who already brought one tonight (the friends list and the applied report's YES). `tagRoute`: `/print-barf-tag` when EVERY registered station reports 9.3.1 or later, else `/print-custom` (what 9.3.0 runs: a job route it would refuse is never sent). `recheck`: children whose late-friend redo never took and who still wait to be checked in again (their claim is marked `recheck`), so a reloaded page shows the red line again. No TwoTimTwo read |
| `POST /v1/desk/barf-late` | session | `{night, clubberId, friendName, friendClub?, historyRow: Row (kind 'barf-friend'), tagJob: {jobId: 'reprint:<uuid>', bundle} \| null}`; `tagJob` sealed to every station (record `{route: tagRoute, body: {firstName, clubName}}` or `{route: '/print-custom', body: {text: 'BARFED! <first>'}}`), null only with no station | `{ok, checkedIn, items: {Bible, Friend: true}, jobId, history, reason?, tries?}` (below). 400 `wrong-night` / `no-child` / `no-friend-name` / `unsealed` (`what`); 409 `no-club` (section 5, "No club tonight"), `not-barf-night`, `already-friend`, `busy` (another operation, or a desk check-in being posted), `not-on-report`, `not-found`, `no-friend-item`, `no-attendance-item`, `stations-changed`; 429 / 502 / 503 as 5 |
| `POST /v1/desk/barf-late` (recheck) | session | `{night, clubberId, recheck: true, items}` (the `items` the failed answer gave) | the redo alone: `{ok, checkedIn, items, reason?}`. One urgent read of the check-in page first (never the page held for the night): a child TwoTimTwo already has is success with no post. No label, no list, no row |

In order: refuse early (above; the friend check and the mark are one synchronous
step per child); ONE report read on the 5 s read clock (section 7), URGENT like
every desk action's read (the head of the queue; the child must be on it; YES
under Bible is `items.Bible`); the check-in page is the one held for the night
(no read unless none is held, the child is not on it or it lacks the items; then one urgent read); **hold** the child on the report
(`watcher.hold`: every read until the hold ends lists them, memory only); TwoTimTwo's
undo (an ambiguous one is checked on the check-in page: still checked in = 504
`unsure`, nothing changed), then its check-in with the same items plus Brought a
friend, up to 3 tries (desk writes, no read slot; a lapsed session signs in again
urgently). So a watcher read in the gap sees no
child leave and none arrive: no claim undone (same gen, same state), no job
dropped, no TwoTimTwo-page check-in adopted, no greeting, the count unchanged.
Then, whatever the redo did: the BARF tag job is queued as a `reprint:` job
(no claim; the station journals it, at most once; nothing greets), the friend goes
on the friends list (`friends.record`: the 6:30 email and `bagNames`, the BARF
bags), the sealed row is kept (no `night_summary` line). A redo that took keeps
the hold 35 s more (`HOLD_AFTER_MS`: the report every 30 s, pushed back one
5 s slot at most, so at least one report read after the redo is read held); one that never took lets it go at once (the next read sees
the truth: the count down) and answers `checkedIn: false` with `reason`. The
claim stays live, marked `recheck` (the child's Bible, nothing named): the report's
gap never undoes it, nothing adopts the child as new, `GET /v1/desk/barf` lists them
(`recheck`), and a NORMAL desk check-in tap on them (`POST /v1/desk/checkin`) is the
re-check-in alone: `{ok, already: false, recheck: true, jobId: null, items}`, or 409
`not-checked-in-again` (still waiting); no claim, job, row or greeting. The page shows
"<Child> is NOT checked in on TwoTimTwo" and a one-tap recheck, which keeps (or makes:
queued, no job) the live claim and holds the child BEFORE its post, so the watcher never
adopts them as new; a recheck that went through clears `recheck`, a failed one leaves it
(a claim it made itself is undone again). The child's name tag is never reprinted.

## 6. Print (BUILT)

A station (`X-Station`) leases a job for **90 s** (`LEASE_MS`), prints it and says
done. **These five names are the only ones** (the first draft's `lease` / `ack` /
`hello` aliases were removed: nothing used them). The print role calls exactly
these (`job-puller.js`; the end-to-end test records every path it uses).

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/print/next?max=1..10` | station | | `{jobs: [{jobId, kind: 'checkin' \| 'reprint', night, gen, bundle, leaseUntil, attempt}], leaseMs: 90000}`. Sweeps expired leases back into the queue first; **drops** (never leases) a job whose claim is undone, on another `gen`, already printed, or older than two hours; skips a job whose claim is still `checking`, and one with no bundle yet; oldest first. Seals at most one waiting TwoTimTwo-page job first. `bundle` is the station-sealed job (section 5 for its record); `gen` is the claim's generation in plaintext |
| `POST /v1/print/done` | station | `{jobId, result?: 'printed' \| 'already-spooled'}` | `{ok, already}`. Idempotent: a job already done, or gone (undone, purged) answers ok. `printed` marks the claim `printed` if the job's gen is still the claim's. `already-spooled` (the station journalled the jobId and did not print again) completes the job and raises `checkThePrinter` |
| `POST /v1/print/failed` | station | `{jobId, error?: <short code a-z0-9->}` (any other text is stored as `failed`) | `{ok, state}`: the job is free for another lease at once; after five failures it is `dead` and shows on the status. A job no station can ever run (`no-payload`, `bundle-id-mismatch`, `route-not-allowed`, `stale-night`: `MALFORMED_CODES`, the puller's `MALFORMED`) is `dead` at once, and the station does not pause for it |
| `POST /v1/print/heartbeat` | station | `{jobId?, printer?: {state, detail?}, lastLabelAt?}` every 30 s, and every 20 s while a job prints | without `jobId`: `{ok: true, looked?: [jobId]}` (13.0.0: the jobs of this station that someone looked at from the desk or the settings page, on every beat until the station says `ok`; it clears exactly those in its own journal); with `jobId`: `{ok: true, leaseUntil}` **extends the lease to now + 90 s**, or `{ok: false, reason}` where `unknown` (dropped: stop), `done`, `stale`, `other` (another station holds it). The printer state (`ok busy offline error paper unknown`; anything else is `unknown`) and `lastSeenAt` are noted for the status. The print role reports a label that may not have come out as `error` with `detail`, and `ok` only when none is waiting to be looked at: an `ok` drops the CHECK THE PRINTER flags of the jobs this station printed. `lastLabelAt` (13.0.0, optional: an app before it never sends it): the ISO time the last label really came out, a time only, never a name; kept only if it is an exact UTC time, not in the future and under 2 days old, and only the newer one is kept; a beat whose `version` is another one and that carries no time drops it (gone back to an app that never sends it). It adds no request and no write of its own: it is stored with the once-a-minute `lastSeenAt` write |
| `GET /v1/print/status` | session | | `{queued, leased, done, dead, waitingToSeal, checkThePrinter: [jobId], dropped: {stale, expired}, claims: {checking, queued, printed, undone}, pendingToSeal, labelsLost, cloudPrint, stations: [{stationId, name, lastSeenAt, printer, lastLabelAt?}]}` (`lastLabelAt` only once the station has sent one: the desk's printer line says "Last label 6:14 pm"). Counts and random ids only. `labelsLost`: tonight's children checked in on TwoTimTwo's page whose print job was given up on after 3 tries (adopt.js): they have NO label; a number only, memory only (a restart forgets it), 0 on a new night |
| `POST /v1/print/looked` | session | `{jobIds?: [jobId]}` (13.0.0: the jobs the page's line was about; an empty list = only a station's own word), or `{jobId?}`; neither, or no body = everything (the settings page, a check-in page opened before 13.0.0). Anything else is 400 | "I looked at it" from any computer: drops the CHECK THE PRINTER flag of those jobs (or all) and shows a station whose own latch is up (`error`, detail `A label may not have come out`) as `ok` until it reports `ok` itself; so does the station a cleared job was printed on, when that word has not come yet. A station with another flagged job left is not hidden, and with a list of jobs only their own stations are. Jobs are untouched; the laptop hears of it with its next beat (`looked`, the heartbeat above). `{ok, cleared, stations}` |
| `POST /v1/print/reprint` | session | `{jobId: 'reprint:<uuid>', bundle}` sealed to every station, `kind` `print-job`, `night` tonight | a reprint job: bypasses the claims entirely. `{ok, jobId, existing}` |

**The wake-up call** (BUILT, owner 2026-10-15). A station also opens the live channel
as itself, `GET /v1/live?session=<its session>&station=<stationId>` (WebSocket; the id
matches `[A-Za-z0-9._-]{8,64}`): that socket gets NO catch-up frames and hears only
`{e: 'changed', d: {what: 'print'}}`, sent to station sockets alone (index.js
`ringStations`) whenever a label could be leased now (`printq.readyCount() > 0`,
`SyncCore.wakeStations`): after a 200 POST on `/v1/desk/*`, `/v1/print/reprint` or
`/v1/cloud/*`, after each alarm tick, and from the desk right after an early job is
stored. The station then leases at once (`?max=10`); its 5 s poll stays the fallback.
Counts only: the ring names nobody and reads nothing from TwoTimTwo.

**Job ids.** A check-in job's id is its bundle's `id` (22 base64url
characters); a reprint's `jobId` is `reprint:<uuid>` while its bundle keeps a
22-character id (the AAD format): the print role checks `bundle.id === jobId`
for a check-in only. A job is the same station-pad sealed bundle everywhere.

**What the print role does with a job** (`job-puller.js`): opens the bundle with
its station key, takes the record `{route, body, clubberId?, gen?, source?}`,
refuses a route outside the print routes, and runs it on its own print server
from loopback, so every old rule applies. For `/print` it sets `cloud: true`,
`cloudJob: <jobId>` (the greeting the print makes goes to the Worker with the job,
section 8) and, when the lease's `gen` is above 1 (an undo and a new check-in),
`regen: true`, which tells the print server's own duplicate rules that this is a
NEW tag.

**GEN SEMANTICS (one place).** A claim's `gen` starts at 1 and only goes up: an
undo (or the child vanishing from TwoTimTwo's report) makes it `undone` at
gen + 1, and the next claim of that child takes gen + 1 again, so a first
check-in, an undo and a second check-in are gens 1, then 3. A job carries the
gen it was made for; the Worker leases it only while the claim is `queued` at
that gen. The print role takes the gen from the LEASE (the Worker's truth;
a `gen` inside the sealed record is a fallback), and journals `night:clubberId:gen`
as one tag, so two jobs of one generation print once and a later generation
prints again.

**At most once** (the print role's side; no label twice is worse than a missing
one). The station journals every jobId BEFORE it touches the printer
(`print-journal.json`): `spooling`, then `printed`. A job it already holds is
never printed again: it acks `printed` (it came out) or `already-spooled` (it was
mid-print or its outcome is unknown) and the Worker raises "check the printer"
for the latter. A print that gets no answer is unknown, never retried; only a
definite refusal from the print route is `failed` and may run again. An ack that
does not get through is retried every round, never reprinted: **a lost ack plus a
restart plus a lease that expired does not print a second label** (the Worker
offers the job again, the journal says it printed). A lease that is never
renewed or finished goes back to the queue, so a second station can print it;
the journal cannot stop that across stations, which is why a job is leased to one
at a time. A 404 / 409 / 410 on an ack means the Worker dropped the job (an
undo): the station ends it quietly.

## 7. Adding routes, the read clock, the switches (BUILT)

- **The registry** (`registry.js`): a module adds its routes with
  `registry.add(method, '/v1/path/:param', 'public'|'session'|'station', handler)`
  and ONE line in SyncCore's constructor (`mountCheckin(this.registry, this)`;
  `mountHistory(this.registry, this)` beside it). `sync.js` checks the auth level
  (`runRoute`), so a handler only sees a valid session, or a valid session plus
  a registered station (`ctx.stationId`); a handler gets `{core, request, url,
  params, ip, stationId, body}` and returns `json(...)` / `fail(...)` from
  `http.js`. A method + pattern registers once: a second add throws.
- **The read clock** (`readbudget.js`): every TwoTimTwo page GET (the watcher's
  report, the desk, the phone page, the check-in, check-out and household
  pages) takes a slot through `TwoTimTwoClient.page(path, {waitMs, kind})`. One
  read every 5 s in all (the vendor's limit; 15 s from 2026-10-12 while the
  laptop's extension tab still read, 5 s since it was retired), so 12 a minute. A caller says how long it
  will queue (`waitMs`): 0 for the watcher's own reads (it skips its turn),
  `INTERACTIVE_WAIT_MS` (20 s, more than one slot) for a desk or phone request,
  and a refusal is `{error: 'read-busy', retryAfterMs}`. **How the 12 slots are
  shared:** the watcher's report every 30 s (`WATCH_INTERVAL_MS`; every 10 s from 5:00 to 6:00 pm Eastern, `WATCH_FAST_MS`, owner 2026-11-04); the watcher
  RESERVES its next report's moment, so every other read keeps a slot clear of
  it and between two reports (30 s) the slots go report, other x5 (5, 10, 15, 20,
  25 s), report. A waiting request that could
  not otherwise be served may take the reserved slot once (the report then reads
  5 s later: at worst 35 s apart, never starved). The watcher's alarm hands out
  the other slot, in this order: tonight's check-in page once (warms the desk),
  a households catch-up (an unknown child), the Checkout page (once a minute
  all club night whatever `YM_CHECKOUT` says, and on to midnight while the youth
  check-out is due, section 9), the roster's check-in page read ahead while pages
  poll. Outside the window, and never ahead of any of these, the trends
  back-fill (section 3) reads one season in a free slot. Reads a minute: at 6:00 pm report 2 + roster page 2 + Checkout page 1 = 5 of the 12 slots
  (the rest are free); at 7:30 pm report 2 + Checkout page 1 + roster page 2 = 5
  (a poll that finds the page older than 30 s reads it itself, waiting its turn).
  **The stations' feeds** (`stationfeeds.js`, section 4; owner 2026-10-16) share the
  same "other" slot, never the report's: the roster export (`/clubber/csv`, about one
  read an hour in the window, once a day outside it, or when a station asks with no
  copy) goes right after the Checkout page and AHEAD of the roster's read-ahead (it is
  what every label's allergies come from: one slot an hour); in club hours the meeting
  report (`/meeting/report`, every 5 minutes) and a completed-books pass (one club per
  slot, 5 reads every 10 minutes) come AFTER the read-ahead and the sealing, in a slot
  nothing above wanted, unless one has waited twice its turn (10 / 20 minutes), when it
  too goes ahead of the read-ahead. So at 6:00 pm with /checkin polling: report 2 +
  roster page about 2 + meeting and books about 0.6 a minute, about 4.6 reads a
  minute of the 12 the clock allows, never closer than 5 s. The seals of the roster and books (one station per tick) and of an award
  slip are CPU work in the tick after the read, beside `adopt.drain`, never a read.
  Outside the window the alarm's only feed is the roster (once a day), ahead of the
  trends back-fill. After a restart the page comes back sealed from storage (`desk:page`, section 5), so the
  first roster poll is answered at once and the next free slot refreshes it. A desk action's read (only with nothing
  held, section 5) is URGENT: the head of the queue (queued reads give way and
  book again), never inside 5 s of a read already started. The clock survives
  a restart (`read:next` in storage). The sign-in takes slots too, one per
  request (the form, the login post, its redirect), and so does every redirect
  hop: the first request of a call queues for the caller's `waitMs`, the rest
  behind it (`FOLLOW_WAIT_MS`, 25 s, as `priority` reads that ignore the
  reservation; a desk action's stay URGENT). Sign-ins are shared: a caller that
  finds one under way waits for it. A sign-in that
  meets TwoTimTwo down (5xx) or no network backs off 30 s, 1, 2, then 5 minutes
  (`DOWN_BACKOFF_MS`; answered `twotimtwo-down` with `retryAfterMs` meanwhile; a
  refused password keeps its own 5 / 15 / 60 minutes). The check-in, undo and
  check-out posts themselves are writes and take no slot.
- **Switches** (`wrangler.toml [vars]` are the DEFAULTS since the settings
  overhaul: a stored switch overrides one at runtime, section 10.2):
  `CLOUD_PRINT` (jobs for TwoTimTwo-page check-ins) and `SINGLE_PUBLISHER`
  (in cloud mode the Worker publishes `tally`, `tonight` and the still-here
  list itself, and `POST /v1/publish` drops the laptop's `tally`, `tonight`,
  `checkout` and `checkin` frames with 200 `{dropped: true}`, except the one
  greeting per print job a station sends; section 8). `YM_CHECKOUT` (the
  Worker does the Trek/Journey youth check-out; section 9).

## 8. The one publisher (P5: BUILT)

`src/tonight.js` (the book), `src/publisher.js` (frames, timing, the gate and
three routes), `src/frames.js` (the printer's frame shapes), and the shared
rules `shared/tonight.js` + `shared/pickup.js` (the print server runs
the same source through generated copies, `scripts/shared-copies.mjs`:
`authoritativeTonight`, `tonightHereNow`, the identity keys, `reportIsPartial`,
`massUndoRefused`, the pickup list). With `SINGLE_PUBLISHER = "off"` the Worker
still counts (the shadow night's comparison) but publishes nothing and keeps no
first name.

**What is published, and when** (the printer's own rules):

| Frame | Shape | Sealed | When |
| --- | --- | --- | --- |
| `tally` | `{counts, total, at, season?, rehearsal?}` | plaintext numbers | on a change (an applied report, a desk check-in, undo, check-out) and every minute while the watch window is open |
| `tonight` | `{checkedIn, booksCompleted, awardsEarned, friendsBrought, at}` | plaintext numbers | with the tally |
| `checkout` | `{entries: [{firstName, club}], at, printed}` (the still-here list, at most 60, filtered by `pickupClubs`: default every club but Trek and Journey) | **sealed** with the display key, padded on the printer's ladder | inside the window only (60 minutes before the club window to 60 after, `watchWindow`, pinned to the printer's `TALLY_LEAD_MIN` / `TALLY_GRACE_MIN`), on a change (never two within 2 s) and every minute |
| `checkin` | the printer's greeting (birthday, first-timer, milestone, welcome back) | sealed, padded to 512 | by the STATION, once per print job (below) |

**Where the Worker gets each number.** The count comes from its own state, the
applied report (never a partial one or one the mass-undo guard refused: the same
`reportIsPartial` / `massUndoRefused` as the printer's reconcile) plus the desk's
marks (a desk undo beats a report that still lists the child; a check-out takes
the child off; a desk check-in ticks the count before the next read), run through
the shared `authoritativeTonight()`: report when fresh (12 minutes) else the
night's own rows, unregistered visitors only while no report is fresh. What the
Worker cannot know is the print server's: the Screen season and rehearsal flag
that ride the tally, and the pickup list's clubs. The station tells it, plaintext
and non-personal: `POST /v1/station/extras` (station) `{season?, rehearsal?,
pickupClubs?}`, sent every minute and on a change; the books and awards counts
come from the laptop's `tonight` frame the gate drops (it remembers those two
numbers) and, since 2026-10-16, from the Worker's own read of TwoTimTwo's meeting
report (`stationfeeds.js`, every 5 minutes in club hours, the extension's
`parseMeetingReportCsv` rule for rule: a column whose header says "award" counts an
award, "book"/"section" a book; a failed read keeps the last counts). **Award slips**
(BUILT): each row with a name under such a column is one slip, `{name, clubName,
award: <the column's header>}`, at most once per child and award a night (an HMAC tag
of the night, name and award in `awards:slipped`), at most 10 new a read, at most 40
slips tagged a read (`SLIPS_PER_READ_MAX`: the free plan's 10 ms of CPU; a longer report
is walked in turns from where the last read stopped, and the HMAC key is imported once), queued as a
REPRINT-kind job (`reprint:<uuid>`, section 6) whose sealed record is `{route:
'/print-award', body: {name, clubName, award}}` (the print role's `JOB_PULL_ROUTES`
already has it). Slips print from the Worker only once every LIVE registered station
reports KVBC Awana 10.0.0 or newer in its heartbeat (`FEEDS_FROM_VERSION`): until then
the extension prints its own, and each slip the Worker sees is only marked. A station
not heard from (its `lastSeenAt`, else its `registeredAt`) for 7 days
(`STALE_STATION_MS`) is ignored, so a laptop that went away on 9.x never holds them
for good (owner review 2026-10-16). While tonight's slips are held, `GET
/v1/cloud/status` `stationFeeds.handOver` carries `{slipsHeld, oldStations:
[{stationId, name, version}]}` and the overview's `feeds` part (section 10.6) the
names and versions, which /settings Tonight's "Needs a look" words as "Award slips
are waiting: station <name> is on an old app". NOTE: the
meeting report's documented header (`"HBGroup","Clubber","Book","Unit","Award","Note"`,
printer/docs/TWOTIMTWO.md 8.1) has no name column the extension's rule knows
("Clubber" is not "Name" / "Clubber Name" / First + Last), so on that layout the counts
are read and no slip is made, as the extension did; widening the rule is the owner's call
(a "Book" column holds every child's current book, which would be a slip per child). `GET /v1/publisher/status` (session) is counts and times only.
Check-outs made by hand on TwoTimTwo's Checkout page (owner 2026-10-15): `POST
/v1/station/checked-out` (station) `{date, clubberIds}` = the extension's list of
children who left that page tonight (print server `sendCheckedOut`, whenever it
grows): each id (digits, max 500) not already out and whose claim is not `undone`
goes off tonight's book (`book.checkout`, as a desk check-out), then one
`publishDue`. `{ok, applied}`; another night's date or a closed watch window
applies nothing (`reason: 'other-night' | 'window-closed'`). Since 2026-10-16 the
Worker sees the same check-outs itself (section 9: its own Checkout page reads), through
the same rule (`Publisher.checkedOut`), so the station's post and the Worker's read of
one child are one check-out.

**Names in the still-here list and the greeting: the design.** The Worker cannot
read names from history (sealed to the history key, which it never holds), and
the pickup board names first names, so something has to know tonight's first
names. Chosen:

- **Still-here: the Worker keeps tonight's FIRST names and clubs, sealed, for
  the night only.** `tonight:book` is one AES-GCM blob under the state key (HKDF
  from the TwoTimTwo password secret, as the watcher's snapshot and the claims'
  tags): a copy of the storage alone opens nothing. It holds the applied
  report's entries (clubber id, FIRST name, club) and the desk's rows (first
  name, club, a visitor's HMAC tag in place of a surname): never a last name,
  birthday, allergy or note. Purged with the claims when the watch window closes.
  It is written only when it changes and only while `SINGLE_PUBLISHER` is on
  (in shadow mode first names are not kept at all: ids and clubs are enough to
  count). Why this and not the station: the Worker already sees these names in
  memory for every check-in it prints or greets and for every report it reads;
  the book adds an at-rest, sealed, one-night copy, not a new reader. The
  station can restart, sleep or be unplugged mid-night, and the pickup list must
  not go quiet or stale with it; a still-here list built from the station's jobs
  would also miss every child already on the report when it started. This is the
  second sealed-names exception after the friend list (`friends.js`, 3 days),
  and the owner should read it as such (SECURITY.md says so).
- **Greeting: the station.** It opens the job, holds the roster and the history
  key, so only it can say birthday / first-timer / milestone. It publishes the
  sealed `checkin` through `POST /v1/publish` with `X-Station` and `X-Job: <jobId>`
  (the job it just printed); the gate lets it through if the station is registered
  and the job is tonight's check-in (not a reprint) and not yet greeted
  (`printq.greet`, one synchronous step, `greeted` on the job), and drops any
  other `checkin` (the laptop's, a retry, a second station's) with 200
  `{dropped: true, reason}`. So a child is greeted exactly once with everything
  the printer used to say, whether the desk page or TwoTimTwo's own page checked
  them in, and the Worker never opens or seals a name for a greeting.
- **Once per CHILD per night, whichever path printed** (review fix, 2026-10-12).
  A label the station prints with NO print job (the touch screen, a hand-made
  check-in on the laptop) greets as the station too, naming the child in the
  publish body: `POST /v1/publish {event: 'checkin', payload, greet: {clubberId}}`
  (or a visitor's `greet: {name, club}`; the id the roster knows wins). The gate
  turns it into the claim's own tag (`identityTag` / `visitorTag`) in memory and
  lets it through once. Every greeting, by job or by child, takes the child's tag
  in `publisher:greeted` (`{night, tags}`: HMACs only, never an id or a name; a new
  night or the end of the window clears it), so a second greeting for the same
  child is `{dropped: true, reason: 'already-greeted'}`. A cloud job that meets a
  label already printed tonight (`printedTonightFor` or the 45 s window) prints
  nothing and greets LATE: the same event the first label made (same `id`, so a
  screen that showed it drops it; a fresh welcome if this computer has none) with
  its `X-Job` and `late: true`. That is how a child whose first greeting the gate
  dropped (a print made without a station) is still greeted once.
  With `SINGLE_PUBLISHER` off the gate passes every greeting as before and drops
  only a `late` one (`reason: 'late'`: the laptop already greeted the child).
  Undo then a new check-in is the same child: not greeted again.
- The youth check-out: with `YM_CHECKOUT = "on"` the Worker does it itself and each
  child comes off this count (section 9). Off, the extension's sweep posts to the
  laptop only and such a child stays on the count here.

**BARF on the TwoTimTwo-page fallback.** The parsed report marks a child
`friend: true` when their row says YES under a Brought a friend column (the
extension's `friendsBrought` rule: the header is searched in every header row, the
cell must read YES). The job the watcher seals for such a child carries `friend: true` in
its `/print` body (`adopt.js printRecord`), so the station prints the BARFED tag after
the child's own on a BARF night (`isBarfNight()`, the church's `barfNights`, which the
print server keeps: the same place that already decides it for the desk and the phone)
and on no other night, with NO friend's name (TwoTimTwo's box has no name field; the tag
is the child's first name alone, as on the desk path). The Worker also records the child
for the 6:30 pm email (`friends.record`, friend's name empty), because a cloud job tells
the station not to report it again; a desk check-in with the Friend item ticked is
recorded the same way (the desk page's sealed job carries the friend's name to the
tag). The same flag counts in the `tonight` frame's `friendsBrought`.

## 9. The youth check-out (BUILT, `YM_CHECKOUT`)

`src/ymcheckout.js`, from the watcher's alarm (no second loop, no new route). The
extension's `ymSweep` rules exactly: club nights (`CLUB_NIGHTS`' weekday) from
**7:15 pm to midnight** Eastern (`YM_AT`; it runs on past the 9 pm watch window),
clubs **Trek and Journey** (`ymClubOf`: a substring of the lowercased club), every
child the watcher's LATEST applied report lists (handed over in memory; it reads
no report of its own), plus any such row the Checkout page lists. Each is checked
out with the Checkout page's own `POST /clubber/checkout` (`calendar_id` +
`clubber_id`, `TwoTimTwoClient.checkOut`), counted only on an exact `OK`; at most
**3 tries** a child a night (`YM_MAX_FAILS`; a signed-out answer is not a try), a
**done list** a night (the report keeps listing a child after a check-out).

- **Pace (owner, 2026-10-12): at most ONE post every 15 s** (`YM_CHECKOUT_GAP_MS`),
  a refused one included: the next allowed moment is claimed in memory in one
  synchronous step and written through (`ym:status.nextPostAt`) before the post, so
  a restart never bursts. Forty children take about ten minutes.
- **Reads.** The Checkout page (`GET /clubber/checkout`: `calendar_id` from its
  script, the date from `select#date`, rows `a.checkout[clubber_id]`) at most every
  60 s (`YM_PAGE_MS`) whenever `pageDue()`: **all club night** (`inClubHours`,
  `stationfeeds.js`: `CLUB_NIGHTS` start to end, 5:30 to 8 pm) **whatever
  `YM_CHECKOUT` says** (owner review 2026-10-16: the hand check-outs below), and on
  from there while the sweep is due. On the one read clock with `waitMs` 0, in the
  slot between two reports (section 7; the watcher's free-slot branch calls
  `ym.readPageStep()`, a page read and never a post). Only the POSTS wait for `due()`
  (`YM_CHECKOUT` on, 7:15 pm to midnight). With the report every 30 s and the
  roster's page that is well inside the 12 reads a minute the 5 s clock allows.
- **Count.** Each check-out goes into tonight's book as a desk check-out does
  (`publisher.deskCheckout`), while the watch window is open (the book is purged
  when it closes): the tally and still-here list drop with `SINGLE_PUBLISHER` on.
- **Check-outs made by hand on that page** (BUILT, owner 2026-10-16: the extension's
  `runCheckout` / `checkoutDisappearances`, which the station's `POST
  /v1/station/checked-out` carried, section 8). Every Checkout page read also takes
  every club's ids (`twotimtwo.js parseCheckoutIds`) when the page was GENUINELY read:
  the extension's four guards (the page's own title; the data table, not the notices
  table; no club filter unticked; rows that parse, or the page's own "nobody here"
  placeholder), else null. A child listed at the last genuine read of that meeting and
  gone at this one has been checked out (`ymcheckout.js checkoutDisappearances`: a read
  that is not genuine compares nothing and keeps the last good one; another meeting
  starts afresh) and comes off tonight's book through `Publisher.checkedOut` (an id
  already out, or whose claim is `undone`, is skipped: an undone check-in also leaves the
  page), while the watch window is open. So this runs all club night from 5:30 pm,
  as the extension's `runCheckout` did, with `YM_CHECKOUT` on or off: a child checked
  out by hand at 6:50 pm leaves tonight's count at the next page read (within about a
  minute; `test/stationfeeds.test.js`). After 8 pm it runs on only while the sweep is
  due; a check-out by hand after that stays on the count until the report
  drops them or the window closes. `ymCheckout.leftPage` / `leftPageCounted` on the status.
- **Storage.** `ym:state` (the night, meeting, page rows, the last genuine read's ids,
  the night's check-outs by hand, done list, tries) is one blob sealed under the state
  key (`sealState`); `ym:status` counts and times only.
- **Status.** `GET /v1/cloud/status` carries `ymCheckout: {enabled, due, pageWatch, at, clubs,
  gapSec, pageSec, maxTries, night, checkedOut, failed, gaveUp, pending, meeting, lastSweep,
  lastPageAt, lastError, leftPage, leftPageCounted}`: no name, no id. `pageWatch` = the
  Checkout page is being read now (club hours or the sweep due).
- **Hand-off.** A computer that is the Worker's print station (`configureCloud`)
  answers `GET /config/church` with `ymCheckout.enabled: false`, so its extension
  stops sweeping (it reads that at start-up); `stopCloud` hands it back. So turn
  `YM_CHECKOUT` on before, or with, the station role.

## 10. Settings overhaul: switches, church settings, notices, change log, overview (BUILT)

Built (Track A): `src/device.js` (10.1), `src/switches.js` (10.2), `src/church.js`
(10.3), `src/notice.js` (10.4), `src/changes.js` (10.5), `src/overview.js` (10.6),
each mounted with one line in `SyncCore`; tests `test/{changes,switches,church,notice,overview}.test.js`
and `shared/churchSettings.test.js`. Where the build settled something the
spec left open, or corrected it, the text below says so ("Built:").

Design and build split: `docs/SETTINGS-OVERHAUL.md` (repo root). Section 9 is the
youth check-out (`YM_CHECKOUT`, branch `worker-ymcheckout`); this section assumes
it is merged and names `YM_CHECKOUT` as a switch either way (stored but inert
until `ymcheckout.js` exists). Every rule at the top of this file holds: no key
work in the Worker, counts / codes / church-authored text only, one synchronous
check-and-set with write-through, `BODY_MAX` unless said. Mark each route BUILT
here when it lands.

**Auth (owner decision, 2026-10-12).** The switches (10.2), the church settings
(10.3), notices (10.4) and the change log's undo (10.5) stay `session`: any
session signed in with the passphrase may change them, including a session
made by an OBS / ProPresenter `?passphrase=` link. There is no owner-only role
or second word; the owner accepted that risk after it was explained (anyone
holding a feed link can flip a switch, edit the church settings, post or take
down a notice, or undo a change). Every write is logged with its device (10.1)
and undoable where 10.5 says.

### 10.1 Device identity (every write below, and `PUT /v1/settings|slides|template|journey`, `/v1/screens/*`)

| Header | Value | Use |
| --- | --- | --- |
| `X-Device` | 16..64 of `A-Za-z0-9_-`: the page's `awanaDevice.v1` id, a screen's `awanaScreens.v1` id | change log `device.id` |
| `X-Device-Name` | `encodeURIComponent(name)`, decoded and cleaned with `cleanScreenName` (40) | change log `device.name` |

Both optional (missing = `{kind: 'unknown', name: 'Unknown device'}`). A
registered `X-Station` wins: `{kind: 'station', id, name}` from the registry; an
`X-Device` that is a registered screen id is `{kind: 'screen'}` with the
registry's name; anything else `{kind: 'page'}`. Never an IP, user agent or
session. Built: an `X-Device-Name` with no `X-Device` is still `{kind: 'page',
name}`; a page id with no name is named "Unnamed device"; an `X-Station` that is
not registered falls through to the other headers. The page is same origin
(`/api`), but the Worker's CORS preflight now also allows `X-Device` and
`X-Device-Name` (it allowed `X-Station` only), so a preview deploy calling the
Worker cross-origin is not refused for sending them.

### 10.2 Switches (runtime, stored; `wrangler.toml [vars]` become the defaults)

Storage `switches` = `{v: 1, rev, updatedAt, by, values: {NAME: 'on'|'off'}}`
(a name absent from `values` follows its default).

| Name | Group | Default | Read by |
| --- | --- | --- | --- |
| `CLOUD_PRINT` | online | `env.CLOUD_PRINT`, else `off` | `adopt.on` (jobs for TwoTimTwo-page check-ins) |
| `SINGLE_PUBLISHER` | online | `env.SINGLE_PUBLISHER`, else `off` | `core.singlePublisher` (Worker publishes tally / tonight / still-here; the gate drops the laptop's) |
| `YM_CHECKOUT` | online | `env.YM_CHECKOUT`, else `off` | `ym.enabled` (section 9) |
| `CHURCH_SETTINGS` | safety | `env.CHURCH_SETTINGS`, else `on` | 10.3 edits allowed; stations apply 10.3 |
| `NOTICES` | safety | `env.NOTICES`, else `on` | `POST /v1/notice` allowed |
| `CHANGE_LOG` | safety | `env.CHANGE_LOG`, else `on` | 10.5 entries written |

- **Effective within the request.** `SyncCore` keeps `this.rawEnv`; `this.env =
  Object.create(rawEnv)` with own getters for the six names returning the
  effective value, so every existing `this.env.CLOUD_PRINT` /
  `SINGLE_PUBLISHER` / `YM_CHECKOUT` read (`adopt.js`, `sync.js`,
  `ymcheckout.js`) needs no edit. `await core.switches.load()` (memoized) runs
  first in `handle()`, `alarm()` and `cron()`. A PUT updates memory and
  storage in one synchronous step before answering.
- **Deploy kill.** `SWITCHES_STORED = "off"` in `[vars]` ignores `values`
  (defaults only); the routes still answer (`source: 'default'`), PUT 409
  `{reason: 'stored-off'}`.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/switches` | session | | `{rev, updatedAt, by, stored, switches: [{name, group, value, default, source: 'worker'\|'default'}], stations: [{stationId, name, lastSeenAt, version\|null, churchRev\|null}]}` |
| `PUT /v1/switches` | session | `{name, value: 'on'\|'off'\|'default', rev?, dryRun?: true}` | `{ok, rev, switch, warnings: [code], oldStations}`. 400 `bad-name` / `bad-value` / `bad-rev`; 409 `{reason: 'stale', rev}` when `rev` is sent and differs; 409 `stored-off`. `default` deletes the stored value. Rings `changed {what: 'switches', rev}`; logs `switch` (10.5) with the STORED value before and after (`null` = following the default). Built: `dryRun: true` answers `{ok, dryRun: true, rev, switch (as it would be), warnings}` and writes nothing, so the page's confirm can list the warnings BEFORE the flip; the same stored value again writes nothing (`warnings: []`, no ring, no entry) |

Warnings (never refusals; the page shows them in its confirm): `no-station` (no
station heartbeat in 2 min), `station-old` (a station seen in 2 min reports no
`version`, or one below `STATION_MIN_VERSION` = `9.3.0`: it cannot follow a
runtime `SINGLE_PUBLISHER` / `YM_CHECKOUT` change), `window-open` (the watch
window is open now), `ym-tab-reload` (`YM_CHECKOUT` turned OFF while a station
holds the extension's sweep: the TwoTimTwo tab must be reloaded before the
extension sweeps again), `station-old-sweep` (`YM_CHECKOUT` turned ON while any
REGISTERED station, seen lately or not, reports no `version` or one below
`9.3.0`: its extension may still sweep, so there would be two),
`station-old-publish` (`SINGLE_PUBLISHER` turned OFF while any registered
station is below `9.3.0`: it publishes only by its start-time switch, so
nobody may publish). Every PUT answer (dry run too) carries `oldStations:
[{stationId, name, version|null}]`, the stations a `station-old*` warning is
about (`[]` otherwise), so the confirm can name them. Turning `SINGLE_PUBLISHER` off does not purge
`tonight:book` (the end-of-window purge does). Built: warnings only when the
EFFECTIVE value changes; `no-station` for the online group only, `station-old`
for `SINGLE_PUBLISHER` / `YM_CHECKOUT` only, `window-open` for any switch,
`ym-tab-reload` whenever any station is registered (the Worker cannot see which
computer's extension stood down). An env value other than `on` / `off` (or
none) is the switch's own fallback. `SWITCHES_STORED` unset counts as `on`.

### 10.3 Church settings (the laptop's church-wide printing settings, edited from anywhere)

One allowlist, `shared/churchSettings.js` (pure; generated CommonJS copy
`printer/print-server/churchSettings.js` via `scripts/shared-copies.mjs`,
checked by `check-mirrors.mjs`): `CHURCH_SPEC`, `CHURCH_KEYS`,
`sanitizeChurch(raw, {patch?}) -> {settings, dropped: [key]}` (a `null` value is
kept only with `{patch: true}`, an edit's "delete this key", and for
`pickupClubs`, where it is the default list; otherwise dropped),
`mergeChurch(prev, patch) -> settings` (a new object; a key sent as `null` is
deleted; it does NOT clean, so the Worker sanitizes the patch first),
`CHURCH_SEASONS`, `CHURCH_TEMPLATE_SWITCHES`, `CHURCH_JSON_MAX` = 65536 bytes
(raised from 24576 for the leader list: 80 rows at the longest names beside a
full schedule and every template reach about 33 KB; a Durable Object value holds
128 KB) (BUILT: ONE file, written by Track B, commits `adab0cd` / `438b794`,
taken into Track A unchanged but for `CHURCH_JSON_MAX`; its test; the
`shared-copies.mjs` line). It imports
only `./pickup.js`, `./clubs.js` and `./text.js` (each already in `COPIES`, so
`shared-copies.mjs` rewrites the imports to `./pickup`, `./clubTable`, `./textClean`)
and uses only `export const` / `export function`.

| Key | Rule (what `sanitizeChurch` keeps) |
| --- | --- |
| `labelFooter`, `connectCardGreeting` | string, one printable line, at most 60 (`''` kept: none) |
| `labelLook` | `storybook` \| `classic` (the name tags' look, owner 2026-12-22; absent = `storybook`) |
| `firstTimerInverted`, `trophyBand`, `connectCard`, `connectCardAutoFirstTimer`, `enableDrivenCheckin` | bool |
| `labelTemplates` | object, at most 12 keys (`default` or a `shared/clubs.js` club key), each `{version: 1, showIconPanel?, showLastName?, showClubLine?, showGroupLine?, showVisitorPill?, showFooter?: false, nameMaxPt?: int 18..47}` (the print server's `sanitizeLabelTemplates` shape; a template with no override is dropped) |
| `schedule` | array of at most 60 rows `{club: 1..30 chars, startTime: /^\d{1,2}:\d{2}$/ or '', location: ..40, room: ..40}` |
| `lateGraceMin` | int 0..120 (a number or a digit string, rounded and clamped; anything else dropped) |
| `pickupClubs` | `pickup.js normalizePickupClubs` (`null` = the default list) |
| `seasonTheme` | `auto` \| `off` \| `back-to-school` \| `fall` \| `thanksgiving` \| `christmas` \| `winter` \| `spring` \| `easter` \| `vbs-summer` |
| `barfNights` | array of at most 20 unique sorted `YYYY-MM-DD` (the first 20 kept) |
| `leaders` | the remembered leaders (owner 2026-10-12, moved from the print server's `leaders.json`): array of rows `{firstName: ..80, lastName: ..80, clubName: ..40, lastPrintedAt: ms (0 when unknown), printCount: int >= 1}` (one line each), one row per name (first + last, case-folded; the first wins), in the order sent, at most 80 (the print server's `LEADERS_MAX`). Anything else on a row (`key`, a phone number, a birthdate) is never kept. ADULT volunteers' names only |

Never here: printers, `cupsMedia`, `musicalPrinter`, `updateBeacon`,
`worksheetPrinter`, `checkinUrl`, `historyRetentionDays`, `fleetConfigUrl`, any
`SECRET_CONFIG_KEYS` key. Values are church-authored or adult volunteers' names
(`leaders`), never child data.

**The leaders' names are stored in the clear (owner-approved exception,
2026-10-12).** Unlike every child name, which the Worker holds only sealed, the
remembered leaders' (adults') FULL names (first + last, club, last printed,
count) sit UNENCRYPTED in the `church` doc and in its change log (`church`
entries for key `leaders`: `before` in `logv`), and any signed-in session reads
them (`GET /v1/church/settings`, `GET /v1/changes`). That is the price of chips
on any phone with no key step; the owner accepted it. Never put a child's name,
or anything beyond a leader row's fields, in this list. `printer/SECURITY.md`
and `lobby/SECURITY.md` say the same.

**The remembered leaders from any phone.** Remember (after a leader tag prints)
and Forget (the × on a chip) are church edits of the WHOLE `leaders` list with
`baseRev` (409 `stale` → re-read, re-apply, send again); each is logged as a
`church` entry with key `leaders` (a long list's `before` lands in `logv`, its
`after` as a signature) and undoes like any other. The print server's
`/leaders` routes read and write this copy while church sync is active (Track B;
its `leaders.json` stays the offline copy), and a station's seed carries its
`leaders.json`. The 270-day "active" filter stays a reader's rule, not storage.

Storage `church` = `{v: 1, rev, savedAt, by, seededBy: {stationId, name, at} | null, settings}`.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/church/settings` | session (a station's session + `X-Station` too) | | `{rev, savedAt, by, seeded, paused, settings \| null, switches: {NAME: 'on'\|'off'} (effective, all six), switchesRev}`; `rev: 0, settings: null` before the seed. `paused` = `CHURCH_SETTINGS` off |
| `PUT /v1/church/settings` (seed) | station | `{seed: true, settings}` (the station's whole config.json church part) | first writer wins: 201 `{rev: 1}` stored with `seededBy`; 200 `{already: true, rev}` when a doc exists. Logs `church` (`undoable: false`) |
| `PUT /v1/church/settings` (edit) | session | `{baseRev, settings: {key: value \| null}}` (only the changed keys) | `{ok, rev, savedAt, settings}`. 409 `{reason: 'stale', rev, settings}` when `baseRev !== rev`; 409 `{reason: 'not-seeded'}` when `rev === 0` and the body lacks `fromDefaults: true`; 503 `{reason: 'church-off'}` while `CHURCH_SETTINGS` is off; 413 over `CHURCH_JSON_MAX`; 400 `{reason: 'bad-settings', dropped}` when every sent key was dropped. Rings `changed {what: 'church', rev}`; logs one `church` entry with the changed keys |
| `GET /v1/print/next` (changed, additive) | station | | adds `church: {rev, switchesRev}`; an older puller ignores it |
| `POST /v1/print/heartbeat` (changed, additive) | station | adds `version?: 'X.Y.Z'`, `churchRev?: int` | unchanged; both kept on the station record (they ride `touch`'s throttled write; a CHANGED value forces it) |

Built: `seeded` is true only for a station's seed (`seededBy`), not for "Start
from defaults" (`rev` says whether a doc exists); a seed while `CHURCH_SETTINGS`
is off is refused 503 `church-off` like an edit (a paused station does not seed);
a seed from a session that is not a registered station is 403
`unknown-station`; an edit with no `baseRev` is 400 `bad-rev`; an edit that
changes nothing writes nothing (same rev, no ring, no entry); `dropped` names
the keys an edit could not keep when others were kept; a value its rule refuses
is a dropped key (the old value stays).

The station's side (precedence, offline fallback, first-run migration):
`docs/SETTINGS-OVERHAUL.md` section 4.

### 10.4 Notice to every screen

Wire (contract `events.notice`, printer canonical first): `optionalFields:
["durationSec"]`, int 0..14400. A screen hides a notice `durationSec` after it
RECEIVED it (`min(durationSec * 1000, NOTICE_MAX_AGE_MS)`); `0` = take down now.
An older screen ignores the field (the 4 h ceiling as before). No
`contractVersion` bump (additive optional; `test-contracts.cjs` `buildNotice`
keeps its exact `fields`).

Storage `notice:current` = `{payload: {level, message, at, durationSec}, until, by}`.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `POST /v1/notice` | session | `{level: 'info'\|'warn'\|'critical', message, durationMin: 5..240}` | builds `{level, message: plainText(message, 200), at: ISO now, durationSec}` (unknown level or empty message: 400), `relay('notice', payload)` (replayed), stores `notice:current`. `{ok, notice, until, screens}`. 503 `{reason: 'notices-off'}`. Logs `notice` (undo = take down) |
| `DELETE /v1/notice` | session | | publishes `{level, message, at, durationSec: 0}`: the SAME text with `at` = the earlier of its original `at` and now - 7 h (`TAKEDOWN_AGE_MS`), so a screen that ignores `durationSec` reads it as stale and drops it (an `at: now` re-showed it for 4 h and revived a laptop notice those screens had already dropped), then deletes `live:notice` and `notice:current`. `{ok, cleared}`. Logs `notice` |
| `GET /v1/notice` | session | | `{notice: {...payload, until, by} \| null}` |

- **Gate.** `POST /v1/publish` with `event: 'notice'` while `notice:current` is
  unexpired answers 200 `{dropped: true, reason: 'owner-notice'}`: the laptop's
  TwoTimTwo `/msg/admin` mirror never overwrites the owner's notice.
- **Replay.** `replayFrames()` hands out `live:notice` only while its notice is
  unexpired, with `durationSec` rewritten to the seconds left; an expired one is
  deleted with `notice:current`. A laptop notice (no `notice:current`) replays
  as before.
- Validation is the Worker's own (`shared/text.js` `plainText`), not an import
  of `src/lib/eventSanitizers.js`; the screen's sanitizer still checks every frame.
- Built: a bad `durationMin` (not an integer 5..240) is 400 `bad-duration`
  (`bad-level`, `no-message` for the other two). The replay is built from
  `notice:current` itself (so a passphrase change, which clears `live:notice`,
  does not lose the owner's notice); the gate forgets an expired
  `notice:current` before relaying the laptop's frame, and the replay deletes
  `live:notice` with it only when that copy IS the owner's frame. `DELETE` also
  takes down a laptop notice (no `notice:current`: the text of `live:notice`) and
  works with `NOTICES` off; `cleared: false` when there was nothing. Its log
  entry is NOT undoable (re-sending an old notice is not "cheap"); a POST's
  entry is (undo = take down, while that notice is still the current one,
  else 409 `changed-since`).

### 10.5 Change log (last 200; undo where cheap)

Storage: `log:meta` `{v: 1, seq}`; a ring of 10 buckets `log:b0`..`log:b9` of 20
entries (entry `n` lives in bucket `floor(n / 20) % 10`; a bucket is reset when
its first slot is written again); `logv:0`..`logv:19` hold a `before` too big
for its entry (`{seq, before}`, slot `n % 20`). One entry = one bucket get + one
multi-key put (bucket + meta [+ logv]). No `list()` needed (the `Store`
interface has none).

```
Entry { seq, at, device: {kind: 'page'|'screen'|'station'|'unknown', id?, name},
        what: 'shared'|'church'|'switch'|'notice'|'screen'|'screen-name'|'screen-forget'|
              'slides'|'template'|'journey'|'passphrase'|'station'|'tv',
        target?: screenId | stationId | switch name,
        keys: [<= 40], before?: {k: v}, after?: {k: v} | null, bigBefore?: true,
        undoable, undoOf?: seq, undoneBy?: seq }
```

- Values only from allowlists (`SHARED_SPEC`, `CHURCH_SPEC`, `SCREEN_SPECS`,
  switches, a notice's level and message): no child data can reach the log.
  `slides`: `{after: {slideCount}}`; `template` / `journey`: keys only;
  `passphrase`: no values; `station`: register / remove, name only; `tv`: a TV
  paired from a phone (10.29), `{after: {screen}}`. None of those five is undoable. An entry is at most 2 KB: a larger `before` goes to
  `logv`, a larger `after` is stored as `null` (undo still works; the page says
  "changed").
- `undoable`: `shared`, `church` (not the seed), `switch`, `notice`, `screen`,
  `screen-name`.
- `CHANGE_LOG` off: nothing written. A logging failure never fails the write it
  describes (caught, `console.error`).

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/changes?before=<seq>&limit=1..50` | session | | `{entries: [newest first], next: seq \| null, head, off}` |
| `POST /v1/changes/<seq>/undo` | session | | every key must still hold its `after` (JSON compare); then its `before` is written through the SAME path the change took (rebroadcast, doorbell, a new entry with `undoOf`) and the old entry gets `undoneBy`. `{ok, seq}`. 409 `{reason: 'changed-since', keys}`, 409 `not-undoable`, 409 `{reason: 'already-undone', undoneBy}`, 410 `gone` (rotated out), 503 `church-off` / `notices-off` as that path would |

Hooks: `putSettings` (diff of the shared set against the previous one; no change,
no entry), `putSlides`, `putTemplate`, `putJourney`, `changePassphrase`,
`screens.putSettings` / `rename` / `forget`, station `register` / `DELETE`,
10.2, 10.3, 10.4.

Built: a bucket is stored as `{base, entries}` and reset whenever its `base` is
not `floor(n / 20) * 20` (a later lap), so between 181 and 200 entries are kept;
appends (and undo marks) run one at a time through a promise chain and the
buckets stay in memory once read. A dropped big `after` keeps `afterSig` (an
FNV-1a fingerprint of its canonical JSON, not cryptography), so Undo still
answers `changed-since` correctly. `before` / `after` hold `null` for an absent
key; JSON compares are key-order-blind. `template` / `journey` / screen
settings / screen names log only when something changed. `station` entries
carry `keys: ['register'|'remove']` and the station's name. Undo answers 404
`not-found` for a number never written, 410 `gone` for one rotated out or whose
`logv` slot has moved on (20 entries later), or whose screen was forgotten; two
Undo presses at once run once (the second is 409 `already-undone`,
`undoneBy: null`). With `CHANGE_LOG` off an undo still works but marks nothing.
`limit` defaults to 20; a bad `before` / `limit` is 400.

### 10.6 Tonight overview (mission control's one poll)

`keys` (owner 2026-11-15, `src/keys.js`): the secrets the service runs on and whether each
still works, as `[{id, name, optional, state: ok|failing|ending|not-set|unknown, since,
words, fix}]`: the TwoTimTwo sign-in (from the reader's own status), the GitHub print token
(noted by every dispatch: 204 = works; 401/403/404 = refused), the Microsoft app (noted by
every app sign-in: 400/401 = refused; `ending` in its secret's last 30 days), the print
jobs' key, and the two optional Cast keys (set or not). Names, states and times only,
never a value. A key that worked and is then refused mails the Awana mailbox once (not
again within a week; never for the mail key itself). Storage `keys:state`, written only
when an answer changes.

| Route | Auth | Answer |
| --- | --- | --- |
| `GET /v1/tonight/overview` | session | below: counts, codes, times, station names only |

```
{ at, night, clubNight, window: {open, opensInMin, closesInMin},
  count:    {source, checkedIn, checkedOut, byClub, reportAgeMs, enabled} | null,   // publisher.status()
  read:     {mode, configured, signedIn, lastReadAt, lastOkAt, lastError, loginBlockedForSec, watchIntervalSec},
  print:    {queued, leased, dead, checkThePrinter, claims, pendingToSeal, labelsLost,
             stations: [{stationId, name, lastSeenAt, printer, version, churchRev}]},
  ym:       {enabled, due, checkedOut, failed, gaveUp, pending, lastError} | null, // null before section 9 is merged
  switches: [...as GET /v1/switches],
  notice:   {level, message, at, until, by} | null,
  church:   {rev, savedAt, seeded, paused},
  history:  {db, pending},
  changes:  {head, last: Entry | null},
  feeds:    {slipsHeld, oldStations: [{name, version}]} }   // tonight's award slips held for an old station (section 8)
```

Built: `print.checkThePrinter` is a COUNT (the job ids stay on `GET
/v1/print/status`); `print.labelsLost` is the count of tonight's children with
no label (as `GET /v1/print/status`, a number only); `window.closesInMin` is null while closed; each part is
computed on its own and is `null` if it throws, the rest still answer.

No TwoTimTwo read, no seal: storage reads and in-memory state only. The page
polls it every 10 s while Tonight is open and the tab visible, every 60 s
otherwise, and stops after 3 failures in a row (a "Try again" button restarts it).

### 10.7 A screen's status in its hello (BUILT: every kind)

The screen registry (`screens.js`, `README.md` "Screens") takes one more
optional field on `POST /v1/screens/hello`: `status`, one small report in
its kind's own shape (another kind's shape is ignored: a lobby TV cannot
report lessons). /settings words it under the row's On now / Off line.
Numbers, switches, a version, a build and one short reason; never a name, a
URL or a file path.

```
journey    (journey/public/src/sync.js, from journeyDownloadStatus(): saving every lesson's full-quality video)
status: { lessons: { saved, total,            // videos, ints 0..999, saved <= total
                     bytesSaved, bytesTotal,  // ints 0..1e13, bytesSaved <= bytesTotal
                     downloading, waiting, paused, auto,   // true or false
                     leaders,                 // "Include Leader Videos" ticked (missing = true; 10.8)
                     percent,                 // int 0..100
                     currentWeek,             // int 1..99 while downloading, else null
                     lastSavedAt,             // ISO time (normalized) or null
                     error,                   // one line, control characters out, <= 120 characters, or null
                     known,                   // false until the kiosk has read its disk (missing = true: older kiosk pages)
                     supported } }            // false where the browser cannot save lessons (missing = true)

computer   (printer/electron-app: device-sync.js hello, update-progress.js appReport)
status: { app: { version,                     // the running KVBC Awana version, one line, <= 40 characters (required)
                 update: { state,             // 'none' | 'downloading' | 'ready' | 'error' | 'unknown' (required; a state the Worker does not know, or none, is kept as 'unknown' so the version survives)
                           percent,           // int 0..100 while 'downloading', else null
                           at } } }           // ISO time the state began, or null

lobby, projector   (src/hooks/useScreenSync.js, the page's own <meta name="awana-build">)
status: { page: { build } }                   // first 7 hex of the build hash (7..64 hex accepted, lowercased), or null (no stamp)
```

- One allowlist per kind, `sanitizeScreenStatus(kind, raw)` in
  `src/lib/syncSpecs.js` (the file the Worker bundles and /settings reads):
  unknown keys dropped, numbers clamped, strings trimmed with control
  characters out. Junk is ignored: lessons without numeric `saved` and
  `total`, an app without a version or a known update state, a page whose
  build is not hex.
- A hello without `status` (or with junk) keeps the last one, so a row never
  blanks on a reload.
- Kept on the screen's record in the `screens` index (bounded: one small
  object per screen, at most `SCREENS_MAX` screens) and returned as
  `screen.status` in the hello's answer and in `GET /v1/screens`. Forgotten
  with the screen.
- Storage writes (free Durable Object allowance): the status rides the
  existing once-a-minute `lastSeen` write (`SEEN_WRITE_MS`); sooner only when
  it moved enough to matter (`screenStatusMoved`): lessons `saved`, `total`,
  `error`, `paused`, `downloading`, `waiting`, `auto`, `leaders`, `known` or
  `supported` changed, or `percent` moved 10 or more; app `version` or
  update `state` changed, or `percent` moved 10 or more; page `build`
  changed. The newest status is also held in memory (`Screens.fresh`), so
  the list shows it before storage does; a restart falls back to the stored
  one.
- Who says hello when: every screen every 2 minutes while signed in. The
  Journey kiosk also on a status change, never twice within a minute, never
  in configure mode. The KVBC Awana app also when its update state changes
  or its download moves 10 points, never twice within a minute. A TV or
  projector only at its usual hellos (its build changes only by reloading).
  No CPU-heavy work: clamps and short string clean-ups.

### 10.7a A computer's display log (BUILT, owner 2026-10-22)

The owner, away from church, needed to see what SMART Ink did on the
classroom computer ("push that to a settings pane"). A KVBC Awana computer
(kind `computer`) sends the tail of a log: a computer that prints sends the app's own log
(`userData\awana.log`, which holds the print server's lines), a computer that only shows
a screen sends its display log (`userData\display\display.log`):

- `PUT /v1/screens/<id>/log {lines: string[]}` from the computer itself, after
  its two-minute hello, only when the tail changed since it last sent one. The
  app scrubs the Windows user folder (`C:\Users\…`), any `session=` or
  `passphrase=` value, and a child's TwoTimTwo number (` (clubber 123)`, which
  the file on the laptop keeps) out first. Any other kind: 400. Unknown id: 404.
- `GET /v1/screens/<id>/log` -> `{at, lines}` (`at` = when the Worker stored it,
  ISO; `{at: null, lines: []}` before the first).
- Both clean the lines with `sanitizeScreenLog` (`lobby/src/lib/syncSpecs.js`):
  strings only, control characters to spaces, each line at most 300
  characters, the last 100 lines. The same lines again write nothing.
- Stored as `screenlog:<id>` (one key, about 30 KB at most); forgetting the
  screen deletes it. No child's name or number is in what is sent.
- /settings → Screens: a computer's row has "Display log", which reads it
  and shows each line's time in Eastern Time.

### 10.8 A Journey kiosk's commands, and the room document alone (BUILT, owner 2026-10-12)

/settings → Journey works every Journey kiosk's "Lessons on this computer"
(`journey/src/schedule/26-lesson-downloads.js`) and edits the room settings.
A kiosk has no live channel of its own, so its commands WAIT in the Worker
for its next hello.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `POST /v1/screens/<id>/action` (a `journey` screen) | session | `{action}`: `start-downloads` \| `pause-downloads` \| `resume-downloads` \| `stop-downloads` \| `delete-downloads` (`SCREEN_ACTIONS.journey`; `data` dropped) | `{ok, delivered: false, queued: true}`; 400 for anything else; 429 when `SCREEN_ACTION_QUEUE_MAX` (5) already wait |
| `POST /v1/screens/hello` (a `journey` screen) | session | as 10.7 | as 10.7 plus `actions: [{action, at}]`: everything queued since its last hello, in order, each ONCE (the queue key is deleted as it is read); `[]` when none. Other kinds' answers have no `actions` field |
| `GET /v1/journey` | session | | `{journey: {savedAt, settings} \| null}` (the room document alone, without the deck `/v1/state` carries) |
| `POST /v1/screens/<id>/action` (a `computer` screen) | session | `{action: 'show-screen', data: {screen}}` (owner 2026-12-09, Send to a TV, 10.29; `SCREEN_ACTIONS.computer`; `screen` one of shared/sendToTv.js `TV_SCREENS`, anything else 400; `show-presentation` went with the presentation 2026-11-09, 400): a phone puts that screen up on a KVBC Awana computer's display | as the `journey` row: queued WITH its data, rung as `screen-action` with its id (no data on the ring; the app's own socket hears it and hellos at once), handed over in the computer's next hello `actions: [{action, data: {screen}, at}]` |

- Storage: `screenq:<id>` `{items: [{action, data?, at}]}` (`data` only on a
  computer's `show-screen`), at most 5 items, one key
  per kiosk, written by the action, deleted by the next hello (or when the
  screen is forgotten / makes room). An item older than
  `SCREEN_ACTION_TTL_MS` (10 min) is dropped, both when queuing and when
  handing over (a delete an hour late is worse than none); a stored item is
  re-checked against the kind's allowlist, its data too (`freshActions`). One storage get
  per Journey hello, one put per press, one delete per collection: well
  inside the free allowance.
- The doorbell still rings `changed {what: 'screen-action', id, action, at}`
  (not replayed). The kiosk's embedded Check-in Display (the lobby page in its
  iframe, which listens) posts `{type: 'awana-display:sync-doorbell', what,
  id}` to its parent at its own origin (`lobby/src/lib/embed.js`
  `hostDoorbell`); the kiosk (`journey/public/src/sync.js`) checks the sender
  is its own iframe and the id is its own, and says hello at once (never twice
  in 3 s). A `journey` ring makes it pull the room document at once. Without
  the doorbell, the two-minute hello and ten-minute pull carry everything.
- The kiosk runs each command through its own buttons' functions
  (`journey/src/schedule/27-settings-page.js`); its two switches are its
  screen settings (`SCREEN_SPECS.journey`: `downloadsAuto`,
  `downloadsLeader`), taken from the hello's `settings` when they changed
  there, sent up (`PUT /v1/screens/<id>/settings`) when changed on the kiosk.
  Its status gains `lessons.leaders` (10.7 shape; missing = true).
- `PUT /v1/journey` replaces the whole document: /settings reads the newest
  first and changes only its own keys (`lib/journeyClient.js` `mergeJourney`,
  through `sanitizeJourney`), so tonight's edited bullets ride along.

### 10.9 The Journey phone remote (BUILT, owner 2026-10-13)

"Build a way to advance slides for Journey on a phone ... Doing it on the
phone should advance the slide for all." A leader's phone opens
awana.kvbchurch.org/journey/remote/ (`journey/public/remote/`), signs in with
the passphrase, and every press goes to EVERY Journey kiosk in the registry.
Code: `journeyRemote.js`; rules (one copy, shared with the phone page):
`../shared/journeyRemote.js`, re-exported by `src/lib/syncSpecs.js`.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `POST /v1/journey/remote` | session | `{action, data?}`: `slide-next` \| `slide-prev` \| `slides-start` \| `play` \| `pause` \| `toggle-pause` \| `seek` `{by}` (signed whole seconds, clamped to ±15, never 0) \| `mute` \| `unmute` \| `volume` `{step: 1 \| -1}` (one 10% step; anything else is a 400) \| `begin` \| `pick` `{week 1..99, choice in student/leader/slides/handout/student-prep/leader-prep, force?: true}`; other data dropped, never free text | `{ok, id, kiosks, online}`; 400 anything else; 409 `{reason: 'no-kiosks'}`; 429 `{retryAfterMs}` past 8 presses at once (4 a second after that) per sign-in |
| `GET /v1/journey/remote/state` | session | | `{kiosks: [{id, name, online, now \| null}], online, serverNow, watchMs}` |
| `POST /v1/screens/now` (a `journey` screen) | session | `{id, now?}` | `{actions: [{id, action, data?, at}], watch, hello}`; 404 for an id that is not a registered Journey kiosk |
| `POST /v1/screens/hello` (a `journey` screen) | session | as 10.7 | as 10.8 plus `remote` (the same press list, handed over once) and `watch` |

- `now` (the kiosk's report, `sanitizeJourneyNow`): `{view: splash|intro|video|slides|checkin|trek|idle, week, title (<= 80), preview, wait: captions|loading|settings|reader|null, slide?: {n, of, kind: title|verse|misconception|illumination|questions|template, heading, lines: [<= 3 x <= 80]}, video?: {t, d, paused, muted, volume?: 0..100}, resume?, last: {id, action, ok, reason}|null, at}`. `at` is replaced by the Worker's receipt time. Lesson titles only, never a URL or a file name.
- NOTHING is written to storage: presses live in memory per kiosk (at most 12, the oldest first out, each dropped after 20 s, each handed over ONCE: taken out as it is handed over, so a lost reply loses a press and never repeats it; the kiosk also never runs a press id twice); reports live in memory (newest per kiosk, a restart forgets them); "online" also counts a kiosk's recent poll (memory) without moving its stored `lastSeen`. The download commands of 10.8 stay as they are (stored, 10 min); `hello: true` tells a kiosk one waits (memory flag; after a restart the two-minute hello still collects it).
- Doorbell: each press rings `changed {what: 'screen-action', id, action: 'remote', at, press: {id, action, data?}}` once per kiosk. The ring CARRIES the cleaned press (owner 2026-10-15; presses are not private, no crypto, nothing stored): the embedded Check-in Display passes it up (`lobby/src/lib/embed.js hostDoorbell`, only a well-formed `sanitizeJourneyPress`, size-bounded) and the kiosk runs it the moment it arrives, then reports. The queued copy (above) stays the fallback: a missed doorbell, or a ring without a press, still makes the kiosk poll `POST /v1/screens/now`, and the kiosk never runs a press id twice. The first state read after a quiet spell (no phone for 30 s) rings every kiosk the same way (`action: 'remote-watch'`) so they report straight away.
- Watching: kiosks report only while a phone read the state within 30 s (`watch` in their answers): on each change (at most one every 700 ms) and one poll every 10 s (a playing video's position; and a press whose doorbell was missed is still collected inside its 20 s). Nobody watching = no extra request at all.
- The kiosk list: read from the `screens` index once per object, then kept in memory, refreshed by `screens.js onIndex` each time the registry writes its index (`saveIndex` is the only writer), so a state read or a kiosk poll reads NOTHING from storage (beyond the session check).
- The press allowance is per sign-in, keyed by the session token's epoch, issue time and signature tail, read by the ONE token parser the sign-in check uses (`session.js parseSession`).
- Free plan: no storage writes; CPU = clamps and Map lookups. Requests per hour with a phone open (one kiosk): ~2,400 state polls + ~400-500 kiosk polls (360 timed, plus one per change and per press) + presses; with the phone closed: nothing beyond the kiosks' usual hellos.

### 10.10 Is check-in ready tonight? (BUILT, owner 2026-10-17)

"Warn the owner BEFORE club night if check-in is broken, for free, without
the owner opening a page." The scheduled workflow
`.github/workflows/checkin-health.yml` asks this route at about 5:15 pm and
5:50 pm Eastern every Wednesday and FAILS when tonight is a club night and
something is wrong; GitHub emails the repository owner about a failed
scheduled run, which is the alert (no email sender in the Worker, nothing
paid). Code: `health.js`, test `test/health.test.js`.

| Route | Auth | Answer |
| --- | --- | --- |
| `GET /v1/health/checkin` | public | below: booleans, counts, times, fixed codes only |

```
{ v: 1, at, ok, problems: [code...],
  night, clubTonight, nextClubNight,             // the shared club-day rule (clubday.js via watcher.clubToday; a rehearsal is not a club night)
  window: {open, opensInMin, openForMin},        // the watcher's window (4:30 pm to 9 pm on a Wednesday); openForMin null while closed
  cloudCheckin: 'shadow' | 'off', configured,    // CLOUD_CHECKIN; the TwoTimTwo secrets are set (never their values)
  cloudPrint: 'on' | 'off',                      // the CLOUD_PRINT switch
  twotimtwo: {signedIn, loginBackoff, down, lastReadAt, lastOkAt, lastOkTonight, lastOkAgeSec, lastError},
  checkinPage: {ok: true | false | null, at},    // tonight's check-in page probe (null: not read tonight yet)
  stations: {registered, seenNow, seenThisWeek} } // counts only: heard from within 10 min / 7 days
```

- `problems` is empty on a day that is not a club day (then `ok` is true,
  whatever else is so). On a club day, any of: `cloud-checkin-off`,
  `not-configured`, `cloud-print-off`, `not-watching` (a club day the watcher
  does not watch, 5 to 8 pm: an extra night on a weekday other than
  Wednesday), `signin-refused` (TwoTimTwo refused the sign-in or it is backing
  off), `twotimtwo-down`, `no-good-read` (the window has been open 10 min and
  no report read tonight succeeded in the last 5 min), `checkin-page-unreadable`,
  `checkin-page-not-read` (window open 10 min, no probe yet),
  `no-station-registered`, `no-station-now` (no print station heard from in
  10 min). The workflow treats `no-station-now` as a failure only at the 5:50
  check (the laptop may not be on at 5:15).
- `lastError` is one of the read clock's own codes (`login-refused`,
  `login-backoff`, `twotimtwo-down`, `signed-out`, `report-unreadable`,
  `checkin-page-unreadable`, `no-meeting`, `not-configured`) or `other`, and
  only tonight's; never TwoTimTwo's words. `signedIn` is memory: false after
  a restart until the next read signs in (the workflow reads `lastOkAgeSec`).
- Never a name, a clubber id, a station's name or id, the TwoTimTwo account
  or anything from a secret. NO TwoTimTwo read and no seal: `cloud:status`,
  `calendar` and `stations` from storage, the client's memory. Like `GET
  /v1/cloud/status` it arms the watcher's alarm (the cron's safety net).


Started on time by the Worker (2026-11-10, `healthcall.js`, test
`test/healthcall.test.js`): GitHub's scheduler started the workflow three to
four hours late, so from its alarm the Worker starts `checkin-health.yml`
itself (the print tool's dispatch, `PRINT_DISPATCH_TOKEN`; `DISPATCH_WORKFLOWS`
lists it) at 5:12 pm (`station: false`), 5:47 pm and, during check-in,
6:15 pm (`station: true`) Eastern on a club day, each once a night (storage `health:called`, marked before
GitHub is asked; a refusal tried again up to 3 times within 15 minutes). No
token: nothing; the workflow's own schedule is the backup and skips a run that
starts over 45 minutes late.

### 10.10a Which build is running? (BUILT 2026-11-10)

| Route | Auth | Answer |
| --- | --- | --- |
| `GET /v1/health/build` | public | `{ v: 1, commit }` |

`commit` is the 40-character commit of this (public) repository the running
Worker was deployed from (the var `BUILD_COMMIT`, set by ci.yml's
`wrangler deploy --var`), or `null` when it was deployed by hand. Nothing
else, no storage, no read. ci.yml's "Did the Worker change?" compares the
Worker's sources with that commit, which is what lets it HOLD a Worker deploy
on a club evening (Wednesday 3:30 to 10 pm Eastern) and make it in the next
run afterwards. Code `health.js buildInfo`, test `test/health.test.js`.

### 10.11 The handbook form (setup aid; BUILT, owner 2026-10-18)

Step 1 of printing TwoTimTwo's handbook check-off report
(`/meeting/handbook`) for Cubbies, Sparks and T&T before every club night:
nobody here knows that page's form, so this route shows it. Code:
`handbook.js`, test `test/handbook.test.js`. The site's unlisted helper page
`/tools/handbook-form/` calls it with the browser's sync session and shows the
answer to copy.

| Route | Auth | Answer |
| --- | --- | --- |
| `GET /v1/print/handbook-form` | session | the page's form structure, below |

```
{ ok: true, cached, readAt, path,               // path: the final page's pathname (no query)
  title, headings: [text...],                   // <title>; h1-h3 text, at most 10
  forms: [{ action, hasQuery, method, id,       // action without its query string
    controls: [{ tag, type?, name, id, value?, checked?, label?,
                 multiple?, optionCount?, options?: [{value, text, selected}], withheld? }],
    controlsTruncated? }],
  looseControls: [control...] }                 // controls outside any <form>
```

- ONE read of `/meeting/handbook` through the client's `page()` (its sign-in
  and lapsed-session handling) on the one read clock as an interactive read
  (`INTERACTIVE_WAIT_MS`, kind `handbook-form`); the answer is kept in memory
  10 minutes (`HANDBOOK_FORM_TTL_MS`), so repeated presses cost no read;
  presses at once share the read. Nothing is stored.
- Only forms, title and headings are looked at: never a table, list or other
  text. Hidden and password values are `"(hidden)"`. A control whose name or
  id names a child (clubber, child, kid, student, member, person, ...) is
  `withheld: true`: no label, value or option texts (the count is kept), and
  digits in its name and id are masked `N`. Texts at most 80 chars, 200
  options a select, 300 controls a form, 20 forms.
- Refusals: 401 without a session; 503 `not-configured` (no TwoTimTwo
  secrets); 429 `read-busy` with `retryAfterMs`; 502 `signed-out` when the
  page is the login form; 502 with the client's own code otherwise
  (`twotimtwo-down`, `login-refused`, `login-backoff`, `timeout`, `network`,
  `http-404`, ...). A refusal is never kept.

### 10.12 The handbook sheets (BUILT, owner 2026-10-18)

Every club night at 4:00 pm Eastern the GitHub job `handbook-print.yml`
(`scripts/handbook/handbook-print.mjs`) asks this route for TwoTimTwo's
handbook check-off report for Cubbies, Sparks and T&T and emails the three as
PDFs in ONE message from the owner's Gmail to the downstairs Epson
(Epson Connect). Code: `handbook.js` (`HandbookSheets`), test
`test/handbook-sheets.test.js`.

| Route | Auth | Answer |
| --- | --- | --- |
| `GET /v1/print/handbook?club=cubbies\|sparks\|tnt[&balances=0\|1]` | token or session | the report's bytes, below |

- Auth: `Authorization: Bearer <HANDBOOK_TOKEN>` (a Worker secret, sent by
  ci.yml from the GitHub secret of the same name; compared in constant time)
  OR a signed-in session (so the owner can try it from a browser). Neither:
  401 `signed-out`. Registered `public` with the registry; the route checks
  its own two ways in. The secret unset: 503 `not-configured` (to any caller
  that got past the 401), as is a Worker with no TwoTimTwo sign-in.
- `club` (`HANDBOOK_CLUBS`): cubbies = club_id 1, sparks = 2, tnt = 3 (the
  form's select, read live 2026-10-18; Puggles 4, Trek 6, Journey 7 are not
  printed). Share balances (`print_balances=1`) on Sparks and T&T, off on
  Cubbies (owner); `balances=0|1` overrides. Anything else: 400 `bad-club` /
  `bad-balances`, no read.
- Not a club day (`watcher.clubToday()`, the shared rule; a station
  rehearsing counts as one): `200 {ok: true, noClub: true, today, next}`, NO
  TwoTimTwo read.
- Reads, each an interactive read on the one clock (`INTERACTIVE_WAIT_MS`)
  through the client's `page()` (its sign-in and lapsed-session handling):
  the form page `/meeting/handbook` (kind `handbook-form`) for its hidden
  `cal_id` (`calIdOf`: a scan of the `<input>` tags, no parse; kept in memory
  10 minutes, `HANDBOOK_CAL_TTL_MS`; the setup route 10.11 refreshes it too),
  then the report (kind `handbook`, `raw`): `GET /meeting/handbook?cal_id=<id>&club_id=<n>[&print_balances=1]&yt0=1`
  (`checked_in` left off: at 4 pm nobody is checked in). No `cal_id` on the
  form: 502 `no-meeting`.
- Answer: 200 with the report's bytes UNCHANGED and TwoTimTwo's own
  `Content-Type` (a PDF, or the HTML page; the job prints an HTML answer to a
  Letter PDF itself), plus `X-Handbook-Club`, `X-Handbook-Cal`,
  `X-Handbook-Balances`, `Cache-Control: no-store`. The body names children
  (full names on paper approved by the owner, 2026-10-18): it is never parsed
  (only a text answer is tested for the login form), stored, cached or logged;
  it is in memory for the one response. At most `PAGE_MAX` (4 MB).
- Refusals: 429 `read-busy` with `retryAfterMs`; 502 `signed-out` (the login
  form); 502 with the client's code otherwise (`twotimtwo-down`,
  `login-refused`, `login-backoff`, `timeout`, `network`, `http-404`, ...).

### 10.13 The Sparks remote and the classroom TV (BUILT, owner 2026-10-18)

"Similar to the journey remote, we need a sparks remote ... paste up to 4
YouTube videos ... a PDF or a image URL or file ... or simply text." A
leader's phone opens awana.kvbchurch.org/classroom/remote/
(`classroom/public/remote/`), signs in with the passphrase, edits ONE shared
list of buttons and presses them; the downstairs classroom TV
(`classroom/public/src/app.js`) shows what was pressed until someone presses
Back. /settings → Screens previews a look on the TV for a minute. Code:
`classroom.js`; rules (one copy, shared with the remote and the TV):
`../shared/classroomRemote.js`.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/classroom/buttons` | session | | `{rev, savedAt, buttons: {videos: [{id, title, youtube, start}], items: [{id, kind: image\|pdf\|text, title, file?, type?, heading?, text?, look?: page\|board}]}}` |
| `PUT /v1/classroom/buttons` | session | `{baseRev, buttons}` (cleaned by `sanitizeButtons`: at most 4 videos and 8 items) | `{ok, rev, savedAt, buttons}`; 409 `stale` (with the newest list) when `baseRev` is not the stored rev; 400 `file-missing` when an item names a file that is not finished here. Then every file no button names is deleted (an upload still under way, younger than an hour, stays; the file of the button on the TV stays while it is up) |
| `POST /v1/classroom/files` | session | `{type, bytes, name?}` (JPEG, PNG, GIF, WebP or PDF, at most 20 MB) | `{ok, id, parts, partBytes}` (96 KiB parts) |
| `POST /v1/classroom/files` | session | `{url, name?}` (https; a Google Drive share link becomes its download) | the Worker fetches it (25 s, 20 MB counted as it arrives, so a body with no length stops there; redirects followed by hand, at most 3, each https only, else 502 `redirects`), checks its first bytes are a picture or a PDF, stores it: `{ok, id, type, bytes, kind, name}`; 400 `link`/`type`, 413 `too-big`, 502 `unreachable`/`status`, 429 `busy` (another link copy is still running in this room: one at a time, each holds up to 20 MB in memory) |
| `PUT /v1/classroom/files/<id>/<n>` | session | the part's bytes (`application/octet-stream`), in order (a repeat of the last is taken again) | `{ok, next}`; 409 `order`; 400 `size` |
| `POST /v1/classroom/files/<id>/done` | session | | `{ok, id, type, bytes, kind}` once every part arrived and the first bytes match the type; 400 `parts`/`type` (a file that is not what it said is deleted) |
| `GET /v1/classroom/files/<id>` | session | | the file, streamed part by part, its own `Content-Type` |
| `POST /v1/classroom/remote` | session | `{action, data?}`: `show {button}` \| `back` \| `video {op: toggle\|play\|pause\|mute\|unmute \| seek {by: ±10} \| volume {step: ±1}}` \| `page {step: ±1}` \| `preview {look: cubbies\|sparks\|lobby}` \| `preview-end` \| `sparky`; never free text | `{ok, rev, screenOnline}`; 404 `no-button`; 409 `no-video`/`no-pdf`; 429 past 8 presses at once (4 a second after), per sign-in (the Journey remote's bucket) |
| `GET /v1/classroom/stage` | session | `?from=app` for KVBC Awana's display (not counted as the screen) | `{stage: {rev, show: {button, at, page} \| null, preview: {look, until} \| null, cmds: [{id, action: video\|sparky, data?, at}]}, watch, serverNow}` |
| `POST /v1/classroom/now` | session | `{now}` (`sanitizeClassroomNow`: view, button, title, page/pages, video {t, d, paused, muted, volume}, preview, board) | `{ok, watch}` |
| `GET /v1/classroom/remote/state` | session | | `{buttons, rev, savedAt, stage, now \| null, screenOnline, serverNow, watchMs}` |

- Storage: `classroom:buttons` (one put per edit), `classroom:stage` (one put
  per press; kept in memory after the first read, so the TV's poll reads
  nothing), `cmeta:<id>` and `cpart:<id>:<n>` (a 20 MB file is ~214 puts,
  once). Nothing here names a child: the buttons and files are the church's
  own lesson material.
- `show` puts a COPY of the button on the stage (editing or deleting the list
  never changes what is up). A video/page command needs a video/PDF up. A
  page turn is clamped to the page count the TV reported. A preview lasts
  `CLASSROOM_PREVIEW_MS` (one minute).
- Momentary commands (`cmds`) live `CLASSROOM_CMD_TTL_MS` (20 s), at most 8;
  the TV runs each id once.
- Doorbell: every stage change rings `changed {what: 'classroom', rev}`; the
  TV's embedded lobby passes it up (`lobby/src/lib/embed.js hostDoorbell`,
  the word and a whole-number rev only) and the TV reads the stage at once.
  The first remote read after a quiet spell rings it too (`watch: true`), so
  the TV reports straight away. Without the doorbell the TV reads every 30 s (5 s until 2026-11-03; under the 45 s online window).
- Watching: the TV posts `now` only while a remote read the state within
  `CLASSROOM_WATCH_MS` (30 s): on a change, and every 10 s while a video plays.
- Free plan: reads are memory; writes are one per edit or press; a part is one
  96 KiB put plus one small meta put.

Held look (2026-11-04): `preview {look, hold: true}` (the remote's Sparks screen tile) stores `preview {look, until: now + CLASSROOM_HOLD_MS (6 h), held: true}` and takes any shown button down; `back` and `show` take a HELD look down (a /settings one-minute preview is left alone).

### 10.14 The presentation (BUILT, owner 2026-11-01)

The congregation deck from AwanaReports (`deck/index.html`, rebuilt weekly) on a
screen of its own: awana.kvbchurch.org/presentation/ (`site/presentation/`), and
KVBC Awana's "Presentation" display screen (TV window = the deck, Settings window =
the presenter view). Code `src/presentation.js`; tests `test/presentation.test.js`.

- SEALED end to end (owner: "Sealed"): the weekly job (AwanaReports
  `refresh-data.yml` -> this repo's `scripts/presentation/publish-deck.mjs`) seals
  `{html, builtAt}` to `history:pub` with `shared/cloud-crypto.js` `sealDocument`
  (ECIES, AAD prefix `doc1:`, HKDF info `kvbc-doc-v1`, padded to the next 64 KiB,
  at most 4 MiB; a document never opens as a history row or the reverse). The
  Worker stores and streams ciphertext only; the page opens it with the history
  key the passphrase unwraps (memory only, non-extractable).
- Machine token: Worker secret `PRESENTATION_TOKEN` (`Authorization: Bearer`;
  ci.yml "Set the Worker's secrets" pushes it from the GitHub secret of the same
  name; AwanaReports holds the same value). No secret = 503 `not-configured`.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/presentation/key` | token or session | | `{ok, pub, kid}` = `history:pub`; 404 `no-key` |
| `POST /v1/presentation/deck` | token | `{v:1, id, night, kind:'deck', kid, epk, iv, chars, builtAt?}` | `{ok, rev, parts, partChars}`; 400 `bad-deck`; 409 `wrong-key` (kid is not the current history kid). Starting again drops an unfinished upload. |
| `PUT /v1/presentation/deck/:rev/:n` | token | text: the next `partChars` (96 KiB) base64 characters of `ct` | `{ok, next}`; 409 `order`; 400 `size` |
| `POST /v1/presentation/deck/:rev/done` | token | `{}` | `{ok, rev}`: it is now THE deck; the old one's parts are deleted. 400 `parts` |
| `GET /v1/presentation/deck` | session | | the sealed deck as one JSON `{v, id, night, kind, kid, epk, iv, rev, builtAt, ct}`, streamed part by part; 404 `no-deck` |
| `GET /v1/presentation/state` | session | | `{ok, deck: {rev, builtAt}\|null, slide: {index, rev, at}}` (memory after the first read) |
| `POST /v1/presentation/go` | session | `{index}` (0..999) | the state; last press wins; the same index again changes nothing |

Doorbell (2026-11-03): a slide change (`go` that moved the slide) rings `changed {what: 'presentation', slide: <rev>}` and a finished deck upload `changed {what: 'presentation', deck: <rev>}` on the live channel; the pages read the state then, polling only every 2 minutes while their socket is open. Other screens ignore the word.

Storage: `pres:deck`, `pres:up`, `pres:part:<rev>:<n>`, `pres:slide`. Screens read
the state on the doorbell above (polling 0.8 s / 1.5 s only while their socket is down).

### 10.15 The poster contest vote tally (BUILT, owner 2026-11-04)

Six shared counts for awana.kvbchurch.org/tools/tally/ (`site/tools/tally/`): the paper
ballot's two divisions, posters 1 to 3 each, by number only (never a child's name).
Code `src/tally.js`; tests `test/tally.test.js`. Storage `tally:poster`
`{counts: {older: [n,n,n], younger: [n,n,n]}, rev, at}`. Each press is one synchronous
step, written through; a count never goes below 0. A change rings
`changed {what: 'tally', rev}` (other screens ignore the word).

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/tally` | session | | `{ok, counts, rev, at}` |
| `POST /v1/tally` | session | `{division: 'older'\|'younger', poster: 1..3, delta: 1\|-1}` | the state; 400 `bad-press` |
| `POST /v1/tally/reset` | session | `{}` | the state, every count 0 |

### 10.16 Print from the letterhead page (BUILT, owner 2026-11-04)

awana.kvbchurch.org/tools/print/ uploads a PDF and a number of copies, or asks for
today's handbook sheets; the Worker starts the GitHub Actions print job
(`letterhead-print.yml` / `handbook-print.yml`) with the secret `PRINT_DISPATCH_TOKEN`
(a fine-grained GitHub token, this repo only, Actions: read and write; setup in
`worker/README.md`). Without it the page's routes answer 503 `not-configured`.
Code `src/prints.js`; tests `test/prints.test.js`.

The PDF is scrambled IN THE BROWSER (AES-256-GCM, a fresh key; base64 of IV + ciphertext)
and stored as `prints:part:<id>:<n>` pieces of 96 KiB (`prints:up` the record, ONE upload
at a time, deleted after an hour unprinted). "Send" passes `pdf_job: <id>.<key>` and
`copies` to the job; the key is never stored here. The job reads the ciphertext with the
machine token (`PRINT_FETCH_TOKEN` when that optional secret is set, and then ONLY it;
else `HANDBOOK_TOKEN`), opens it, mails it (copies as pages of ONE PDF) and deletes
it. The dispatch starts only `DISPATCH_WORKFLOWS` (letterhead-print.yml,
handbook-print.yml, cast-convert.yml); any other file is refused before GitHub is asked. A send is marked BEFORE the dispatch, so a second tap never prints twice; a refused
dispatch can be tried again. The handbook button: one print per 2 minutes.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/prints` | session | | `{ok, ready}` (`ready` = the token is set) |
| `POST /v1/prints/pdf` | session | `{chars, name, copies: 1..100}` | `{id, parts, partChars}`; 400 `size` (over 15 MB) / `copies` |
| `PUT /v1/prints/pdf/:id/:n` | session | one piece (text) | `{next}`; 409 `order`, 400 `size` |
| `POST /v1/prints/pdf/:id/send` | session | `{key}` (43 base64url) | `{copies, name}`; 409 `sent`, 400 `parts`/`bad-key`, 502 `dispatch` |
| `GET /v1/prints/pdf/:id` | machine token | | `{name, ct}` streamed |
| `DELETE /v1/prints/pdf/:id` | machine token | | `{ok}` |
| `POST /v1/prints/handbook` | session | `{}` | `{ok}`; 429 `just-sent`, 502 `dispatch` |

### 10.17 The game time scoreboard (BUILT, owner 2026-11-05)

Four colour teams (blue top-left, red top-right, yellow bottom-left, green bottom-right)
for T&T, Sparks and Cubbies, scored from a leader's phone
(awana.kvbchurch.org/lobby/scoreboard.html; also a button on the projector remote) and
shown big on the game time projector, plus a stopwatch / countdown timer both share.
Code `src/scoreboard.js`, rules `shared/scoreboard.js` (one copy for the Worker, the
projector and the phone); tests `test/scoreboard.test.js`. Storage `score:board` (numbers
only, never a name; shape in `shared/scoreboard.js`). Each press is one synchronous
step, written through. A new night (the church's local date) starts every club at 0
with no club up and no clock.

- `active` is the club on the wall; while it is set the projector shows its scores
  whatever the schedule says, until End or another club (owner: "it shouldn't switch
  over to the next club until the leader hits an end button ... or switched toggles").
- End, or a switch to another club, sets `finale` (that club's final scores) when anyone
  scored; the projector plays the winner (or "IT'S A TIE!") for 8 s.
- The clock is anchored to the Worker's clock (`startedAt`, `elapsedMs`); every answer
  carries `serverNow`, and the screens time it against their measured offset.
- Every change rings `changed {what: 'scoreboard', rev, board, now}` CARRYING the board,
  so screens draw it without another request (other screens ignore the word).
- Game brackets (owner 2026-12-02: "live game brackets"): `board.brackets[club]` is `null` or
  `{id, club, teams, third, results: [{match, team}], at}` (team ids and match ids only; rules
  and the derived tree in `shared/scoreboard.js` "Game brackets"). One per club, only while
  that club is up: End, a switch to another club, a new team setup and a new night all drop it
  (`bracketSeq`, the night's count of brackets started, starts at 0 each night and is the
  shuffle's counter). `teams` is the seed order: the club's setup order, or, with `shuffle`,
  a seeded shuffle of (night, club, counter) (never Math.random). A tap id (`id`, 8-40 of
  `A-Za-z0-9_-`) counts once like a point's (the same 500-id memory), and a win or undo is
  harmless to send again anyway: the same winner is no change, and an undo naming `match`
  only takes back the last tap if that match is the last one decided. Match ids repeat in
  every bracket, so a win or undo also names its bracket (`bracket` = `brackets[club].id`
  when the tap was made); one for another bracket than the running one is refused 409
  `stale` (IP-20261209-01: a retried tap, or one on its way when a new bracket started,
  must never decide the new bracket's match). A tap without `bracket` (an older phone) is
  taken as before.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/scoreboard` | session | | `{ok, board, serverNow}` |
| `POST /v1/scoreboard/club` | session | `{club: 'tnt'\|'sparks'\|'cubbies'}` | the state; 400 `bad-club` |
| `POST /v1/scoreboard/point` | session | `{club, team, delta: 1\|-1, id?}` (`id` 8-40 of `A-Za-z0-9_-`: the phone's tap id; a tap sent again with the same id after a lost answer counts once, the last 500 ids kept in memory; `team` one of the club's setup: blue/red/yellow/green, boys/girls, leaders/kids) | the state (never below 0, at most 999); 409 `not-active` (with the board) when that club is not up, 409 `not-playing` when the team is not in its setup; 400 `bad-point` |
| `POST /v1/scoreboard/bracket` | session | `{club, teams: [team...], shuffle?: boolean, third?: boolean, id?}` (2 or more of the club's setup teams; `third` = a third-place match, off by default, only with 4+ teams) | the state with `brackets[club]` set (a new one replaces the old); 400 `bad-bracket`; 409 `not-active` (that club is not up), 409 `not-playing` (a team not in the club's setup) |
| `POST /v1/scoreboard/bracket/win` | session | `{club, match: 'r0m0'\|...\|'third', team, id?, bracket?}` (`bracket` = the id of the bracket the tap was made against) | the state with that match decided; 400 `bad-win`; 409 (each with the board) `no-bracket`, `stale` (`bracket` is not the running bracket's id: a tap for an earlier bracket, final, the phone does not send it again; IP-20261209-01), `no-match`, `not-ready`, `not-in-match`, `decided` (that match already has the other winner) |
| `POST /v1/scoreboard/bracket/undo` | session | `{club, match?, id?, bracket?}` | the state with the last tap taken back (no change when `match` is not the last one decided, or nothing was tapped); 400 `bad-undo`; 409 `no-bracket`, `stale` (as for a win) |
| `POST /v1/scoreboard/bracket/end` | session | `{club}` | the state with that club's bracket gone; 400 `bad-bracket` |
| `POST /v1/scoreboard/end` | session | `{}` | the state, `active: null` (and that club's bracket dropped with it) |
| `POST /v1/scoreboard/sounds` | session | `{on: boolean}` | the state; `sounds` = the projector's point chimes and timer buzzer on (or the projector's own Countdown sounds switch); kept across nights; 400 `bad-sounds` |
| `POST /v1/scoreboard/setup` | session | `{club, setup: 'four'\|'boys-girls'\|'red-green'\|'blue-yellow'\|'leaders-kids', keep: boolean}` | the state; `keep: false` = a new game (the old setup's finale when that club is up and anyone scored, the new teams at 0), `keep: true` = the new teams keep tonight's scores; 400 `bad-setup`. Each club's setup lasts the night |
| `POST /v1/scoreboard/clock` | session | `{op: 'start', kind: 'stopwatch'}` / `{op: 'start', kind: 'timer', durationMs: 1000..3600000}` / `{op: 'pause'\|'resume'\|'clear'}` | the state; 400 `bad-clock`; 409 `no-clock` |

### 10.18 Cast, the lobby computer's AirServer-like screen (BUILT, owner 2026-11-08)

Owner 2026-11-08: "set it up kind of like an air server ... present from their laptop but
through a webpage that is controlling that computer"; "TV code only". KVBC Awana's tray turns
the Cast screen on (https://cast.kvbchurch.org/screen/, `site/cast/screen/`, signed in like every screen); it opens a ROOM and shows
a six-digit CODE. A presenter on https://cast.kvbchurch.org (Cast's own site, Pages project `kvbc-cast`, since 2026-11-09;
awana.kvbchurch.org/cast 301s there) types the code (no passphrase) and gets
a TOKEN, carried as `X-Cast-Token` on the presenter routes. Engine = the Sparks remote's
(`worker/src/classroom.js`, rules `shared/classroomRemote.js`) in a second room (`worker/src/cast.js`;
storage `cast:stage`, `castmeta:<id>`/`castpart:`, `cast:room {code, at, tokens: [{hash, at}]}`,
`cast:tv-seen` (when the TV page last read the room, ms; written at most once a minute, `CAST_TV_SAVE_MS`);
doorbell `changed {what: 'cast', rev, rtc?}`). Opening (a new code) or closing clears the stage,
every file and every token. More than `JOIN_FAILS_MAX` (20) wrong codes within `JOIN_WINDOW_MS`
(10 min) refuse every join for the rest of the window; tokens stored hashed (SHA-256), at most 20,
each good for `TOKEN_TTL_MS` (8 h).

Pass the remote (owner 2026-11-15: "Hand the presenter spot to a second person with one tap, where
today a second person is simply refused"): the presenter's `POST /v1/cast/pass` makes a one-time
PASS CODE, stored hashed in `cast:room` as `pass {hash, at, by}` (SHA-256 of `pass:<code>`; `by` =
the passer's token hash). `POST /v1/cast/join {code}` takes it in the same field as the TV's code:
a live pass (within `CAST_PASS_TTL_MS`, its passer still connected) hands the spot over at once,
whoever is presenting: the joiner's token REPLACES the passer's (`{ok, token, ttlMs, passed: true}`),
the pass is spent, the passer's screen-share relay is revoked (what is on the TV stays), and the
passer's token hash goes on `passed [{hash, at}]` (the last 4, each for `TOKEN_TTL_MS`), so its next
call is 401 `passed` ("You passed the remote...") instead of 401 `token`. A wrong pass code is a
wrong code (counted in `cast:fails`, the same 403 `refused`, whose words now say the presenter can
tap Pass the remote); rotating the code, `leave` (the passer's own), `kick`, `reset`, `open` and
`close` drop the pass. The desk has no pass route (it never holds the presenter's spot). Tests
`worker/test/cast.test.js` ("Cast: pass the remote"), `site/test/cast.test.mjs`.

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `POST /v1/cast/open` | session (the Cast screen) | `{}`, `{localSlides: true}` (the app can make slides from a PowerPoint itself: "PowerPoint on the lobby computer", below) and/or `{resume: true}` (the page reloading, the app updating or restarting, a crash) | `{ok, code}`: a fresh code; whatever was up, every file and token gone; `localSlides` kept on `cast:room` (a room opened without it has none). With `resume: true` and a room that has a code (never after a real close) that is either softly closed less than 3 minutes ago (`CAST_RESUME_MS`) or was read by the TV page within the last 5 minutes (`CAST_TV_SEEN_MS`; `cast:tv-seen`, so also when the service slept or restarted in between): `{ok, code, resumed: true}`, the SAME room (code, tokens, files, what is up kept; the soft mark cleared). Anything else opens fresh as above |
| `POST /v1/cast/close` | session | `{}` or `{soft: true}` (the TV page unloading: it cannot tell a reload from a quit) | `{ok}`: no code, nothing kept (KVBC Awana turning Cast off). With `soft: true`: `{ok, soft: true}`, the room only marked `closing` (nothing cleared) for 3 minutes; a page that opens with `resume` brings it back, else the next read (join, a presenter call, the TV's read) closes it for real. While `closing`, `POST /v1/cast/join` is 503 `closing` ("The TV is starting again...", `retryAfterMs`). A soft close with no room open, or after a real close, does nothing |
| `GET /v1/cast/screen` | session | | as `GET /v1/classroom/stage` (so `serverNow` too) plus `code`, `revealAt`, `touchedAt` (when a presenter or the desk last pressed, in the Worker's memory only, 0 if none), `presenter` (true while a presenter holds the room: a live token used within `PRESENTER_IDLE_MS`, the desk state's own rule; owner 2026-11-26, the TV's backup read is 30 s while someone presents or something is up, 2 min otherwise; a successful `POST /v1/cast/join` rings `changed {what: 'cast', presenter: true}` so the TV reads at once) and `house {line}` (the house slide's line, below: the TV needs no request of its own for it) |
| `GET /v1/cast/screen/files/:id` | session | | the file (as 10.13) |
| `POST /v1/cast/screen/now` | session | `{now}` | as `POST /v1/classroom/now` (views add `screen`, `waiting`) |
| `GET /v1/cast/screen/signal` | session | | `{signal: {type: 'offer', id, sdp} \| null, id}`: the share's offer |
| `POST /v1/cast/screen/signal` | session | `{signal: {type: 'answer', id, sdp}}` | `{ok}`; 409 `no-offer`, `ended` |
| `POST /v1/cast/screen/back` | session | `{}` | as a presenter's Back (a video that ended takes itself down) |
| `POST /v1/cast/screen/next` | session | `{button}` (the stage button of the slide whose video ended, `onEnd: 'next'`) | as `POST /v1/cast/plan/show {next: true}` (no `plan` in the answer), taken ONLY while `button` is still up and is the plan's own (checked in the same synchronous step as the claim): else 409 `moved`, so a late or repeated end never skips twice; 400 `button` |
| `GET /v1/cast/screen/convert/:id/job` | session (the lobby computer) | | a phone's PowerPoint to make into slides HERE (below): only while it is the lobby's (`local`, `converting`) and its key is in memory; marks `claimedAt`; the ciphertext's bytes as the job's route sends them, plus header `X-Convert-Key: <key>`. Else 404 `no-upload` (handed to the cloud, done, failed, or the key lost) |
| `PUT /v1/cast/screen/convert/:id/notes` | session | as the job's `notes` | as the job's `notes` (its own edge cap, `CAST_NOTES_MAX_BYTES`); only while `converting` and the lobby's or handed to the cloud from it, else 404 `no-upload` |
| `PUT /v1/cast/screen/convert/:id/result` | session | as the job's `result` (20 MB at most, its own edge cap) | as the job's `result`, the same rule; the key leaves memory |
| `POST /v1/cast/screen/convert/:id/failed` | session | `{reason}` | `{ok}`: NOT a failure: the cloud job takes it (below) |
| `POST /v1/cast/reset` | session (KVBC Awana's tray "Show Cast code") | `{}` | `{ok, code}`: everything down, every file gone, nobody connected, the SAME code |
| `POST /v1/cast/kick` | session (KVBC Awana's tray "Disconnect the presenter") | `{}` | `{ok, disconnected}`: whoever is connected is let go; what is on the TV stays |
| `POST /v1/cast/join` | public | `{code}` (spaces ignored) | `{ok, token, ttlMs}`; 403 `off`; 403 `refused` for BOTH a wrong code and a right code while another presenter's token is live and was used within `PRESENTER_IDLE_MS` 30 min (ONE presenter at a time, owner 2026-11-08; one answer so a busy room never confirms a guess, security review 2026-11-09); 429 `locked` for a network (IPv4 address, IPv6 /64) with `JOIN_NET_FAILS_MAX` 10 wrong codes in `JOIN_WINDOW_MS` 10 min. `JOIN_FAILS_MAX` 20 wrong codes from anywhere in the window ROTATE the code (rings `changed {what: 'cast'}`, the TV reads the new one; the presenter stays connected). Counts are stored (`cast:fails`) |
| `POST /v1/cast/leave` | public + token | `{takeDown?: true}` | `{ok}`: this presenter's token is dropped (the room is free); `takeDown` puts the TV back to its code first (the page's "Display code") |
| `POST /v1/cast/pass` | public + token | `{}` or `{cancel: true}` | `{ok, code, ttlMs, expiresAt}`: PASS THE REMOTE (below), a one-time six-digit pass code (never the TV's code), good for `CAST_PASS_TTL_MS` 2 min, one at a time (a new one replaces it; `cancel` takes it back: `{ok}`); 429 `too-many` past `PASSES_PER_HOUR` 20 a token |
| `GET /v1/cast/youtube?q=` | public + token | | `{ok, results: [{youtube, title, channel, seconds}]}` (at most 8; YouTube Data API with secret `YOUTUBE_API_KEY`, safe search strict, embeddable only; kept 10 min; `YOUTUBE_PER_HOUR` 60); 503 `not-configured`, 502 `youtube`, 429 `too-many` |
| `GET /v1/family/youtube?q=` | public + `Authorization: Bearer <FAMILY_YOUTUBE_TOKEN>` | | the same answer as `/v1/cast/youtube` (the same search, cache and YouTube key) for the owner's family wall calendar (owner 2026-12-13), counted on its OWN `FAMILY_YOUTUBE_PER_HOUR` 20 so it never uses Cast's 60; 503 `not-configured` without the secret, 403 `refused` for a wrong token, 429 `too-many` |
| `GET /v1/cast/state` | public + token | | as `GET /v1/classroom/remote/state` (reading it is watching) plus `plan` (the plan, below) and `lineup` (the plan as one flat list, for a page from before 12.0) |
| `PUT /v1/cast/plan` | public + token | `{baseRev, sections: [{id, title, folded?, entries: [{id, item}]}]}` (the whole plan, in order) | `{ok, plan}`; 409 `stale` with `plan` as it is now; 400 `full` (more than `CAST_PLAN_SECTIONS_MAX` 30 sections, `CAST_PLAN_ENTRIES_MAX` 300 entries in all, or `CAST_PLAN_CHARS_MAX` 768 KiB of items), `esv`, `entry`, `file-missing`; 429 (the press pace). Its own edge cap and body read, `PLAN_BODY_MAX` 1.5 MiB |
| `POST /v1/cast/plan/show` | public + token | `{id, page?}`, `{next: true}` or `{prev: true}` (`page`: slides only, the slide to start at) | as `POST /v1/cast/press` `item` (`button`, `rev`, `screenOnline`) plus `plan`; 404 `no-entry` (with `plan`); 409 `end` / `start` / `empty` |
| `PUT /v1/cast/lineup` | public + token | `{baseRev, entries: [{id, item}]}` (the old whole list; kept for one release) | `{ok, lineup}` while the plan is ONE section of at most `CAST_LINEUP_MAX` 12 entries (the list becomes its entries); else 409 `plan` (no list, so an old page says why and stops); 409 `stale` with `lineup`; 400 `full`, `entry`, `esv`, `file-missing` |
| `POST /v1/cast/lineup/show` | public + token | `{id, page?}` or `{next: true}` (kept for one release) | as `POST /v1/cast/plan/show`, answering `lineup` (the flat list) instead of `plan` |
| `POST /v1/cast/press` | public + token | as `POST /v1/classroom/remote`; `item {item}` puts a video, text, picture or PDF up directly (its file a finished file of this room, else 400 `file-missing`), `screen {title?}` puts a shared screen up, `black {on: true\|false}` makes the TV black over whatever is up or shows it again (Black, below); an `item` may also be a countdown `{kind: 'timer', seconds, title?}`, the clock `{kind: 'clock'}` or Scripture `{kind: 'scripture', ref, pages}` (below) | as 10.13 plus `button` (the new stage button's id) for `item`/`screen`; `black` that changes nothing answers `{ok, already: true, rev}` |
| `POST /v1/cast/pointer` | public + token | `{x, y, on}` (fractions of the slide, 0 to 1, clamped; `on` false = the finger lifted) | `{ok}`: THE POINTER (below), rung straight on as `changed {what: 'cast', pointer: {x, y, on, button}}` and never stored; 400 `pointer`; 409 `not-slides` (no slides up (a PDF item or, KVBC Awana 12, a Cast `slide`), or the TV black); 429 `too-many` past `CAST_POINTER_PER_MIN` 300 a minute from one caller |
| `POST /v1/cast/files`, `PUT /v1/cast/files/:id/:n`, `POST /v1/cast/files/:id/done` | public + token | as 10.13 (a `{url}` copy too: a Google Slides/Docs link is copied as its PDF export) | as 10.13. The room holds at most `CAST_FILES_MAX` 12 files and `CAST_BYTES_MAX` 240 MB (one clip + two 20 MB files, unfinished uploads counted); a new one past either first deletes the room's dropped uploads (unfinished, no part for `CAST_UPLOAD_QUIET_MS` 3 min) and then its oldest finished files, never one on the TV, else 413 `room-full`. 429 `too-many`: past `CAST_FILES_PER_HOUR` 30 starts per token an hour, or the room's `CAST_UPLOAD_BYTES_PER_HOUR` 300 MB (whoever sends; a new token does not reset it). A `{url}` copy while another is still running in the room: 429 `busy`. Rates are memory only |
| `POST /v1/cast/signal` | public + token | `{signal: {type: 'offer', id, sdp}}` (id = the screen button's) | `{ok}`; 409 `ended` |
| `GET /v1/cast/signal?id=` | public + token | | `{signal: {type: 'answer', id, sdp} \| null, id}` |
| `GET /v1/cast/ice?id=` | public + token | id = the screen share now up | `{ok, iceServers, relay, reason?}`: Cloudflare STUN always; TURN credentials (worker/src/turn.js) when the secrets `CF_TURN_KEY_ID` + `CF_TURN_API_TOKEN` are set, one set per share for both ends (never a second for the same share), `TURN_TTL_S` 2 h, revoked at Cloudflare when the share ends or is replaced and when the Cast presenter leaves or is disconnected; at most `TURN_SHARES_PER_HOUR` 4 shares an hour per starter (the share's Cast token or classroom session, whoever asks); `reason` `not-configured` / `month-cap` / `too-many` / `cloudflare` with STUN only; 409 `ended` for another share |
| `GET /v1/cast/screen/ice?id=` | session (the Cast screen) | | as above |
| `GET /v1/cast/files/:id` | public + token | | the room's file (as 10.13): the phone's preview of the slides on the TV |
| `POST /v1/cast/convert` | public + token | `{bytes, name}` (bytes = the SCRAMBLED PowerPoint's: 12-byte IV + AES-256-GCM ciphertext; at most `CONVERT_MAX_BYTES` 40 MB + 28) | `{ok, id, parts, partBytes}` (96 KiB); 503 `not-configured` (no `PRINT_DISPATCH_TOKEN`, or neither `CAST_CONVERT_TOKEN` nor `HANDBOOK_TOKEN`), 413 `too-big`, 413 `room-full` (no room left for the slides' PDF, as files), 429 `busy` (`CONVERT_PENDING_MAX` 3 waiting), 429 `too-many` (`CAST_CONVERTS_PER_HOUR` 6 per token an hour, or the room's byte allowance) |
| `PUT /v1/cast/convert/:id/:n` | public + token | the part's bytes, in order | `{ok, next}`; 404 `no-upload`, 409 `order`, 400 `size` |
| `POST /v1/cast/convert/:id/start` | public + token | `{key}` (43 chars base64url) | `{ok, status: 'converting'}`: starts GitHub `cast-convert.yml` with input `job` = `<id>.<key>` (the key in memory only); marked before the dispatch (a second tap starts nothing); 502 `dispatch` (left `uploading`, try again), 429 `too-many` (`CONVERT_PER_HOUR` 10 a room) |
| `GET /v1/cast/convert/:id` | public + token | | `{ok, status: uploading\|converting\|done\|failed, where?, fallback?, file?, notes?, error?}`: while `converting`, `where` is `lobby` (on the lobby computer, below) or `cloud` (the GitHub job; `fallback: true` when the lobby computer handed it on; owner 2026-11-29, clear progress); `file` = a finished PDF file of the room (put it up with `item`), with `notes` true when speaker notes came with it (below); `error` one of `CONVERT_FAILS` (`type`, `too-big`, `convert`, `key`) |
| `GET /v1/cast/convert/:id/job` | machine (`CAST_CONVERT_TOKEN` when that optional secret is set, and then ONLY it; else `HANDBOOK_TOKEN`; the same for `result` and `failed`) | | the ciphertext's bytes |
| `PUT /v1/cast/convert/:id/result` | machine | the PDF's bytes (20 MB at most) | `{ok, id}`: kept as a file of the room, status `done`; not a PDF: 400 `type`, status `failed` |
| `POST /v1/cast/convert/:id/failed` | machine | `{reason}` | `{ok}`: status `failed` |
| `PUT /v1/cast/convert/:id/notes` | machine | the speaker notes SEALED by the job with the conversion's own key (12-byte IV + AES-256-GCM of `{v: 1, notes: [one string per slide]}`; 29 bytes to `CAST_NOTES_MAX_BYTES` 256 KiB, its own edge cap) | `{ok}`, only while `converting` (before the PDF; else 404 `no-upload`); 400 `empty`, 413 `too-big`. Kept as `castconvnotes:<id>`; the PDF's result moves it to `castnotes:<fileId>` (status then `notes: true`) |
| `GET /v1/cast/files/:id/notes` | public + token | | the slides' sealed notes (bytes, `no-store`); 404 `no-notes`. No desk or screen twin: only the presenter's page, which made the key, opens them |

**The desk** (owner 2026-11-09): KVBC Awana's back-of-house "Cast control" window on the lobby
computer's other monitor (`https://cast.kvbchurch.org/desk/`, `site/cast/desk/`) does everything a
presenter does, always ALONGSIDE the one phone presenter. Its credential is the computer's own sync
session (`Authorization: Bearer`, the sign-in the app already uses for open, close, reset and kick;
handed to the page by the app's bridge), so these are ordinary `session` routes. It holds no token
and is never the presenter: it never blocks a join, is never refused `busy`/`refused`, and no join,
leave, kick or reset touches it; between it and the phone the last press wins. The routes run the
presenter's own code with the caller named `DESK` ('desk', never a token hash), so the room caps
(`CAST_FILES_MAX`, `CAST_BYTES_MAX`), the room's `CAST_UPLOAD_BYTES_PER_HOUR`, the per-caller hourly
rates (`CAST_FILES_PER_HOUR`, `CAST_CONVERTS_PER_HOUR`) and the press bucket apply to it as to a
presenter, with an allowance of its own; its file parts get the same edge cap (`BODY_CAPS`). No
screen-share signal or ICE routes (it is the TV's own computer).

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/cast/desk/state` | session | | as `GET /v1/cast/state` (reading it is watching) plus `code` (always, whether or not the TV shows it), `presenter` (a phone is connected and not idle), `house {line}` (the house slide's line, so the desk's field fills itself), `plan` and `lineup` |
| `GET /v1/cast/desk/house` | session | | `{ok, house: {line, savedAt}}` (`''` and `null` when never set) |
| `PUT /v1/cast/desk/house` | session | `{line}` (a string; cleaned to ONE line of at most `CAST_HOUSE_LINE_MAX` 60 with the shared `oneLine`; `''` = the logo alone) | `{ok, house: {line, savedAt}}`; rings `changed {what: 'cast', rev, house: true}` so the TV reads it at once; 400 `line` when it is not a string |
| `POST /v1/cast/desk/reveal` | session | `{}` | `{ok}`: the TV shows its code for `REVEAL_MS` (`revealAt`); nobody is let go, nothing taken down |
| `POST /v1/cast/desk/press` | session | as `POST /v1/cast/press` | as `POST /v1/cast/press` (Back takes down what is up) |
| `POST /v1/cast/desk/pointer` | session | as `POST /v1/cast/pointer` | as `POST /v1/cast/pointer` (its own allowance) |
| `PUT /v1/cast/desk/plan`, `POST /v1/cast/desk/plan/show` | session | as the presenter's | as the presenter's (ONE plan for the room: the desk and the phone edit the same plan) |
| `PUT /v1/cast/desk/lineup`, `POST /v1/cast/desk/lineup/show` | session | as the presenter's | as the presenter's (kept for one release, mapped onto the plan) |
| `GET /v1/cast/desk/youtube?q=` | session | | as `GET /v1/cast/youtube` |
| `POST /v1/cast/desk/files`, `PUT /v1/cast/desk/files/:id/:n`, `POST /v1/cast/desk/files/:id/done`, `GET /v1/cast/desk/files/:id` | session | as the presenter's | as the presenter's (the same room, caps and rates; the caller `DESK`) |
| `POST /v1/cast/desk/convert`, `PUT /v1/cast/desk/convert/:id/:n`, `POST /v1/cast/desk/convert/:id/start`, `GET /v1/cast/desk/convert/:id` | session | as the presenter's | as the presenter's |

The pointer (owner 2026-11-15: "Drag on the phone's preview and a dot follows on the TV"): while
slides (a PDF item) are up and the TV is not black, press-and-drag on the phone's big preview of the
slide (and on the desk's big slide or its live miniature of the TV) sends the place as fractions of
the slide, ONLY while a finger or the mouse is down: the newest place, at most one every
`CAST_POINTER_GAP_MS` 125 ms (about 8 a second) and never a second while one is on its way, then one
last with `on: false`. The Worker cleans it (`sanitizePointer`, shared), checks the stage, and rings
it straight on, `changed {what: 'cast', pointer: {x, y, on, button}}` (`button` = the slides' stage
button; no `rev`); nothing is stored and the stage does not move. The TV moves its dot from the ring
ALONE (no read), only over the slides that button put up, gone 1 s after `on: false` (2.5 s after
the last place when a lift never arrives), and hides it on a page turn, Black or a new item. Cost
(the free plan's 100,000 requests a day, each `/api` call counted twice): a minute of dragging is at
most `CAST_POINTER_PER_MIN` 300 calls from one caller (600 requests); a continuous drag of more than
about 35 s in one minute rests the dot until the minute turns. No traffic at all when nobody drags.
Cast only (the classroom room has no pointer route). Tests `worker/test/cast.test.js` ("Cast: the
pointer for slides"), `shared/classroomRemote.test.js`, `site/test/cast.test.mjs`.

The house slide (owner 2026-11-11: "All of those sound fantastic. Let's build them"): with nothing
up and the code not asked for, the TV shows the church's logo on cream and ONE optional line, with a
small hint "Click for the Cast code" (every way of asking for the code is as before: a click or key
on the TV, the tray, `leave {takeDown}`, `desk/reveal`; the code screen shows for `REVEAL_MS`, then
the house slide is back). The line is the church's own, not a guest's: storage `cast:house {line,
savedAt}` under its own key, set only through the desk routes above (the computer's sign-in), read
by the TV inside `GET /v1/cast/screen`. `open`, `close`, `reset`, `kick` and `leave` never clear it.
One write, the last one wins. A computer with one monitor has no desk window: the logo alone.
Rules `shared/classroomRemote.js` (`CAST_HOUSE_LINE_MAX`, `sanitizeHouse`). Tests
`worker/test/cast.test.js` ("Cast: the house slide line").

Scripture by reference (King James only): one more item kind, Cast only (`CAST_ONLY_KINDS`; the
classroom room answers 400 `not-here` and its button list drops it). `scripture {ref, pages}`: the
presenter page or the desk reads the typed reference with `site/cast/bible/reference.js` against the
King James index and fetches only that book's file from its own site (`bible/kjv/`, static files the
build copies into the Cast site; no Worker request), and sends the verses already cut into pages
(`pagesFor`, 380 characters a page). The shared rules take `ref` (one line of `CAST_SCRIPTURE_REF_MAX`
40), 1 to `CAST_SCRIPTURE_PAGES_MAX` 40 pages of one line of at most `CAST_SCRIPTURE_PAGE_MAX` 600, at
most `CAST_SCRIPTURE_TEXT_MAX` 8,000 characters in all (the parser's longest 40 verses are under
8,000), and MAKE `label` and `title` = `ref` + " (KJV)" (anything sent is replaced). The `page` press
steps it like a PDF, clamped to its own page count (no TV report needed). The TV reports the view
`scripture` with `page`/`pages`. Allowed in the line-up. Tests `worker/test/cast.test.js` ("Cast:
Scripture"), `shared/classroomRemote.test.js`, `site/test/cast.test.mjs`.

The line-up (owner 2026-11-11: "Load several things before the event (a video, the slides, a picture)
and tap through them in order. Today each one goes up the moment you send it"): storage `cast:lineup
{rev, savedAt, entries: [{id, item}], on, button}` (`worker/src/doc.js`, so the rev check and the write
are one synchronous step). An entry's `item` is exactly what an `item` press takes (a YouTube video,
a clip, a Facebook video, a picture, slides, text, a countdown, the clock; never a shared screen; a
countdown's `endsAt` is left off and set when it goes up); a file must be a finished file of the room.
At most `CAST_LINEUP_MAX` 12 entries and `CAST_LINEUP_CHARS_MAX` 96 KiB of items (shared
`cleanLineupEntries`, all or nothing; reads through `sanitizeLineup`). An edit is the WHOLE list with
the rev it was read at (add, move and remove are the page's new list; a 409 hands back the list and
the page makes its change again once). Loading puts nothing on the TV and rings nothing: only the
control pages read the line-up, inside the state they already read every 2 s. `show {id}` and
`show {next: true}` put one entry up as an ORDINARY `item` press (the press bucket; Black cleared and
Back as for any item); `on` = the entry put up last (Next goes on after it, wherever it now is in the
list; removing it hands `on` to the nearest entry before it), claimed in one synchronous step so two
quick Nexts never show one entry twice; `button` = the stage button it made, so a page tells "on the TV
now" from "shown last". The room's: cleared with the files by `open`, `close` and `reset`; its files
are never taken by `makeRoom`. Slides in the line-up (owner 2026-11-29: "a PowerPoint/PDF deck should
work with the line-up the way a video or a verse does"): a `pdf` item may carry a RANGE of its deck,
`from` and `to` (integers, 1 <= from <= to <= `CAST_SLIDE_MAX` 9999; either absent = the deck's start or
end; shared `sanitizeItem` keeps them only when valid, `slideRange`/`slideBounds`), carried by the entry
and the stage. The pages split an entry in two (`to` = n, then `from` = n + 1 with a new entry id) as an
ordinary whole-list edit. An `item` press of ranged slides opens at `from`; an `item` press may name
`page` (slides only, held to the range), and `show {id, page}` passes it on (the line-up's strip of an
entry's slides). The `page` press holds a ranged deck to [`from` || 1, min(`to` || pages, pages)]. The
classroom room never sends a range or a `page`, so its slides open at 1 as before. Tests
`worker/test/cast.test.js` ("Cast: the line-up"), `shared/classroomRemote.test.js`,
`site/test/cast.test.mjs`.

The plan (KVBC Awana 12, owner 2026-11-29: the line-up becomes the evening's plan, "a plan with
sections", every slide its own item; docs/CAST-SLIDES-FORMAT.md section 5). It REPLACES the line-up's
storage: `cast:plan {rev, savedAt, on, button, parts}` + `cast:planpart:<n>` (the sections' JSON in
pieces of `PLAN_PART_CHARS` 32 Ki characters, all written in ONE put with the head; stale parts deleted
after; `worker/src/castplan.js PlanStore`, in memory like `doc.js`, so the rev check and the change are
one synchronous step). The plan as read: `{rev, savedAt, sections: [{id, title (<= 60, "Section" when
empty), folded?, entries: [{id, item}]}], on, button}`, always at least one section (shared
`sanitizePlan`; an edit through `cleanPlanSections`, all or nothing; entries through
`sanitizeLineupEntry`, so an entry's item is what an `item` press takes, a `slide` item included:
`{id, kind: 'slide', deck, slide, title}`, Cast only). Limits: `CAST_PLAN_SECTIONS_MAX` 30 sections,
`CAST_PLAN_ENTRIES_MAX` 300 entries in all, `CAST_PLAN_CHARS_MAX` 768 KiB of items, ESV verses as the
line-up's. An id is used once in the whole plan. An edit is the WHOLE plan with its rev (add, move within
or across sections, fold, rename, add or delete a section are the page's new plan); a 409 hands it back
and the page makes its change again once. `on` follows its entry across sections; removing it hands `on`
to the nearest entry before it in the old order. `show {next: true}` walks EVERY section in order,
folded ones too (folding is only how a section is drawn); `show {prev: true}` walks back; `show {id,
page?}` as before. It OUTLIVES the room (the evening is prepared ahead, and Cast turns itself off after an hour unused): open, close and reset take only its entries that name a room file (`pdf`, `image`, `clip`: the room's files are cleared), keep every other entry and every section, and keep `on` (with `button`) only when its entry stays (`cast.js planWithoutRoomFiles`; no change = no save). `POST /v1/cast/screen/next {button}` (the TV) is a slide video's `onEnd: 'next'`. MIGRATION: a room
whose storage still has `cast:lineup` reads it, on the plan's first load, as ONE section `bplansection1`
titled "Plan" (shared `planFromLineup`: entries, `on`, `button` and rev kept); the old key is deleted on
the plan's first save. OLDER PAGES (one release): every state answer still carries `lineup` = the plan
as one flat list (shared `lineupFromPlan`, through `sanitizeLineup`, so an old page shows the first 12);
`lineup/show` (+ desk twin) runs the plan's own show and answers `lineup`, so Show now and Next work;
`PUT /v1/cast/lineup` (+ desk twin) is taken only while the plan is one section of at most 12 entries
(the old list replaces its entries: exactly the migrated case), else 409 `plan` "The line-up is now the
plan, with sections. Reload this page to change it." with NO list (an old page retries only on a 409
that carries one). Remove the line-up routes and `lineup` in the release after. Tests
`worker/test/cast.test.js` ("Cast: the plan"), `test/edge.test.js`, `shared/classroomRemote.test.js`,
`site/test/cast.test.mjs`.

Builds (KVBC Awana 12.1; docs/CAST-SLIDES-FORMAT.md section 1 "Motion and sound"): a `slide` item
going up gets `stage.show.builds` (its build step count, read from the deck by `engine.slideBuilds`;
absent = 0) and `stage.show.build` (steps showing; absent = 0; `builtAll: true` on the item press =
all of them). Press `build {step: 1|-1} | {to: n}` (Cast only, 409 `no-slide` without a slide up)
moves it inside 0..builds, Black untouched; the answer carries `build` and `builds`. `plan/show
{next: true}` steps the slide's builds first (the answer is the build press's plus `plan`, the plan
unchanged), `{prev: true}` steps back first, and Back INTO a slide entry puts it up whole. Every
plan press names the entry's section, `stage.show.section` (the TV keeps background music playing
inside a section).

A countdown and the clock (owner 2026-11-11: "All of those sound fantastic. Let's build them"):
two more item kinds, Cast only (`CAST_ONLY_KINDS`; the classroom room answers 400 `not-here` and its
button list drops them). `timer {seconds, title?}`: `seconds` a whole number from `CAST_TIMER_MIN_S`
15 to `CAST_TIMER_MAX_S` 3600 in steps of `CAST_TIMER_STEP_S` 15, `title` one optional line of 60
(`''` = none); when the press is taken the WORKER sets `endsAt = now + seconds * 1000` on the stage's
copy (anything the press said is replaced), so every screen counts down to one moment. The TV and the
control pages correct their own clocks with `serverNow` (on `GET /v1/cast/screen`, `/v1/cast/state`
and `/v1/cast/desk/state` already; the offset from the tightest round trip of the last few reads,
`site/cast/logic.js createSkew`) and draw the time left themselves: no new request, no new timer that
calls the Worker. At 0:00 it holds (the item stays up, silent) until `back` or the next thing; a new
countdown replaces it. No pause or add-a-minute. `clock {}` carries nothing: the TV draws its own
local time, 12-hour with am/pm, no seconds, and the date. The `video` and `page` presses answer 409
on both. The TV reports the views `timer` and `clock`. Tests `worker/test/cast.test.js` ("Cast: a
countdown and the clock"), `shared/classroomRemote.test.js`.

Black (owner 2026-11-11: "All of those sound fantastic. Let's build them"): the press `black {on}`
(presenter or desk; Cast only, the classroom room answers 400) sets `stage.black`, present on the
stage only while true, so every reader of the stage (`GET /v1/cast/screen`, `/v1/cast/state`,
`/v1/cast/desk/state`) sees it and the doorbell rings as for any press. The TV covers whatever is up
with pure black (no words) and pauses a playing video; `black {on: false}` shows exactly the same
thing again (`show` and its page are untouched; a screen share stays connected; the video stays
paused until a `video` press). It works with nothing up too. Cleared by `back`, by `show`, `item`
or `screen` (a new thing going up), by `leave {takeDown}`, `reset`, `open` and `close`; a
`desk/reveal` clears it only when nothing is up (the code would be hidden). Kept in storage with the
stage (`cast:stage`). Tests `worker/test/cast.test.js` ("Cast: Black").

PowerPoint (owner 2026-11-08, "Support pptx upload and show a preview on the phone screen", the
exact copy): the presenter's browser scrambles the file, the job (`scripts/cast/convert.mjs`) reads
it with the machine token, LibreOffice makes the PDF, the PDF comes back as a file of the room; the
ciphertext is deleted once the job answers, records after `CONVERT_TTL_MS` (1 h) or with the room
(storage `castconv:<id>`, `castconvpart:<id>:<n>`). The key is a dispatch input, so it shows in the
job's public log (the print tool's accepted trade, 10.16): the ciphertext also needs the machine
token and is gone once the job ran. `page {to}` (a press) jumps straight to a page (the phone's
slide strip; `page {step}` still steps); for slides that are a range of their deck (the line-up, above)
both stay inside the range.

PowerPoint on the lobby computer (owner 2026-11-29: "PowerPoint is installed locally"; "yes build
it like that"; KVBC Awana 11.10.0): the TV page opens the room with `{localSlides: true}` when the
app says it can make slides (Microsoft PowerPoint installed). A PRESENTER's `start` (never the
desk's: the desk tries its own computer first, and its cloud start always dispatches) in such a
room, with the TV online (the engine's `screenOnline`, a read within 45 s), goes LOCAL: the record
becomes `{status: 'converting', startedAt, local: true}`, the key is kept IN MEMORY ONLY
(`convertKeys`, never storage), it counts as a conversion, the TV is rung
`changed {what: 'cast', convert: <id>}`, and the answer is the usual `{ok, status: 'converting'}`;
no GitHub job. The app reads `GET /v1/cast/screen/convert/:id/job` (the key in `X-Convert-Key`),
makes the PDF with PowerPoint, and sends the sealed notes, then the PDF, through the screen twins
of the job's routes. FALLBACK TO THE CLOUD (`fallbackToCloud`): marked `{local: false, fallback:
true, startedAt: now}` BEFORE `cast-convert.yml` is dispatched with `<id>.<key>` as `start` does,
and the key leaves memory; started by the app's `POST .../failed`, or by the phone's own status
poll (no alarm, no new timer) when nobody claimed it within `LOCAL_CLAIM_MS` 15 s or it is not done
`LOCAL_DEADLINE_MS` 150 s after its start. No key (the Durable Object restarted), the dispatch not
set up, or refused: status `failed`, error `convert`. After a fallback the app's job read is 404;
the app's notes and PDF are still taken, and whichever PDF arrives first wins (`result` needs
`converting`). The phone's page is unchanged. Tests `worker/test/cast.test.js` ("Cast: PowerPoint
on the lobby computer").

Speaker notes (owner 2026-11-15: "The converter would pull the notes out alongside the slides, and
they'd show only on the presenter's phone"): for a .pptx (never a .ppt or .odp: the phone says no
notes were found), the job reads the notes from the file itself (`presentation.xml`'s slide order,
each slide's rels to its notes slide, the notes placeholder's text; a hidden slide left out, as the
PDF leaves it out; plain JS, no package), seals them with the SAME per-job key and sends them BEFORE
the PDF (`PUT .../notes`); a deck with no notes sends none. The Worker only stores ciphertext: as
`castconvnotes:<id>` while converting, then beside the slides as `castnotes:<fileId>`, deleted with
that file (the room cleared, an eviction: the engine's `onFileDeleted`), and with a conversion that
fails or runs out. Only a presenter's token reads them (`GET /v1/cast/files/:id/notes`), and only
the page that scrambled the PowerPoint holds the key (memory only), so the TV, the desk and the
Worker never see them in plain text. Tests `worker/test/cast.test.js` ("speaker notes"),
`scripts/cast/test/notes.test.mjs`, `site/test/cast.test.mjs`.

Videos (owner 2026-11-08, both rooms): an uploaded video is a `clip` item (MP4, MOV or WebM, at most
`CLASSROOM_CLIP_MAX_BYTES` 200 MB), uploaded through the same file routes in requests of
`CLASSROOM_CLIP_PART_BYTES` (ten 96 KiB parts each; the start answers `partBytes`), stored as 96 KiB
parts like any file; any video type matches any video box when finished (an iPhone .mov). A public
Facebook video is a `facebook` item `{href}` (Cast only; `facebookVideoFrom` takes Facebook's
"Copy link" forms). `video` presses work on `video`, `clip` and `facebook` (`CLASSROOM_PLAYABLE_KINDS`).
The Sparks list holds at most `CLASSROOM_CLIPS_MAX` 3 clips and no Facebook.

The relay (owner 2026-11-08, after a laptop on the church network got a black screen: "Any way to
make this work over the Web?"): both ends of a share ask `.../ice` before the offer/answer and pass
the servers to WebRTC, so the picture goes direct when it can and through Cloudflare Realtime TURN
when it cannot. Free: Cloudflare's 1,000 GB a month; shares are capped at 6 Mbps and the Worker books
each share's TTL for both ends against `TURN_HOURS_PER_MONTH` 120 (storage `turn:month`), STUN only
past it. **The Worker cannot cap bandwidth**: the 6 Mbps cap is set by the presenter's own
browser, and a TURN credential's holder could push more through Cloudflare until it is revoked or
expires; the Worker only limits who gets credentials, how many, and how long they live (above).
The TTL stays 2 h because Cloudflare's TTL must outlast the use and the pages never refresh
credentials mid-share. The TV keeps "Connecting…" up until real picture arrives and goes back to its code when none
does (never black). `GET /v1/cast/screen` also answers `revealAt`: the last "Show Cast code" (reset)
or "Display code" (leave `takeDown`), which shows the TV's code (hidden until asked for).

Screen shares in the classroom too (signed in): `POST /v1/classroom/remote {action: 'screen'}`,
`POST /v1/classroom/signal {signal}` (the remote's offer, the TV's answer), `GET
/v1/classroom/signal?type=offer|answer&id=`, and `GET /v1/classroom/ice?id=` (the relay, as above). Signals live in memory only (`SIGNAL_TTL_MS` 2 min for
reading), the picture itself goes laptop to TV over the church network (WebRTC, no TURN server);
a press of another button, Back, or a new code ends the share.

**Invite a presenter** (owner 2026-12-02, for the one-time visitor; `src/castinvite.js`). The
helper makes an invite at the desk; the visitor sends their things ahead from
`https://cast.kvbchurch.org/#invite=<token>` and rehearses; on the night the things are in the
plan as a section named after them. Storage OUTLIVES the room (open, close, reset never clear it):
`castinv:<id>` `{id, hash, name, date, createdAt, expiresAt, section, items: [{id, item, bytes}],
bytes, sent: {day, bytes}}` (a revoked one: a tombstone `{id, hash, revokedAt, expiresAt}`), its
files `castinvmeta:<fileId>` / `castinvpart:<fileId>:<n>` (the engine's file store under its own
keys; an upload's meta names its `invite`), a converted PowerPoint's notes `castnotes:<fileId>`.
The token is `i` + 32 base36 characters (about 165 bits), answered ONCE to the desk, stored only
as SHA-256 (`invite:` + token), never logged. It ends at the end of its date in America/New_York
plus `INVITE_GRACE_DAYS` 1; past that the cron (`SyncCore.cron` -> `invites.sweep`) and any read
delete the invite, its files and its plan entries. Caps (free plan: with the slides' 1 GiB and the
room's 240 MB, under 2 GB of the account's 5 GB): `INVITES_LIVE_MAX` 5 open, each
`INVITE_FILES_MAX` 6 files / `INVITE_ITEMS_MAX` 10 things / `INVITE_BYTES_MAX` 250 MB, all
together `INVITES_BYTES_MAX` 500 MB (uploads started and not yet finished count too, until
a quiet one, no part within the hour, is deleted: `pendingBytes`); an invite sends at most `INVITE_SENT_PER_DAY` 600 MB a day
(about 6,400 stored parts) and starts `INVITE_UPLOADS_PER_HOUR` 20 uploads an hour; the desk makes
`INVITES_PER_DAY` 20; a date from today to `INVITE_AHEAD_DAYS` 60 ahead; a name of 60.

Desk (session): `GET /v1/cast/desk/invites` -> `{invites: [{id, name, date, expiresAt, items,
files, bytes, titles}], bytes, max, liveMax, limits, today}`; `POST /v1/cast/desk/invites {name,
date}` -> `{ok, token, invite}` (400 `name`/`date`, 409 `full`, 429 `too-many`); `DELETE
/v1/cast/desk/invites/:id` (revoke: its things and plan section go; its link then answers 401
`revoked`). `GET /v1/cast/desk/state` adds `ready: [{name, items, section}]` for invites dated
today with something in them ("Ready: Mark Jones").

Holder (public, header `X-Cast-Invite`; 401 `revoked` "This invite was cancelled by the church..."
or `invite` "This invite link has ended or is not complete..."; a presenter token is never an
invite): `GET /v1/cast/invite` -> `{invite: {name, date, expiresAt, today, section, items: [{id,
kind, title, file?, type?, youtube?, bytes}], bytes}, limits}`; `POST /v1/cast/invite/files {type,
bytes, name}`, `PUT .../files/:id/:n` (the clip's 960 KiB edge cap), `POST .../files/:id/done`
(the file becomes a thing AND an entry of its plan section, created at the plan's end when
missing); `POST /v1/cast/invite/items {item}` (a YouTube or Facebook video only); `DELETE
/v1/cast/invite/items/:id`; `GET /v1/cast/invite/files/:id` and `.../notes` (their OWN files only,
for the rehearsal); a PowerPoint: `POST /v1/cast/invite/convert {bytes, name}` (in the invite's turn like
every change of it, the invite read again there; 20 MB reserved
against the caps), `PUT .../convert/:id/:n`, `POST .../convert/:id/start {key}`, `GET
.../convert/:id`: the room's conversion (cast.js) with `invite` on its record, so its PDF and
notes become the invite's (`convertResult` -> `inviteResult`), it is never dropped with the room,
and the room's hourly bytes are not counted; the lobby computer makes it when its rules say so.
On the night: `POST /v1/cast/invite/start` with BOTH `X-Cast-Invite` and `X-Cast-Token`: the
invite's entries put back in its section if someone took them out, then the first one up as
`plan/show {id}` does. An invite's file counts as the room's for `item` presses
(`engine.fileFound`), `PUT /v1/cast/plan`, the TV's, presenter's and desk's file reads
(`cast.readFile`), and stays in the plan when the room's files are cleared.

### 10.19 Club email (BUILT, owner 2026-11-13)

awana.kvbchurch.org/tools/email/: each director writes to the parents of their own club,
from the Awana mailbox (owner: "a page that lets directors send emails from the awana@
outlook account that goes to all parents who have a kid in that club"). Code
`src/clubmail.js`; tests `test/clubmail.test.js`, `site/test/email.test.mjs`.

**Who.** A director signs in with their own code (`XXXX-XXXX-XXXX`, stored as a SHA-256
hash) for a token (`X-Mail-Token`, 180 days from its last use (`MAIL_TOKEN_MS`), stored as a hash) tied to their clubs and
their reply address. ONLY THE OWNER adds, changes or removes a director (owner
2026-11-13: "Lock adding directors to me only"): the church session AND the header
`X-Mail-Owner` equal to the Worker secret `MAIL_OWNER_CODE` (12+ characters; unset = 503
`owner-not-set`). The church passphrase alone opens nothing here. A new code is MAILED
to the director (not kept in Sent Items) and never answered to a page; the mailbox gets a
notice with no code. The owner's pair may also send, to any club, replies to the mailbox.
Wrong codes (a director's or the owner's): 8 per network and 60 in all per 10 minutes,
then 429 `locked`.

**To whom.** The addresses are read from TwoTimTwo's roster export (`/clubber/csv`, the
one read clock) when a count or a send asks: active children of the club, Email and Alt
Email, each address once (a list over 450 goes out as several messages, below). They stay in memory at most 5 minutes and are
NEVER stored, logged or answered: a page gets counts. Parents are BCC; To and Reply-To
are the director. The Awana mailbox (`MAIL_FROM`) is BCC'd on every real send as well
(owner 2026-11-14), unless it is already the To; never on a test, never in the count.
Club `all` (a sender with more than one club; `GET /v1/mail/me` then answers `all {id, name,
label, from}`) is every one of the sender's clubs, each address once, from `MAIL_FROM`.
A list over 450 addresses goes out as several messages, one after the other (`/step`
walks them; the log keeps one line).

**How.** Microsoft Graph, client credentials: secrets `MS_TENANT_ID`, `MS_CLIENT_ID`,
`MS_CLIENT_SECRET` (application permissions `Mail.Send` and `Mail.ReadWrite`, limited to
the one mailbox; setup in `worker/README.md`), mailbox `MAIL_FROM` (default
awana@kvbchurch.org); a club listed in `MAIL_FROM_CLUBS` ("club=address, ...") is drafted
in and sent from its own mailbox instead, and `GET /v1/mail/me` names each club's `from`.
Without them the sending routes answer 503 `not-configured`. The
Worker builds the HTML from the page's blocks (`p`, `h`, `ul`, `img`); a page never sends
HTML. Files: at most 10 and 18 MB together (pictures, PDF, Office, text, calendar); a file
under about 3 MB is uploaded as base64 text and attached in one request, a bigger one as
raw bytes through an upload session, about 2.9 MB a step; pieces are 96 KiB
(`mail:part:<id>:<file>:<n>`), deleted once sent or after 3 hours. One draft per sender.

**Sending** is driven by the page, one small piece of work per `POST .../step`:
`draft` (the message is made in the mailbox, with the recipients), `files`, `send`,
`sent`. The send step is marked `unknown` BEFORE Microsoft is asked: a definite refusal
puts it back to `send` (it may be tried again), no answer leaves it `unknown` and it is
never sent again. A test (`{test: true}`) goes to the sender alone, subject `[Test] ...`,
reads no roster, and leaves the draft ready. At most 6 real sends a director a day.
`mail:log` keeps the last 50 sends: when, who, club, subject, how many; no address.
**The looks** (owner 2026-11-14). A draft carries `look`: `club` (the default: the club's
colour, mark and wave from the catalog kit), `awana` (the church's Awana Clubs look; always
used for club `all`) or `plain` (no design: the words alone, as every email was before).
The HTML is built by ONE file, `site/tools/email/mailhtml.js`, which the Worker imports
and the page's preview uses, so the preview is the email. A design's header is one
picture, `https://awana.kvbchurch.org/tools/email/art/<name>.png` (committed; drawn from
the kit by `scripts/email-art/make.mjs`); with pictures off a mail app shows its alt words
in white on the club's colour. `GET /v1/mail/me` answers `looks`, each club's `style` and
`awana` (the colours), so the page needs no table of its own. ci.yml deploys the Worker
when mailhtml.js changes.

**Starter emails** (owner 2026-11-14). `mail:starters {list: [{id, name, subject, blocks}]}`:
emails any sender may begin a message from (no picture; at most 12). Until the owner
changes the list it is `STARTERS_FIRST` (weekly reminder, no club, theme night). Only the
owner's pair saves or removes one; saving a name that exists replaces it.

**The secret's end.** `MS_SECRET_ENDS` (`[vars]`, "YYYY-MM-DD") is the day the app's client
secret ends. In its last 30 days the cron mails the Awana mailbox once a week
(`ClubMail.secretCheck`, storage `mail:secret:told`), and `GET /v1/mail/me` answers the
owner `secretDaysLeft` (null for a director, and while it is more than 30 days off).

**Send later** (owner 2026-11-14). `POST .../later {at}` takes a finished draft out of the
sender's one draft slot (`mail:later:<id>`, its line in `mail:later`; its files' pieces stay
until it goes). The Durable Object's alarm walks the SAME steps, one per alarm
(`ClubMail.tick`, 1.5 s apart; `ClubMail.arm` only ever pulls the watcher's alarm earlier,
and the cron arms it again), so the parents are read at that moment and the Awana copy,
the long-list messages and the log are as for a send by hand. Its line is marked
`sending` BEFORE each step and saved, so Cancel is refused (409 `running`) while a step
runs; after the step the list is read again and only that line changes (a message
scheduled meanwhile is kept), and the waiting copy is never written back once deleted. A
first step that fails goes back to `waiting` (it can still be cancelled). A step that
fails, or throws, waits (2 min x tries, at most 15) and is tried again; after 8 failures,
or when it never can work (no parent address, the sender removed or no longer on that
club, Microsoft refusing the app), the wait ends: its line reads `failed` with the reason
and the sender is MAILED "Not sent: <subject>". A long list stopped after some of its
messages went is mailed "Partly sent: <subject>" instead (how many went, and not to send
it again), and what went is written to `mail:log`. A send Microsoft never answered is not
sent again: `failed`, and the sender is mailed "Check: <subject>" (look in Sent Items).
The daily limit (6 real sends in 24 hours) is checked when the time is set (the sends in
the day before it plus the sender's messages already waiting within a day of it: 429
`daily-limit`) and again before its first step (over it: not sent, "Not sent").

A sent message's words (`mail:body:<id>`: its blocks, no picture, no address) stay while
its line is in the log, so the page's "Use again" can start a new message from it
(owner 2026-11-14). For a week after a send the page asks how many came back: the Worker
counts the "Undeliverable: <subject>" notices in the sending mailbox's inbox since the
send (one Graph read, kept 10 minutes in memory) and answers a number, never an address.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/mail/directors` | session + owner | | `{ready, from, clubs, directors: [{id, name, replyTo, clubs, at, lastLogin, lastSent}]}` (when each last signed in and last sent, null = never); 403 `not-owner`, 503 `owner-not-set` |
| `POST /v1/mail/directors` | session + owner | `{name, replyTo, clubs}` | `{director}` (the code is mailed); 400 `bad-director`, 409 `exists`/`full`, 502 `graph`/`graph-auth` |
| `PUT /v1/mail/directors/:id` | session + owner | `{name?, replyTo?, clubs?}` | `{director}`; a new address keeps the code and sign-ins; 400 `bad-director`, 409 `exists` |
| `POST /v1/mail/directors/:id/code` | session + owner | `{}` | `{ok}`: a new code is mailed, the old code and every sign-in stop |
| `DELETE /v1/mail/directors/:id` | session + owner | | `{ok}` |
| `POST /v1/mail/login` | public | `{code}` | `{token, name}`; 401 `bad-code`, 429 `locked`: a network (IPv4 address, IPv6 /64) after `CODE_FAILS_IP` 8 wrong codes in 10 min; everyone only after `CODE_FAILS_ALL` 60 that came from `CODE_FAILS_MIN_NETS` 10 networks or more (security audit 2026-11-29: junk codes from one place lock only that place). The owner's code (`X-Mail-Owner`) has its own count, reached only with a church session, so the public login can never lock the owner out. The token lasts 180 days from its LAST use |
| `POST /v1/mail/owner/keep` | session + owner's code | `{}` | `{token}`: this device stays signed in as the owner (a token like a director's; the code is never stored; it stops when the owner signs out or `MAIL_OWNER_CODE` changes) |
| `POST /v1/mail/logout` | public | | `{ok}` |
| `GET /v1/mail/me` | sender | | `{ready, name, replyTo, office, from, clubs: [{id, name, from}], all, limits}`; 401 `signed-out` |
| `GET /v1/mail/recipients?club=` | sender | | `{club, name, addresses, kids, kidsWithoutEmail}` (counts only); 403 `not-your-club`, 502 `roster`, 503 `read-busy` |
| `GET /v1/mail/log` | sender | | `{sends: [{id, at, name, club, clubName, subject, recipients, files}]}` (the owner: all; a director: their own) |
| `GET /v1/mail/log/:id` | sender | | `{club, subject, blocks}` of one of those sends; 404 `no-send` |
| `GET /v1/mail/log/:id/bounces` | sender | | `{bounced, mailbox}`; `bounced: null` = not known (over a week old, or Microsoft did not answer) |
| `POST /v1/mail/drafts` | sender | `{club, look?, subject, blocks, files: [{name, type, size, inline}]}` | `{id, part, files: [{enc: b64|raw, parts}]}`; 400 `subject`/`empty`/`files`/`file-type`/`file-size`/`too-big`/`picture-missing` (a `[picture: name]` line left as words) |
| `PUT /v1/mail/drafts/:id/files/:f/:n` | sender | one piece (text or bytes) | `{next}`; 409 `order`, 400 `size` |
| `POST /v1/mail/drafts/:id/send` | sender | `{test?}` | the progress; 409 `sent`/`running`, 400 `parts`, 429 `daily-limit` |
| `POST /v1/mail/drafts/:id/later` | sender | `{at}` (ISO time) | `{id, at}`: the draft waits and is sent then; 400 `too-soon` (under 5 min)/`too-far` (over 4 weeks)/`parts`, 409 `later-full` (3 a sender, 12 in all)/`sent`/`running` |
| `GET /v1/mail/starters` | sender | | `{canChange, starters: [{id, name, subject, blocks}]}` |
| `POST /v1/mail/starters` | owner (sender routes, 403 `not-owner` for a director) | `{name, subject, blocks}` | `{id}`; 400 `bad-starter`, 409 `full` |
| `DELETE /v1/mail/starters/:id` | owner | | `{ok}` |
| `GET /v1/mail/later` | sender | | `{later: [{id, at, name, club, clubName, subject, files, state: waiting\|sending\|failed, problem}]}` (the owner: all) |
| `DELETE /v1/mail/later/:id` | sender | | `{ok}`: cancelled (or a failed line cleared); 409 `running` once it is going out |
| `POST /v1/mail/drafts/:id/step` | sender | `{}` | `{stage, test, done, percent, recipients}`; 409 `no-recipients`, 502 `graph`/`graph-auth`/`roster`, 503 `read-busy` |

"sender" = a director's `X-Mail-Token`, the owner's kept token, or the owner's session + `X-Mail-Owner`.
"session + owner" = the owner's kept token, or the church session + `X-Mail-Owner`.

### 10.20 Share balances: the store-night tag and the lobby's "+N SHARES!" (BUILT, owner 2026-11-18, rebuilt 2026-11-22)

Owner 2026-11-18: "it should come on automatically like the calendar before and also have a switch in
settings". 2026-11-21, after store night went badly: a clear "SHARES: N" box with no streak flame beside
it, at least 10 shares on every store-night tag, and "+N Shares!" on the lobby every club night.
`worker/src/shares.js`:

- WHERE THE NUMBERS COME FROM: TwoTimTwo's roster export (`/clubber/csv`, read for the stations by
  stationfeeds.js) has "Clubber ID" and "Share Balance" side by side. The FIRST read of a club night inside
  the watch window (about 4:30 pm, before anyone checks in; `rosterDue` asks for it while `wantsRoster()`)
  is that night's before balance per clubber id. By id, never by name (the 11-18 version matched
  `/report/shekelBalance`'s names and missed children). Later reads that night are ignored.
- KEPT: the newest `NIGHTS_KEPT` 4 club nights' before balances, sealed under the state key
  (`shares:nights`, sealState: ids and numbers only, never a name), so a restarted Worker still has them
  (the 11-18 version held them in memory and a redeploy that evening lost them).
- `GET /v1/store-night` (session) -> `{mode, calendarSaysStore, twotimtwoSaysStore, active, balances,
  readAt, lastNight, minimum, error, changedAt, changedBy}`: counts only, never a name or a balance.
- `PUT /v1/store-night {mode}` (session), `mode` = `auto` (today's church calendar has an uncancelled
  event with "store" in its title, OR TwoTimTwo's own check-in page does: `parseCheckinPage storeNight`,
  `storeTitleOnPage`, headings and the meeting's title/event elements and the selected meeting date, never
  the page's menu) | `on` | `off`; 400 `bad-mode` otherwise. Storage `store:mode`. `on` and `off` last for the Eastern day they were set (`date`
  kept with it); on a later day, or an `on`/`off` with no date, the mode reads as `auto` (owner 2026-11-26,
  IP-20261125-05; `off` too since owner 2026-11-29: an Off with no end silently printed no SHARES box on
  every later store night).
  /settings → Tonight → "Awana store night".
- THE TAG (store night only): `max(10, balance + 1)` (tonight's attendance share counts toward the 10; a
  child the export does not list: 10). `GET /v1/desk/roster` adds `shares` per child; /checkin puts it on
  the sealed `/print` body as `awanaShares`; a TwoTimTwo-page job (adopt.js) gets it too.
- "+N" (every club night): tonight's number (the tag's on a store night, balance + 1 otherwise) minus the
  last kept club night's before balance; only when 1..500, else nothing (spent, the same, or no last
  week). `GET /v1/desk/roster` adds `gained`; the sealed `/print` body carries `sharesGained`; the station
  puts it on the sealed `checkin` event (contract `sharesGained`, printer 11.3.0); the lobby draws it.
- The TwoTimTwo top-up (BUILT, owner 2026-11-23: "build it that way"; `worker/src/topup.js`): on a store
  night, each child the applied check-in report lists whose before balance + 1 is under 10 (or who has no
  balance) is topped up to 10 IN TWOTIMTWO through its one-child Special Share Awards form
  (`/clubber/special_shekel/<clubber id>`: `ClubberSpecialShekel[clubber_id|calendar_id|profile_id|shekels|why]`
  + `YII_CSRF_TOKEN`; the Share Usage page only takes shares away, Color Groups gives a whole group). One
  child per free read slot (the watcher's chain, after the rush's report and the youth check-out): read
  the page (the LIVE balance, tonight's meeting by date, the token and profile), at 10 or more nothing
  (`full`), else post `10 - balance` with Why "Store night top-up to 10" (`TwoTimTwoClient.giveSpecialShares`,
  behind the club-day write guard). Marked `posting` (sealed `topup:night`, written through) BEFORE the
  post; `given` only when the answer's page shows the expected balance, `refused` only on a 4xx, a
  sign-in page or the form's own error with the old balance; anything else `unknown`, looked at ONCE by a
  later read (10 by then = `given`) and NEVER posted again; a restart turns `posting` into `unknown`. A
  401/403 on the page = the service's TwoTimTwo user lacks the permission: stopped for the night,
  `no-permission`. `GET /v1/store-night` carries `topup {given, shares, full, waiting, unknown, refused,
  error}`, counts only; /settings shows them under the store-night card. Dry run: the peek
  (10.21) with `path=/clubber/special_shekel&sample=1` answers `topup {formFound, balanceFound, meetings,
  tonightListed}` only (that page may name the child, so never its shape). Tests `worker/test/topup.test.js`.

### 10.21 A look-only peek at a TwoTimTwo page (BUILT, owner 2026-11-23)

Owner 2026-11-23: "Yes, please figure out how to top up shares". Before the Worker writes shares, the
form it would post must be KNOWN. `GET /v1/twotimtwo/shape?path=<p>[&club_id|calendar_id|cal_id|date|tab]`
(machine token `HANDBOOK_TOKEN` as `Authorization: Bearer`, or a session; `worker/src/peek.js`) reads ONE
page of `PEEK_PATHS` (`/meeting/shekels`, `/meeting/record`, `/meeting/colorGroup`, `/meeting/index`,
`/calendar/index`) on the one read clock and answers `{ok, path, landedOn, shape}`: title, headings, table
headers and row counts, each form's action (a path, no query), method, fields (name with every number
masked `#`, type, how many) and buttons, option words only of selects named for a club/date/kind (never
one listing children), and the paths the page's own script posts to. NEVER a cell, value, name, balance or
id; nothing stored or logged; it posts nothing. Run by hand from `.github/workflows/twotimtwo-peek.yml`
(the log is public, which is why the answer holds structure only). Tests `worker/test/peek.test.js`.

### 10.22 Backwards Night (BUILT, owner 2026-11-23)

`worker/src/theme.js`, rules `shared/backwards.js`. Mode `auto` (the church calendar has an uncancelled
event titled "backwards" today) / `on` / `off`, storage `theme:backwards`. `on` and `off` last for the Eastern day they were set; later they read as `auto` (`off` too since owner 2026-11-29).

- `GET /v1/theme` (session) -> `{backwards, mode, calendarSaysBackwards, changedAt, changedBy}`. Every
  screen reads it at load, on the doorbell and as a slow safety net.
- `PUT /v1/theme {mode}` (session; `X-Device-Name` recorded) -> the same view, 400 `bad-mode` otherwise;
  rings `changed {what: 'theme', backwards}`.
- The desk roster answers `backwards: true` on such a night; /checkin then puts `awanaBackwards: true` on
  each `/print` body, and adopt.js does the same for a TwoTimTwo-page job: the station prints the name
  and the handbook group spelled backwards (KVBC Awana's `label-render.js`), and since KVBC Awana 12.5.0
  Backwards Night's ink doodles (a rewind sign, arrows turning back) in the tag's empty corners.
- Christmas tags (owner 2026-12-05): the name tags follow the church events' Christmas look (10.26,
  `look`, shared `christmasLookOn`: Automatic = every day of December, `christmas` = on, `plain` = off),
  so ONE switch dresses the screens and the tags. `Theme.christmasTags()` (after `prepare()`, which reads
  the look; a failed read = none). The desk roster answers `season: 'christmas'`; /checkin then puts
  `awanaSeason: 'christmas'` on each `/print`, `/print-oneoff` and `/print-leader` body, and adopt.js on a
  TwoTimTwo-page job. Backwards Night wins (only `backwards`/`awanaBackwards` that night). The station
  (12.5.0) draws Krita's Christmas ink doodles in the tag's EMPTY corners only (`drawDoodles`); an older
  station ignores the field. Tests `worker/test/theme.test.js`, `checkin.test.js`, `adopt.test.js`,
  `site/test/desk-transport.test.mjs`.

### 10.23 Hand out shares (BUILT, owner 2026-11-23)

`worker/src/givershares.js`; the page awana.kvbchurch.org/tools/shares/ (`site/tools/shares/`,
unlisted, noindex). Owner only: the church session AND `X-Mail-Owner` (the club email page's
`MAIL_OWNER_CODE`), or the owner's kept email sign-in (`X-Mail-Token` of the office); anything else 403
`owner-only`.

- `GET /v1/shares/tonight` -> `{ok, backwards, kids: [{id, first, last, club, given?}], stale?}`: the desk
  roster's checked-in, not checked-out children (no extra TwoTimTwo read beyond the roster's own);
  `given` = shares this page gave the child tonight. A day with no club: `{noClub: true, kids: []}`.
  In batch mode (10.36) also `giving: false`: nothing can be given, the page says so and shows no Give.
- `POST /v1/shares/give {id, shares 1..20, why <= 75, key}`: ONE child through TwoTimTwo's Special Share
  Awards form (the store top-up's, 10.20): reads the child's page, finds tonight's meeting by date, marks
  `key:id` `posting` (sealed `give:night`, written through) BEFORE the post, then `given` (the answer's
  page shows the new balance) / `refused` / `unknown`. The same `key:id` again answers `repeat: true` and
  posts nothing; `unknown` is never posted again. Before any mark: 429 `read-busy`, 502 (TwoTimTwo, a form
  it could not read, `no-permission`), 409 `no-meeting-tonight`; the page may ask again with the same key.
  In batch mode: 409 `giving-off` at once, nothing asked, never tried again.
- `POST /v1/shares/announce {key}` (owner only): once a Give has run, ONE sealed `shares` frame (CONTRACT.md:
  first names and clubs of the children that Give reached, the amount; never replayed; once per key) for
  the share banner on every screen (`shared/shareBanner.js`; lobby `ShareBanner.jsx`, projector
  `presentation/components/ShareBanner.jsx`, the classroom and Journey through the lobby's `hostShares`).

### 10.24 Scripture: the ESV (BUILT, owner 2026-11-29)

Owner 2026-11-29: "allow for the most common versions in a drop down. Default should be
kjv"; picked "Add ESV via its free API"; then "let's only use King James and ESV". The KJV
is files the pages serve themselves (site/cast/bible/); the ESV is Crossway's, so `src/scripture.js` asks
api.esv.org with the Worker secret `ESV_API_KEY` (never on a page).

| Route | Who | Body / query | Answer |
|---|---|---|---|
| `GET /v1/scripture/esv?q=` | a session (the Cast desk, the Sparks remote, a screen) OR a Cast presenter (`X-Cast-Token`) | `q` = one piece per chapter, as the page's parser makes them: `John 3:16-36; John 4:1-2` (book names, `c:v-v`, `; `; at most 10 pieces, 240 characters) | `{ok, passages: [{verses: [{n, t}]}]}` in the order asked, plain text (no headings, footnotes or passage references; the pages add "(ESV)" in the label and show `ESV_NOTICE` with a link to esv.org); 400 `bad-q`, 401 `signed-out`, 404 `none`, 429 `busy` (`ESV_PER_MINUTE` 50, `ESV_PER_HOUR` 900, under Crossway's 60 and 1,000), 400 `half-book` (more than half of one book in a single ask, refused before api.esv.org is asked: Crossway's terms), 400 `too-long` (more than `ESV_VERSES_MAX` 60 verses asked, counted from the reference, also refused before api.esv.org is asked, so a long passage never spends the hour's calls), 502 `esv` / `key` (a refused key notes `keys` id `esv`), 503 `not-configured` |

At most `ESV_VERSES_MAX` 60 verses an answer; answers kept in memory `ESV_CACHE_MS` 1 h, at
most `ESV_CACHE_VERSES` 100 verses. Crossway's terms (owner 2026-11-29: "Keep in mind that we
need to follow these guidelines", https://api.esv.org/#copyright) cap ALL ESV text kept at
500 verses, so it is split: this cache 100, saved Sparks buttons 120, the Cast plan 120
(shared `ESV_SAVED_VERSES_MAX`, `esvVerses`; a plan or line-up PUT over it is 400 `esv`), all
saved Cast slideshows together 50 (shared `ESV_SLIDES_VERSES_MAX`; each deck's count kept in
its `slides:index` line; a deck save or create over it is 400 `esv`, 10.25), what is up on
each TV (40 at most): 470 in all. Every page that shows the text carries `ESV_NOTICE` (word for word),
`ESV_NOTICE_LIMIT`, a link to www.esv.org and to the copyright page `/copyright/` (both
sites); the TVs write "esv.org" beside the page count; verses left out between shown ones get
"…". Scripture items themselves
(`scripture {ref, version, label, pages}`, shared `sanitizeItem`) are presses of either
room (10.13, 10.18) and may be saved as a Sparks button since 2026-11-29.


### 10.25 Cast slides (BUILT, owner 2026-11-29, KVBC Awana 12)

Owner 2026-11-29: "Go ahead and make that happen. I like it!" (docs/CAST-SLIDES-V12.md; the
contract is docs/CAST-SLIDES-FORMAT.md, sections 3 and 4). `worker/src/slides.js`: the decks the
lobby computer edits in the Cast control window and their pictures and video files, kept under
their own keys (NOT the Cast room's: opening, closing and resetting the room clear none of it).
Decks are cleaned by shared `castSlides.js sanitizeDeck` (bad slides and items left out; another format version refused), sized by its `deckTooBig`, and their assets found by `deckAssets`; the Worker gives each its id (`newDeckId`), `rev` and
`updatedAt`.

Storage: `slides:index {rev, decks: [{id, title, slides, updatedAt, cover?, bytes, esv, builds}], bytes}` (`esv` = the deck's ESV verses, 10.24; `builds` = `{slideId: n}` each slide's build steps, so a plan Next onto a slide reads no deck);
`slides:deck:<id>` = `{id, rev, parts: 0, deck}`, or `{id, rev, parts: n}` with the JSON in
`slides:deckpart:<id>:<n>` (pieces of `DECK_INLINE_CHARS` 60,000 characters, head and pieces in
ONE multi-key put) when it is longer; `slides:refs:<id>` = the asset ids the deck names;
`slides:asset:<id> {id, type, bytes, parts, name, at, done, next, reqs, reqBytes, lastAt?}` +
`slides:assetpart:<id>:<n>` (96 KiB parts). Ids: deck `d`, slide `s`, item `i`, asset `a` +
10-20 [a-z0-9]. Every change runs one at a time (a rev check and its write never interleave).

Limits (the free plan): `SLIDES_STORAGE_MAX` 1 GiB for decks and assets together (an upload
reserves its bytes at its start; 413 `storage-full` past it); `SLIDES_DECKS_MAX` 200 decks; a deck's
JSON `SLIDES_DECK_MAX_BYTES` 2 MiB (413 `deck-too-big`), `SLIDES_MAX` 200 slides (400
`too-many-slides`); pictures `image/jpeg|png|webp|gif` 15 MB, videos `video/mp4|webm|quicktime`
200 MB, sounds (KVBC Awana 12.1) `audio/mpeg|mp4|wav|ogg` 50 MB (checked by `sniffAudio`: ID3 or an
MPEG frame, an `ftyp` box, RIFF/WAVE, OggS). A save of a deck whose slide is on the TV updates the
stage's build count (`stage.show.builds`, routes 10.18 "The plan"; `classroom.js deckSaved`). Rates (memory only, like Cast's): `SLIDES_SAVES_PER_MIN` 120 edits (create, save, delete) a
minute (the editor saves about 2 s after typing stops), 429 `too-many`; `SLIDES_ASSETS_PER_HOUR`
400 uploads started an hour (a 200-slide PowerPoint import is 200 backgrounds); and the stored
writes themselves (puts and deletes) `SLIDES_WRITES_PER_HOUR` 6,000 and `SLIDES_WRITES_PER_DAY`
24,000 (a 200-slide import is about 2,500, a 200 MB video about 2,150, an hour of steady editing
about 3,600; 24,000 is under a quarter of the account's 100,000 a day), 429 `busy` past either, so
a runaway page cannot spend the free plan's writes. Deletes count but are never refused.

Assets: an asset no deck names is deleted when the last deck naming it is saved without it or
deleted (`slides:refs:` checked across every deck). An upload with no part for `ASSET_QUIET_MS`
1 h, or finished but named by no deck within `ASSET_ORPHAN_MS` 24 h, is swept when the next upload
starts or a deck is deleted. A deck may name only finished assets (400 `asset-missing` with
`missing: [ids]`: the editor uploads again, an undo after a save that dropped a picture included).

| Route | Auth | Request | Answer |
| --- | --- | --- | --- |
| `GET /v1/cast/desk/slides` | session (the lobby computer) | | `{ok, rev, decks: [{id, title, slides, updatedAt, cover?}], bytes, max}` (`cover` = the first slide not hidden) |
| `POST /v1/cast/desk/slides` | session | `{title, deck?}` (`deck` = an imported one, ids already given; none = shared `blankDeck`, one Title slide); its own edge cap `SLIDES_BODY_MAX` (2 MiB + 64 KiB) | `{ok, deck}` (a new id, `rev` 1); 400 `deck`, `too-many-slides`, `asset-missing`, `esv {max}` (all decks' ESV verses together past `ESV_SLIDES_VERSES_MAX` 50, 10.24; a save keeping no more than the deck already had is never refused); 413 `deck-too-big`, `storage-full`, `too-many-decks`; 429 `too-many`, `busy` |
| `GET /v1/cast/desk/slides/:id` | session | | `{ok, deck}`; 404 `no-deck` |
| `PUT /v1/cast/desk/slides/:id` | session | `{baseRev, deck}` (edge cap `SLIDES_BODY_MAX`; the route's id wins over the body's) | `{ok, deck}` (`rev` + 1, `updatedAt` now); 409 `stale` with `deck` as it is now; else as POST; rings `changed {what: 'cast', deck: <id>, rev}` (a TV with that deck's slide up redraws) |
| `DELETE /v1/cast/desk/slides/:id` | session | | `{ok}`: the deck, its pieces and refs, the assets no other deck names; its slides leave the Cast plan (a section of only them goes; `on` cleared if it was one; `Cast.planWithoutDeck`); rings `changed {what: 'cast', deck: <id>, rev: 0, deleted: true}` (a TV with its slide up shows the house slide); 404 `no-deck` |
| `POST /v1/cast/desk/slides/assets` | session | `{type, bytes, name}` | `{ok, id, parts, partBytes}` (`partBytes` = 960 KiB: ten stored parts a request, as a clip's); 400 `type`, `empty`; 413 `too-big`, `storage-full`; 429 `too-many`, `busy` |
| `PUT /v1/cast/desk/slides/assets/:id/:n` | session | the request's raw bytes, in order (a repeat of the last is taken again); edge cap 960 KiB | `{ok, next}`; 404 `no-upload`, 409 `order {next}`, 400 `size`, 429 `busy` |
| `POST /v1/cast/desk/slides/assets/:id/done` | session | `{}` | `{ok, asset: {id, type, bytes}}`; 400 `parts {next}`; 400 `type` (its first bytes are not what it said: deleted) |
| `GET /v1/cast/desk/slides/assets/:id` | session | | the file (its type, `Cache-Control: private, max-age=86400, immutable`), read part by part; 404 `no-asset` |
| `GET /v1/cast/screen/slides/:id`, `GET /v1/cast/screen/slides/assets/:id` | session (the TV) | | as the desk's (to draw a slide that is up), but the deck WITHOUT any slide's `notes` (`slides.js withoutNotes`: speaker notes are the desk's alone) |
| `GET /v1/cast/slides/:id`, `GET /v1/cast/slides/assets/:id` | public + token (a presenter, `X-Cast-Token`, cast.js `presenterGuard`) | | as the desk's, READ ONLY (the phone's preview), the deck WITHOUT any slide's `notes` (a visiting presenter never reads the church's speaker notes); a presenter has no edit route |

The stage/plan item that puts a slide up is shared `sanitizeItem` kind `slide {id, kind: 'slide',
deck, slide, title}` (Cast only, `CAST_ONLY_KINDS`; the classroom room answers 400 `not-here`).
Tests `worker/test/slides.test.js`, `test/edge.test.js`, `shared/classroomRemote.test.js`.

### 10.26 Church events (BUILT, owner 2026-12-02)

`worker/src/churchevents.js`, rules `shared/churchEvents.js`. The church's upcoming events for the lobby TV's
"Church events" screen, edited on /settings → Slides & look → Church events. Storage `church:events`
`{rev, events, at, by}`; until the first save it answers `CHURCH_EVENTS_SEED` (the December 2026 sign).
Public notices, not private: stored plain.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/church-events` | session | | `{rev, events: [{id, date, title, time?, where?, blurb?}], layout: 'spotlight' \| 'one' \| 'list', look: 'auto' \| 'plain' \| 'christmas', windowDays, changedAt, changedBy}`; `windowDays` = how many days ahead the TV shows (owner 2026-12-09: whole days 1-365, default 31: only events dated today through today + windowDays are on the TV, at most 6; later ones stay stored, queued, and come on by themselves; none inside it = no screen, shared `upcomingChurchEvents`); `layout` = how the TV shows them: `spotlight` (the default, owner 2026-12-02: one event large, every event listed beside it), `one` at a time in a slider, or the whole `list` on one screen; `look` = `auto` (the default: Christmas through December, plain otherwise), `plain` or `christmas` |
| `PUT /v1/church-events` | session | `{events?, layout?, look?, windowDays?, baseRev?}` (at least one of `events`, `layout`, `look`, `windowDays`; one left out stays as it is; a `windowDays` that is not a whole number 1-365 = 400 `bad-window`) | the same answer; the list is cleaned by `sanitizeChurchEvents` (40 events, one-line fields within their limits, real dates, sorted, events more than 14 days past dropped) and rings `changed {what: 'church-events'}`. A `baseRev` that is not the stored `rev` = 409 `{reason: 'stale', ...the stored list}`; no list = 400 `bad-events` |

### 10.27 The no-photo list (BUILT, owner 2026-12-02)

`worker/src/photos.js`, rules `shared/photoRelease.js` (the name tags' own: the print server's
`eligibility.js parseNoPhoto`/`noPhotoFor` and `clubbers.js normalizeHeader`, pinned by
`worker/test/photos.test.js`, which runs both over the same values and headers). The page
awana.kvbchurch.org/tools/photos/ (`site/tools/photos/`, on /links, noindex, `toolPagePolicy` CSP).
Owner's picks: any leader with the church passphrase; everyone enrolled by club, with an "Only here
tonight" switch.

- No TwoTimTwo read of its own: every roster read the stations get (`stationfeeds.js readRoster`) hands its
  parsed rows to `Photos.takeRoster` first, which keeps ONLY the active no-photo children's id, first and
  last name and club (an explicit "no" in either release column; `Inactive` rows left out), SEALED under the
  state key (`sealState`) in storage `photos:none` `{at, total, columns, kids}`, opened again after a
  restart. No medical note or other column ever rests here.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/photos/no-photo` | session | | `{readAt, total, columns, kids: [{id, first, last, club}]}`; `columns: false` = the roster has no release column (nothing can be said, not "nobody"); before any roster read `{readAt: null, kids: [], waiting: true}` and the feeds are asked for a read (`want('roster')`) |

"Only here tonight" is the page's: it reads `GET /v1/desk/roster` (the check-in page's roster) and keeps the
children `checkedIn` and not `checkedOut`; a `testDay` answer = no club tonight.

### 10.28 The writing helper: Cloudflare's free AI (BUILT, owner 2026-12-02/03)

`worker/src/wording.js`. Owner: "use AI to suggest alternative ways to word it to fit within the character
limit ... also suggest ways to reword it to be better", then "build all of them" (seven places). Picked
Cloudflare's free AI so everything stays free: Workers AI through the Worker's own `AI` binding
(`wrangler.toml [ai]`, no key), `WORDING_MODEL` Llama 3.3 70B for text, `VISION_MODEL` Llama 3.2 11B Vision
for a photo (its license "agree" is sent once by itself, after each restart, charged to the budget with that photo). ONE daily budget for all of it,
`HELPER_NEURONS_PER_DAY` 7,000 of the free 10,000 neurons (storage `wording:day`), each call charged its
estimate BEFORE it runs; past it, 429 `daily-limit`.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `POST /v1/church-events/suggest`, `POST /v1/helper/suggest` | session | `{kind \| field, text, max?, context?: {title?, when?}}`; kinds `event-title`/`event-blurb`/`event-where` (the card's old `field` names map to them), `notice`, `slide-eyebrow`, `slide-text`, `cast-house`, `cast-words` (its `max` from the page, 10-400), `invite` | `{suggestions: string[] (0-3), fit, max, left}`: shorter ways when the text is over its limit, better ones otherwise; one line each (`invite` keeps its line breaks, in and out; the page sends the presenter's link as the placeholder `[LINK]` and puts it back, so the invite token never reaches the AI), one over the limit DROPPED (never cut), the original never returned |
| `POST /v1/church-events/from-photo` | session | `{image: "data:image/jpeg;base64,..."}` (<= 900 KiB of image, own edge cap) | `{events: [{date (YYYY-MM-DD today or later, else ""), time, title, where, blurb}], left}`: the events on a photo of the church's sign, NOT cut to the limits (the card shows what is too long) |
| `POST /v1/helper/proofread` | session | `{text}` (<= 8,000) | `{text, changes: string[], unchanged, left}`: spelling, grammar and punctuation only, the writer's words, line breaks and the text format's markers kept; a "correction" that lost or added more than 15% is refused (the original back, no changes), and one that touched a number, time, day, date, link, address or `[picture]` line too (`facts.js sameFacts`; the original back with `turnedDown: true`); `changes` is worked out from the two texts, never the model's own list. The Print tool's |
| `POST /v1/mail/helper/subjects`, `POST /v1/mail/helper/proofread` | a club email sender (`X-Mail-Token` or the owner's pair, as 10.19) | `{text}` | subjects: `{suggestions (<= 80 each), left}`; proofread: as above |

PRIVACY: nothing from the roster is ever sent; the texts are what a leader typed. The email and newsletter
routes (subjects, both proofreads) are SCREENED first (`NameScreen`): each roster read leaves only salted
SHA-256 fingerprints of the active children's first and full names, sealed under the state key
(`wording:names`); a capitalised word (also as a possessive, "Liam's", or either part of a hyphenated "Liam-John") or a pair of words matching one is never sent: 422 `names-a-child`
("take the name out, or use initials"); before any roster read 409 `names-unknown`. Common words that are
also names ("Grace") refuse too: it fails toward the child. Other errors: 400 `bad-field` / `no-text` /
`too-long` / `bad-image`, 503 `not-configured`, 502 `ai-failed`.

### 10.29 Send to a TV (BUILT, owner 2026-12-09)

`worker/src/tv.js`, the screens `shared/sendToTv.js` (`TV_SCREENS`: `lobby`, `projector`, `classroom`,
`journey`), the design docs/SEND-TO-TV.md. Owner: "a way to cast them easily to a TV and not have to leave
the phone open". A TV that is not signed in (awana.kvbchurch.org/tv/) asks for a pairing and shows its
code; a signed-in phone (awana.kvbchurch.org/tv/send/) types the code with the screen it picked; the TV
collects a session and the display key ONCE and opens that screen. The phone can then be closed.

- Pairings live in MEMORY only (`TvPairing`): a Worker restart forgets them and the TV gets 404 and asks
  for a new code. `pairId` = 16 random bytes, url-safe base64 (22 characters), known only to the TV; `code`
  = six digits, unique among live pairings; each lives `TV_PAIR_TTL_MS` 10 min from its pair.
- Limits (per network = `netOf`, an IPv6 /64): at most `TV_PAIRS_PER_NET` 5 live pairings a network and
  `TV_PAIRS_MAX` 30 in all (429 `busy`), `TV_PAIRS_PER_HOUR` 60 new ones a network an hour (429
  `hourly`). Wrong codes count like Cast's join: `TV_WRONG_MAX` 20 within 10 min lock approving for
  `TV_LOCK_MS` 10 min (429 `locked`, `retryAfterSec`); memory only.
- The TV's session is minted exactly as a passphrase sign-in mints one (`SyncCore.mintSession` with the
  stored epoch: rolling, signed out by a passphrase change like any other) and carries the same display
  key (`SyncCore.displayKey`). The approval waits on the pairing (memory) until the TV collects it or the
  pairing runs out. A code is taken before anything is awaited: two phones with one code approve once.
  If minting the session or reading the display key fails after that, the code is given back (`taken`
  false; IP-20261216-13): it works again and that try is not counted wrong.
- A TV that paired from another network than the approving phone's (`netOf`, the pairing's `net`;
  IP-20261216-05: a code sent to a leader from anywhere would hand over a full sign-in) is 409
  `different-network` unless the body says `confirmNetwork: true`: the code is NOT taken and not counted
  wrong; the phone page asks "This TV is on a different network from your phone. Send the screen to it
  anyway?" and on yes sends again with `confirmNetwork: true`. TV sessions are not marked apart from other
  sign-ins (the daily re-stamp of a session's record would need a read to keep a mark).
- Nothing rings the live channel (the TV is not signed in; it collects every `TV_COLLECT_EVERY_MS` 3 s).
- The change log (10.5): `what: 'tv'`, `keys: ['paired']`, `after: {screen}`, not undoable, by the
  approving device's name. Nothing here ever logs or stores a code, a `pairId` or a session.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `POST /v1/tv/pair` | none | | `{pairId, code, expiresAt}`; 429 `busy` / `hourly` |
| `POST /v1/tv/approve` | session | `{code, screen, confirmNetwork?}` (a typed code's spaces and dashes are dropped, `tvCodeFrom`) | `{ok: true}`; 400 `bad-screen` (not one of `TV_SCREENS`; checked first, counts nothing); 404 `{error: 'no-code'}` (no live pairing with that code, or one already approved; counted wrong); 409 `different-network` (the TV paired from another network and `confirmNetwork` is not `true`; the code kept, nothing counted); 429 `locked` |
| `POST /v1/tv/collect` | none | `{pairId}` | `{waiting: true}`; ONCE `{session, displayKey, screen}` (the pairing is then deleted); 404 `expired` (run out, collected, never made) |

The church TVs with KVBC Awana take the other way: the screen action `show-screen {screen}` (10.8).

### 10.30 The Grand Prix sign-up (BUILT, owner 2026-12-11)

`worker/src/grandprix.js`, rules `shared/grandPrix.js`, crypto `shared/grandPrixCrypto.js` (browsers only), the design
docs/GRAND-PRIX-SIGNUP.md. A PUBLIC page (awana.kvbchurch.org/grandprix/) where any family signs up racers. Each sign-up is two
copies sealed in the parent's browser: the leaders' copy (ECIES to the Grand Prix public key, whose private half is sealed to
`history:pub` with `sealDocument`, kind `grandprix-key`) and the parent's copy (AES-GCM, key only in the link's fragment). In
plain the Worker sees each racer's league and whether that racer pays the adult fee, the build-day tick and the times; it assigns car
numbers (sequential per season, never reused). The parent's email and the private link arrive in the create/edit request
for the confirmation email (Graph `sendMail` through the club email's app, `saveToSentItems: false`; the answer waits at most
`GP_MAIL_WAIT_MS` 10 s for it, then says `failed` and the page shows the link) and are never stored,
logged or answered; the token is kept as SHA-256 hex. A change's email also goes to everyone on the family's record, each address once
(owner 2026-12-27; `mailChanged`): the addresses 10.32 keeps sealed (`<id>|home`), opened for that send; an address typed that is not on file
gets its own message. None kept (no match, race day has started): the typed address alone. The email can never fail a sign-up: it is saved first, the reminders'
address kept next, and an email that cannot be made or sent answers `failed` (the .ics is UTF-8, so any place a leader types fits).

Storage `gp:key`, `gp:season`, `gp:list:<season>`, `gp:s:<id>` (grandprix.js header). Car numbers by league (owner 2026-12-11, `GP_CAR_RANGES`): Junior 1-49, Senior 50-99, Adult League 100 and up, lowest never-given first; never a number containing 66 or 69 (`GP_CAR_SKIP`, `carAllowed`); never reused (cancel, league change); a full range gives `n: null` ("given at check-in") and the admin answer's `full` names it. Limits: `GP_RACERS_PER_SIGNUP` 40,
`GP_RACERS_MAX` 400, `GP_CREATES_PER_NET_HOUR` 6, `GP_CREATES_PER_NET_DAY` 20, `GP_CREATES_PER_HOUR` 120, `GP_WRONG_TOKEN_MAX`
20 per network in 10 min (429 `locked`), `GP_EDITS_PER_SIGNUP_HOUR` 30, `GP_MAILS_PER_SIGNUP` 4 (a change counts once, to however many addresses), body `GP_BODY_MAX` 96 KiB at
the edge (`BODY_CAPS`), honeypot `website`. Closed (409) after `season.closes` (default the end of build day, 4 PM Sat
2027-02-27 Eastern; owner 2026-12-27: moved from March 6), when leaders close it, before the key exists, or at 400 racers; after the close a racer can be renamed or
removed and a sign-up cancelled, never added. The sign-ups are deleted `GP_PURGE_DAYS` 60 days after race day (the cron) or
by "Clear this season".

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/grandprix` | public | | `{season, open, why: '' \| 'not-set-up' \| 'closed' \| 'deadline' \| 'full', closesAt, raceAt, pub, kid, mail}` |
| `POST /v1/grandprix/signups` | public | `{id, token, racers: [{league, fee}], build, leaders, parent, mail?: {email, key}, website}` (the league is the parent's choice from four: Junior, Senior, Adult League free, Adult League $5) | `{id, cars: [{n, league, fee}], changedAt, mailed: 'sent' \| 'off' \| 'failed' \| 'none' \| 'limit'}`; 400 `refused` / `bad` / `racers` / `unsealed`; 409 `deadline` / `closed` / `full` (`left`) / `not-set-up` / `taken` (this id is saved already: answered before any other refusal, so a page that lost the answer reads its sign-up with the token instead of making a second one); 429 `busy` |
| `GET /v1/grandprix/signups/:id` | public + `X-GP-Token` | | `{id, cars, build, at, changedAt, mailed, parent, onFile, open, why, season}` (`mailed`: how its last email went, null while it is on its way; `onFile`: the family's addresses on file that a change is emailed to, masked, `[]` with none or while no email can go); 404 `not-found` (wrong id or token alike, counted); 429 `locked` |
| `PUT /v1/grandprix/signups/:id` | public + `X-GP-Token` | `{racers: [{car \| null, league, fee, was?, renamed?}], build, leaders, parent, mail?: {email?, key}}` (`was`, `renamed`: 10.33; `mail` without `email`: only the ones on file) | `{id, cars, mailed, to, changedAt}` (`mailed`: how it went to the address typed, `none` with none typed and the ones on file sent it; `to`: the ones on file it went to besides, masked); a kept racer names its own car, `null` gets the next number, one left out is removed. Racers sent as `null` count as KEPT up to how many no-number racers ("given at check-in") the sign-up already had, and only the rest as added (IP-20261216-15): after the close those kept ones stay without a number, so a family with such a racer can still rename; adding stays refused |
| `POST /v1/grandprix/signups/:id/mail` | public + `X-GP-Token` | `{mail: {email, key}}` | `{mailed}`: ONLY for a page opened before 2026-12-27, which signs up with `mailLater: true` (then `mailed: 'later'`) and asks for the email after making race sheets. Today's page sends `mail` with the sign-up or change itself and never calls this. Any `sheets` in the body are ignored: never attached, stored or logged. Once per sign-up or change (`mailDue`, marked before the send; 409 `not-due`). Edge cap `GP_SHEETS_BODY_MAX` 4 MiB so such a page's request still gets through (also `/lookup/confirm`) |
| `DELETE /v1/grandprix/signups/:id` | public + `X-GP-Token` | | `{ok: true}`: both sealed copies deleted, the numbers retired |
| `GET /v1/grandprix/admin` | session | | `{season, open, state, key, mail: {ready, from}, counts: {signups, racers, junior, senior, adult, adults, build, cancelled}, next, purgeAt, signups: [{id, cars, build, at, changedAt, leaders}]}` (`adults`: racers who pay the adult fee) |
| `PUT /v1/grandprix/season` | session | `{season?, open?}` | the admin answer; the season cleaned by `sanitizeSeason`. 409 `season-year` ("Clear this season before moving the race to another year.") when the race date moves into another year while this season's list has any sign-ups (purge, clear and the not-me links work on the current season only, IP-20261216-10) |
| `PUT /v1/grandprix/key` | session | `{pub, kid, sealed}` | first writer wins: 201, 200 same key, 409 another; 400 `bad-key` (kid not the pub's, not sealed to the history key) |
| `POST /v1/grandprix/clear` | session | `{season}` (typed, must be this season) | `{cleared: n}` |

### 10.31 Grand Prix sibling suggestions (BUILT, owner 2026-12-11)

`worker/src/gplookup.js`, rules `shared/gpHousehold.js` and `shared/nicknames.js`, the design docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md
(its section 7 is the page's contract, section 9 the partial last name). A parent who types a child's first name (a nickname counts) and
the first three letters of the last name, when exactly ONE child fits, gets that child's whole last name and league and is shown that child's brothers and sisters as masks ("M···n"), their leagues, and the on-file emails masked ("mad···@gmail.com"
for a common provider, "dad···@···" otherwise); the confirmation goes to the on-file emails with the children in full.

- Siblings (owner 2026-12-11, after one adult email pooled other families' children into one family): TwoTimTwo's OWN household. While
  sign-ups are open and the GP key exists, each roster read brings ONE read of the household export (`client.householdGroups`, kind
  `gp-households`, on the read clock, queued up to `GP_HOUSEHOLDS_WAIT_MS` 15 s; only Household ID, Active Clubbers, Email and Alt
  Email are read, held in memory for that build only). In BATCH MODE no such read is made (IP-20261216-06): the groups come from the
  household copy Tuesday's batch kept (`batch:families`, names only, read monthly; no emails, so the name match alone), or the
  fallback below when none is kept. A child is in a household when its normalized first + last name is listed
  there and, where both sides have emails, they share one; a name that fits two households or none is not matched. Not matched, or
  no export: children sharing an email AND a last name (`surnamesMatch`: "Smith-Jones" goes with "Smith" or "Jones"), never by email
  alone, and an email on children of `GP_SHARED_EMAIL_SURNAMES` 3 or more families' last names joins nobody. The index format is 3
  (an older one is rebuilt, never read). Parents come only from the child's own row. Design doc section 11.
- `stationfeeds.js readRoster` hands every roster read to `GpLookup.takeRoster`, which REPLACES the
  index: `gplookup:hh:<0-127>` (tag = HMAC of the name key `n|<first>|<3 letters of the last>`, box = AES-GCM under HKDF(that name
  key, the Worker's secret) of who it finds: record id, record key, exact or nickname, last name), `gplookup:rec:<0-31>` (each child's
  record under a random key of its own), `gplookup:seal:<0-15>` (each child's `{first, last, age}` sealed to the Grand Prix key), `gplookup:meta` (counts, a time,
  an HMAC, the format `v`). The secret `gplookup:secret` is made by the Worker on first use. With no index (or an older format) while
  sign-ups are open, a lookup, the cron, making the GP key and the leaders' refresh ask the feed for a roster read at once
  (`askForRoster` -> `stationfeeds.js want('roster')`, at most every `GP_LOOKUP_WANT_MS` 10 min unless the leaders ask). No index before the GP key exists or after sign-ups
  close; one older than `GP_LOOKUP_STALE_MS` 8 days answers nothing and the cron deletes it. BATCH MODE (`TWOTIMTWO_ACCESS = "batch"`, IP-20261216-03): the roster
  comes only with the Tuesday batch every 14 days, so the index counts as fresh for `GP_LOOKUP_STALE_BATCH_MS` 15 days, nothing asks the
  feed for a read (`askForRoster` answers false: the feed's client is refused there), and the leaders' refresh answers `{asked: false, reason: 'batch'}`. Nothing personal is logged.
- Limits: `GP_LOOKUP_GAP_MS` 2 s between lookups a network, `GP_LOOKUPS_PER_NET_HOUR` 30, `GP_LOOKUPS_PER_DAY` 300 (misses count),
  every lookup answered no sooner than `GP_LOOKUP_ANSWER_MS` 400 ms, `GP_HOUSEHOLD_TTL_MS` 2 h, `GP_CONFIRMS_PER_HOUSEHOLD_DAY` 3
  (and the sign-up's `GP_MAILS_PER_SIGNUP`), body `GP_LOOKUP_BODY_MAX` 4 KiB at the edge.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `POST /v1/grandprix/lookup` | public | `{first, last, adult?, website?}` (`last` may be its first 3 letters; `adult: true` = an adult racer's name, looked up among the Parent/Guardian #1/#2 on file with ONE email, answering only `{last, league: null, siblings: [], parents: [], emails: [masked], household}`, never the children; design section 12) | `{last, league, siblings: [{name, last, league, pick, sealed}] (`last`: the sibling's own last name, whole only when it is the family name typed, else masked like a first name; at most 8, nothing said about more), parents: [{name, pick, sealed, email}], emails: [masked], household}`; a miss, two children for what was typed, a stale index or the honeypot: the same shape, empty (`household: ''`); 400 `bad-name`; 409 `closed` / `deadline` / `full` / `not-set-up`; 429 `slow` (`retryAfterMs`) / `busy` |
| `POST /v1/grandprix/lookup/confirm` | public + `X-GP-Token` | `{id, household, picks, key, skip?, contact?}` (`contact`: a parent's pick from the parent section; the other parent on file is mailed too, owner 2026-12-27) | `{mailed: 'sent' \| 'off' \| 'failed' \| 'limit' \| 'none', to: [masked]}`: the confirmation (`gpMail` + "Signed up: <full names>", only when that is every racer (a child typed instead of tapped is not known here) + the .ics, `saveToSentItems: false`) to the on-file emails except `skip`; 400 `bad` / `expired`; 404 `not-found` (the sign-up's own token check). A household token is SINGLE-USE and tied to ONE sign-up (IP-20261216-02): the first confirm binds it to its sign-up (another sign-up with it = `expired`; the print job's `family` will not read a token bound elsewhere), the first ACCEPTED confirm uses it up (a second = `expired`, nothing done); kept as `gplookup:used:<SHA-256(token)>` `{signup, x, used}` until the token's own expiry (the cron deletes it). The family's "signed up" mark, the reminders' on-file addresses and the new-email hook (10.34) run only AFTER the mail-configured and limit checks: `off` and `limit` change nothing |
| `GET /v1/grandprix/lookup/status` | session | | `{ready, index: {builtAt, children, households, matched} \| null, asked, mail, open, why, today: {lookups, found, confirms, failed}}` (`asked`: when a roster read was last asked for) |
| `POST /v1/grandprix/lookup/refresh` | session | `{}` | `{asked: true}`: the leaders' "Refresh the family list", one roster read soon through the stations' read clock. In batch mode `{asked: false, reason: 'batch'}` and nothing is asked (the card: "The family list updates with Tuesday's roster.") |
| `GET /v1/grandprix/nicknames` | session | | `{children: [{pick, sealed, custom: [nickname]}], max, longest}`: the last build's children, each name sealed to the GP key (the leaders' browser opens it), and the family's own nicknames (design section 10) |
| `PUT /v1/grandprix/nicknames` | session | `{pick, names}` | `{pick, names}` cleaned (letters only, 2-20, at most 6; `[]` removes): stored sealed in `gpnick:custom` (AES-GCM, a key derived from `gplookup:secret`, keyed by pick), applied at the next index build, which it asks for; 400 `bad`, 404 `not-found` (not in the last build) |

### 10.32 Grand Prix reminders: build day and race week (BUILT, owner 2026-12-11 and 2026-12-12)

`worker/src/gpreminder.js`, ONE engine for two reminders (`GP_REMINDER_KINDS`). Owner 2026-12-11: "if they said they are going
to build day, send them a reminder email the week before about build day. Also mention that build day is parent-led, for safety
purposes." Owner 2026-12-12: a race-week reminder to EVERY family.
- `build`: one per sign-up with build day ticked, at 10:00 AM Eastern `season.reminderDaysBefore` (default 7, 1-21,
  `sanitizeSeason`) days before build day: Sat 2027-02-20 10 AM for the 2027-02-27 build day (`reminderAt`; owner 2026-12-27: build day moved from March 6). Owed until build day
  starts (`buildStartsAt`).
- `race`: one per sign-up, at 10:00 AM Eastern `season.raceReminderDaysBefore` (default 7, 1-21) days before race day: Sat
  2027-03-13 10 AM for the 2027-03-20 race (`raceReminderAt`). Owed until race day starts (`raceStartsAt`, the race's time).
- Both DST-correct through `churchMs`. Started by the Durable Object's OWN alarm (`alarm()` runs `gpReminder.tick()` then `arm()`,
  which only pulls the alarm earlier; the cron arms it again), never a GitHub schedule.

- THE ONE EXCEPTION to "the Worker never keeps a parent's email": every sign-up's address(es) are kept SEALED (AES-256-GCM, AAD
  `gpr1|<part>`) under a Worker-only key `gpreminder:secret` (made on first use, like `gplookup:secret`) in
  `gpreminder:p:<id>|typed` (the address typed in the create/edit request: the mail names NO child) and `gpreminder:p:<id>|home`
  (the on-file emails from `/lookup/confirm`'s household box, with the names that confirmation listed; the names are dropped if
  the car numbers changed since). A typed address also on file goes only with `home`. `gpreminder:index` holds, per part, the
  reminders it still owes (`{build?, race?}`, each `{n, next, sending?}`), `done` (`<id>|<who>|<kind>`: sent or given up, never
  owed again whatever edits follow), the day's count and per-kind counts; no address. Never logged, never answered in full (10.30 opens
  the ones on file for a change's email and shows the private link's holder their masks). An index from
  before 2026-12-12 (`{n, next, sending}` parts) reads as owing both.
- A `typed` box is deleted as soon as it owes nothing: the race-week reminder sent or given up (a build-day family: the later of the two). A `home` box
  stays, owing nothing (`{}`, the alarm set for race day's start), because a change is emailed to those addresses until then (10.30). Every box goes on cancel (`reminders.forget`), at the start of race day (the alarm and the cron, `forgetAll`), with the season's sign-ups
  ("Clear this season" and the 60-day purge, `grandprix.js clear` -> `reminders.forgetAll`), and when the sign-up leaves the
  list. Build day unticked in an edit, or build day starting (`buildDayStarted`), only takes the `build` reminder off. Hooks: one
  line each in `grandprix.js` create/change/cancel/clear (`reminders.signedUp`, `reminders.forget`, `reminders.forgetAll`) and
  `gplookup.js confirm` (`reminders.onFile`).
- Once only: marked `sending` (try counted) BEFORE Microsoft is asked; no network (status 0) or a restart mid-send = unknown,
  never sent again; a refusal is tried again `GP_REMINDER_RETRY_MS` 15 min later, at most `GP_REMINDER_TRIES` 3; at most
  `GP_REMINDERS_PER_TICK` 5 a tick and `GP_REMINDERS_PER_DAY` 300 a church day, both kinds together. `saveToSentItems: false`.
- The build-day mail (`reminderMail`, gpMail's look): subject "Build day is next Saturday"; the date, time and place; the car
  numbers; the safety note `GP_BUILD_SAFETY` in a box; "Open the link in your confirmation email to see or change your sign-up."
  (the private link cannot be rebuilt: no token or key is kept); "Can't make it? You can build at home and check your car in on
  Wed, Mar 17 or family race day by 1 PM."
- The race-week mail (`raceReminderMail`): subject "Family race day is next Saturday" (else "Family race day is <date>"; owner 2026-12-27); "Family race day is Saturday,
  March 20th, at 2:00 p.m." and the place; the car numbers; "Car check-in is Wednesday, March 17th during club, or family race day by 1
  p.m."; ONCE, only with a racer who pays: "Racers 19 and up: $5, paid at the check-in desk any Wednesday night before the
  race."; the link line; "Questions? Ask Brian Swift or Patrick Simpson." (`GP_QUESTIONS`). No safety note.
- Names only to on-file addresses, in both, and only when they are every racer: a short list would look like somebody was left out.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/grandprix/reminders` | session | | the build-day line `{waiting, sent, failed, state: 'waiting' \| 'sending' \| 'done' \| 'past', words, at, when, days}` and `race` the same for the race-week one, `zone`, `mail`, `to`; `words` = "Build-day reminders: N waiting, sends Sat, Feb 20 at 10 AM" / "Race-week reminders: N waiting, sends Sat, March 13th at 10 a.m." |
| `POST /v1/grandprix/reminders/test` | session | `{kind?: 'build' \| 'race'}` | `{ok, to}`: that reminder (build when not said) with made-up cars (the race one with a $5 racer), no names, subject "Test: ...", to the Awana mailbox (`MAIL_FROM`); 503 `not-configured`; 429 `busy` (`GP_REMINDER_TESTS_PER_HOUR` 5, both kinds); 502 `graph` |

### 10.33 Grand Prix copier stack, Drive and the spreadsheet (BUILT, owner 2026-12-11)

`worker/src/gpjobs.js`, `shared/gpStack.js` (the drawing), `shared/gpPrintJob.js` (the browser's side),
`.github/workflows/grandprix-jobs.yml` running `scripts/grandprix/gp-jobs.mjs`. After each NEW sign-up ONE stack prints on the
downstairs Epson: a full-colour COVER in the race sheet's look ("PLEASE PUT THIS STACK ON THE DESK IN THE CHILDREN'S MINISTRY
OFFICE", "Grand Prix race sheets for the leaders. Thank you!", the print date and time, the sheet count; NO names), then a
leaders' race sheet per racer (QR to the plain sign-up page). Each racer's sheet is saved to the leaders' Drive folder as
"<car # 3 digits> <Last>, <First>.pdf" (`sheetFileName`), and one row per racer goes in their spreadsheet (tab "Racers": Car # |
First name | Last name | League | Pays $5 | Build day | Signed up | Status | Parent email, hidden J = sign-up id). Google AS THE OWNER
(`scripts/grandprix/google.mjs`): an OAuth client (Desktop app) of the owner's own Cloud project and a refresh token
(`scripts/grandprix/google-auth.mjs`, run once on the laptop), scope `drive.file` only, so the job sees ONLY the files it made:
it makes the season's folder and spreadsheet on its first run in the owner's Awana folder (`scripts/grandprix/config.json`;
My Drive if it may not add there) and finds them again by a private app property. Not a service account: one has no storage
of its own and cannot put files in a personal Gmail Drive.

- The browser (`gpPrintJob`) makes the cover and the typed racers' sheets, seals `{v, kind, racers: [{i, first, last}], email,
  pdf}` with a fresh AES-256-GCM key (base64 of IV + ciphertext) and uploads it in 96 KiB pieces; `send` carries the key, used in
  memory on its way to GitHub as `gp_job` = `<id>.<key>`, never stored. ACCEPTED, as for the Print tool (10.16): a dispatch input
  shows in the run's public inputs; the job masks it in the log; the ciphertext needs the machine token and is deleted after the job.
- Racers picked from the family on file (masks in the browser): `send` takes the lookup's `household` token and `sibs: [{pick,
  i}]`; the Worker opens the household (gplookup.js `unwrapHousehold`; same season, not expired, each pick in it, `i` one of THIS
  sign-up's cars) and seals `{racers: [{i, first, last, league, pays, car}], emails}` (the on-file addresses) WITH THE JOB'S KEY as
  the job's `extra`, deleted with the job. The page's picks come from its own rows (`gpPrintJob({picks})`): the record's `sib` is
  the SEALED name and holds no pick (until 2026-12-27 the page looked for it there, so tapped children got no sheet, copy or row).
  At most 16 picks. The job adds their sheets to the stack and saves them, and writes the address in the spreadsheet. No family is
  mailed a race sheet (owner 2026-12-27: the church prints them and hands them out); the old `POST /v1/grandprix/jobs/:id/mail` is
  gone, and a job queued before that hears 404, logs one line and still prints.
- `done` carries `sheets` (race sheets in the stack) and, with fewer than the cars, `noSheet` (the places in the sign-up with no name): missing on the leaders' card.
- `repair()` (GET /v1/grandprix, once per sign-up printed before the 2026-12-27 fix, marked in `gpjobs:state.checked` before the dispatch):
  exactly one tapped child (the names kept sealed for the reminders) = a `missing` job; the job gives them the sign-up's one car with
  no row, prints that one sheet, saves the copy and the row. More than one = `short` only.
- Every Grand Prix email is blind-copied to awana@kvbchurch.org (owner 2026-12-27): `worker/src/gpbcc.js withBcc` on every Graph
  message (confirmations, reminders, "This wasn't me"), `gp-jobs.mjs GP_BCC` on the print emails (not a dry run). The copy holds
  the family's private link and names; a sent copy is still not kept (`saveToSentItems: false`).
- A print's `send` carries `cars`, the car numbers its sheets were drawn for (a page that sends none: the cars when the upload
  began). They must still be the sign-up's first cars, or a change took a racer off or gave a new number meanwhile: 409
  `changed-again`, nothing prints, and that change's own update prints every car. Racers only added since are left to it too. Racers without a number look
  alike, so when there is one, `at` (the POST's or PUT's `changedAt`; a page that sends none: the sign-up's when the upload began) must still be the sign-up's.
- A change: `gpUpdateJob` (no PDF): `{racers: [{i, prev, kept?, first, last} | {i, prev, kept?, sib: true}], email}` (`kept`: in the sign-up before, without a number), and at `send` the picks of
  racers just tapped (`household`, `sibs`, sealed as `extra` like a print's; the page offers no family while changing a sign-up today, so it sends none) and `cars`, the car numbers the names were made for (if the
  sign-up's cars are others by now: 409 `changed-again`, nothing sent, the newer change has its own update) and `at` (as a print's). The rows go to
  "Changed" (a racer added is "Signed up"; a racer whose league, name or number changed gets a new PDF), a racer gone "Removed", struck through. A cancel: the
  cancel route's one-line hook (`grandprix.js` `jobs.cancelled`) sends a job with the car numbers only; the rows go "Cancelled",
  struck through. A row is never deleted.
- Race sheets added by a change (owner 2026-12-27: "kids who register after the fact should get their sheets auto printed"): the
  Worker, never the browser, finds the cars whose sheet has never been asked for (`gpjobs:state.cars`; a league change gives a new number, so
  a new sheet), marks them BEFORE the dispatch in the same synchronous step, and puts their places on the job as `printCars`. The job
  prints ONE stack, a cover and those sheets only. It counts as one print of the day; past a cap the update goes without printing and the
  cars are `due`. A change that adds no unprinted car prints nothing. A sign-up never printed at all gets every car (then its first stack is
  refused `printed`); one printed before the cars were kept (2026-12-27) has its cars taken as printed; if it was
  changed after that, on the Worker of before, nobody knows: nothing is printed by a guess and the card says to check (`check`). `grandprix.js change` calls `keepPrinted` before and `carsChanged` after it. A racer without a number is followed by their place in the sign-up: the PUT says each one's place before it
  (`racers[].was`, null for a new racer); from a page that says nothing the league's first ones are taken as the kept ones. A racer taken off is forgotten.
  A kept racer who was tapped has no name in a change: the job reads it from their row in the spreadsheet, by the numbers they had before (`entry.cars[].from`, newest first, null = had none:
  the Worker's own record, so a change that never reached the spreadsheet or a page that says it wrong loses nobody). One with no
  name there either is not printed: `done` says so in `noSheet` and the car is `due`, so a later change can print it
  (one without a number stays `lost`: a page that does not say who is who could have it printed twice); a job that printed nobody for that reason gives its
  print back to the day. A failed or unclear print, and a start GitHub refused, are `lost` and never tried again.
- `/status`: `short` = the sheets missing (lost, due, or on a job that has not reported after `GP_JOB_LOST_MS`, 70 min, and never will), `missing` = whose, by
  car number. A sheet nobody asked for counts `GP_FIRST_PRINT_MS` (10 min) after the sign-up or its last change (the page closed): the page asks only after it has sent
  the family's email, so until then a change's is on its way. `adding`: some are on their way. `print` is `sent` once any sheet of a racer still signed up has printed.
- A name changed after its sheet printed (kept from the shorter page's card): the PUT says that a kept racer is `renamed: true`, never the name; nothing prints by itself
  (each sheet once), `/status` has `renamed` (whose, by car number) and the card says "Printed, then a name changed (#50). Print it again below." until a leader's print has it.
  Kept is WHEN the name changed (`cars[signup].renamed`: car: the change's `changedAt`), and every print says which sign-up it was drawn from (`at`, a leader's too): one drawn
  before the rename does not clear it, whenever it comes out (a leader's list opened before, a print on its way, a first stack that failed or came late).
- A leader's print says whose sheets it has (`cars`: sign-up, car number, or for a racer without one their place and the sign-up's `changedAt`): they are on their way,
  then printed, like any other, so the card stops asking for them and no change (or late first stack) prints them again. A racer without a number is not found
  again once the family changed anything, and that sheet is not counted: after each print the card reads the sign-ups again and tells the leader the list has changed (for any racer of a sign-up changed since, a numbered one too: the name may be another now).
- A first stack that comes after a leader printed some of its sheets is accepted: `printCars` has the places of the others (`[]`: none left), and the job draws a stack of
  only those from the names, instead of printing the page's PDF. With `[]` there is no paper, no print is counted and the day's cap does not refuse it. Every row and Drive copy is
  written all the same: a tapped racer's name comes only with this job. A sheet on its way, lost or unclear in the leader's print is left off too: nothing prints twice.
- The workflow runs one job at a time and keeps every waiting one (`queue: max`): with GitHub's default a waiting run is cancelled when the
  next comes, and its sheets never print. Not one group per job: two at once would write over each other in the spreadsheet.
- A tapped racer who had no number gets the name on a TBD row only when it is certainly theirs: `entry.cars[].only`, the Worker's word that nobody else in the sign-up ever was without a number (`cars[signup].whole`, a record kept since before its first change, and `seq` 1). Otherwise the row may be a typed racer's who was taken off or renamed: no name is taken from it, no sheet prints (`noSheet`, the card says it is missing), and it is left on the spreadsheet as it is, never struck off by a guess: the leaders tidy it by hand. Nor is any row while a tapped racer's old number is not known.
- Limits: ONE first stack per sign-up EVER (`gpjobs:state.printed`, marked BEFORE the dispatch; a failed dispatch is not tried again:
  the leaders print from the card; a send claims its sign-up in memory first, a second send of it meanwhile = 409 `busy`, and the
  state is held in memory so its check and mark are one synchronous step, IP-20261216-04); 2-41 pages (`GP_STACK_PAGES_MAX`, the job checks the real count); `GP_PRINTS_PER_NET_DAY` 20,
  `GP_PRINTS_PER_DAY` 40, `GP_LEADER_PRINTS_PER_DAY` 10 (41 pages), `GP_UPDATES_PER_SIGNUP_DAY` 6; copies 1; uploads deleted after
  `GP_JOB_TTL_MS` 1 h, at most `GP_JOBS_OPEN_MAX` 20 not sent yet at once; a sent job cannot be fetched after that hour, is kept for its report until `GP_JOB_LOST_MS`, and is never deleted for room. Without `PRINT_DISPATCH_TOKEN`: 503 `not-configured`, the browser
  says nothing, the sign-up is untouched. Without the owner's Google secrets (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`) the job skips Drive and the sheet (one line);
  without the Gmail secrets it skips the print.
- Storage: `gpjobs:state` `{printed, checked, status: {signup: {print, drive, sheet, at, short?}}, cars: {signup: {sheets: {car number or tag: 'printed' | 'lost' | 'due' | 'check' | {job, at}}, from: {car: [numbers before]}, tags, seq, whole?, renamed?}}, updates, day, prints, leader,
  leaderLast}`, `gpjob:j:<id>`, `gpjob:p:<id>:<n>`: no name, no address, no key in plain. Logs: statuses and counts only.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `POST /v1/grandprix/jobs` | public + `X-GP-Token` | `{signup, kind: 'print'\|'update', chars, pages}` (`pages`: a print's, cover included; an update has none) | `{ok, id, upload, parts, partChars}`; 409 `printed`; 400 `bad`/`pages`/`size`; 404/429 `locked` as 10.30's; 429 `busy`; 503 `not-configured` |
| `POST /v1/grandprix/jobs/leader` | session | `{kind: 'leader', chars, pages, cars?: [{signup, n, i, at}]}` | as above; 400 `pages`/`size`; 429 `busy` |
| `PUT /v1/grandprix/jobs/:id/:n` | public (the upload's secret) | `{upload, d}` | `{ok, next}`; 404 `no-upload`; 409 `order` (`next`); 400 `size` |
| `POST /v1/grandprix/jobs/:id/send` | public (the upload's secret) | `{upload, key, household?, sibs?, cars?, at?}` | `{ok, family: 'added'\|'none'}`; 400 `parts`/`bad-key`; 404 `no-upload`/`not-found`; 409 `printed`/`busy`/`changed-again`; 502 dispatch |
| `GET /v1/grandprix/jobs/status` | session | | `{ready, signups: {id: {print, drive, sheet, at, short?, missing?, adding?, check?, renamed?}}, leader, drive: {season, deleteOn, state, deletedAt}, today, limits}`: no names |
| `GET /v1/grandprix/jobs/:id` | machine (`PRINT_FETCH_TOKEN`/`HANDBOOK_TOKEN`) | | `{kind: 'print'\|'update'\|'cancel'\|'leader'\|'missing'\|'purge', signup, pages, season, entry: {at, build, cars: [{n, league, fee, from?, only?}]}, ct, extra, printCars?, notMe?}` (a `purge`'s `entry` is `{season}`, a leader's null); 404 `no-job`; 410 `gone` |
| `POST /v1/grandprix/jobs/:id/done` | machine | `{print, drive, sheet, sheets?, noSheet?}` | `{ok}`; the job is deleted |

Tests `worker/test/gpjobs.test.js`, `scripts/grandprix/test/` (ci job `grandprix-jobs`: the stack, the rows, the JWT, a stand-in
Worker/Gmail/Google, the browser's and Node's bytes equal), `lobby/src/lib/grandPrixPrints.test.js`.

### 10.34 New family emails from the Grand Prix sign-up (BUILT, owner 2026-12-11)

Owner 2026-12-11: "if we find a clubber match, but the email provided is not on file. It should be added to their profile in TwoTimTwo." The owner chose LEADER APPROVES, THEN AUTO-ADD: nothing reaches TwoTimTwo without a leader's tap (a stranger who knows a child's full name could otherwise attach their own address to any family). `worker/src/gpemails.js`, tests `worker/test/gpemails.test.js`.

- The hook: `/v1/grandprix/lookup/confirm` (10.31), after the household token and the sign-up's token are checked, hands `{signup, typed (= skip), onFile, child}` to `GpEmails.note` (only once the confirm has passed its mail and limit checks). A typed email (normalized) not among the family's on-file emails is kept PENDING, marked `typedBy: 'signup'` (the list answers it; the leaders' card says "Typed by the person signing up. The family has not confirmed it."); on file, none typed, or no match: nothing. Never fails the confirmation.
- Stored, nothing plain: `gpemails:secret` (the Worker's own 32 bytes), `gpemails:list` `{v, items: [{id, at, signup, hh, em, typedBy, state, err?, tries}]}` (`hh`/`em` = HMACs of the on-file emails and the new one, for dedupe), `gpemails:item:<id>` `{box, fam}` (`box` AES-GCM under the Worker's key of `{email, onFile, kid, mask}`: `kid` an HMAC of the child's normalized name, matched against the export's Active Clubbers names in memory to find the household, `mask` the family's masked label; NO name under the Worker's key (IP-20261216-17; an older item's box may still hold `child` until it expires); `fam` the matched child's name sealed to the Grand Prix key, opened in the leader's browser by `openSibling`). Deduped by family + email; `GP_EMAILS_PER_SIGNUP` 2; `GP_EMAILS_MAX` 200 (past it a new one is not kept); deleted after `GP_EMAILS_TTL_MS` 60 days (on every list and by the cron), or when its sign-up is cancelled, "This wasn't me" too (`forget`: a stranger's address must not wait for a leader's tap; one being written or `unsure` stays for a leader to check). States `pending`, `manual` (the leader was sent to TwoTimTwo), `writing` (marked before the post; a restart turns it `unsure`), `unsure`.
- The switch `TWOTIMTWO_WRITES` (`wrangler.toml [vars]`, DEPLOY ONLY: not a stored switch, the settings page cannot flip it): `off` (default), `look`, `on`.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `GET /v1/grandprix/new-emails` | session | | `{writes, max, households (the TwoTimTwo households list URL), items: [{id, at, signup, state, error?, email (opened for this leader at request time), onFile (masked), family (sealed to the GP key) \| null, familyMask}]}` |
| `POST /v1/grandprix/new-emails/:id/add` | session | `{}` | the leader's "Add to TwoTimTwo". `off`, an `unsure` item, or a club-night window (`watchWindow` open: its reads are check-in's): `{mode: 'manual', why, email, link, exact, households}`: `link` = the family's edit page when ONE household in `/household/csv` (one read on the clock, outside the club window) has an on-file email AND lists the child in Active Clubbers (`exact: true`), else the households list. `look`: `{mode: 'look', read, shape}` = the family's edit form's SHAPE only (`formShape`: field names with digits masked, how many email fields and whether each is empty, the token there or not, the submit's name), NOTHING posted. `on`: `{mode: 'on', outcome: 'added' \| 'already' \| 'refused' \| 'unknown', warn?, error?, link}` (below); 404 `not-found`; 409 `busy` while one runs |
| `POST /v1/grandprix/new-emails/:id/done` | session | `{}` | `{ok}`: added by hand (or an unsure one checked); deleted |
| `POST /v1/grandprix/new-emails/:id/dismiss` | session | `{}` | `{ok}`: not added; deleted |

- The change log: `what: 'family-email'`, `target` the item id, `keys` one of `done`, `dismissed`, `looked`, `added`, `already`, `refused`, `unsure`; NEVER the email, a name or a household id.
- The write (`addHouseholdEmail`, `on` only): GET `HOUSEHOLD_EDIT_PATH` `/household/update/{id}` (one slot, `INTERACTIVE_WAIT_MS`); the ONE post form with a text/email field named like `email` (`householdForm`: every successful control as a browser sends it, checked boxes only, a select's chosen option, textareas, disabled ones left out, the first named submit last); refused unless the CSRF token (`YII_CSRF_TOKEN`) is in the form, one of the form's emails is one the match found (`not-that-family`), and an email field is EMPTY (`no-room`: NEVER overwrites); `already` when it is there. Posted with every other field exactly as read (`stopAtLogin`), then the form read again: the email in that field = `added` (`warn: 'other-fields-moved'` if any other field changed); the form's own `errorSummary` = `refused`; anything else `unknown` = the item `unsure`, NEVER posted again by itself. Not through `client.write` (its club-day guard is for check-in posts); instead never inside the club-night window. Reads: export 1 + form 1 + the post's redirect 1 + read-back 1 = about 20 s on the clock.
- FEASIBILITY (2026-12-11, from the code only, no live read): sign-in, cookies and the Yii CSRF token are known (`twotimtwo.js login`, `giveSpecialShares` posts a Yii form the same way). NOT known: the household edit page's path, its field names (the register form's are `Household[name1]`, `Household[phn1]`; the export's columns are Email, Alt Email), and whether the dedicated check-in user may edit a household (the export needed a permission granted 2026-10-11; editing probably needs Secretary or Administrator). So `off` ships, and the owner turns it on only after the test below.
- The owner's live test (once, supervised, outside club hours): 1. In TwoTimTwo make a TEST household (a made-up child) with Email set and Alt Email empty; sign up for the Grand Prix as that child with a second test address; "New emails to add" lists it. 2. Deploy with `TWOTIMTWO_WRITES = "look"`, tap Add: `read` must be `ok` and `shape` show `found: true`, `token: true`, two `emailFields` (one empty) and plausible names. A 404/403 or `found: false` means the path or the permission is wrong: stop, give the dedicated user "Is Secretary?" or fix `HOUSEHOLD_EDIT_PATH`, try again. 3. Note the test household's every field in TwoTimTwo, deploy `"on"`, tap Add: `outcome: 'added'` with no `warn`; check in TwoTimTwo that Alt Email holds the address and nothing else moved (phones, address, notes, opt-outs). 4. Tap Add on a second item for the same test family (both fields now full): `refused`, `no-room`, nothing changed. 5. Delete the test household. Any surprise: set `"off"` and deploy (the manual way keeps working).

### 10.35 "This wasn't me" in the Grand Prix confirmation (BUILT, owner 2026-12-12)

Owner 2026-12-12: "In the confirmation email that parents get, there should be a button they can hit if they didn't actually register their child when the information is autofilled." Picked: the email's button opens a page with ONE Cancel button (an email scanner that opens links must never cancel), the WHOLE sign-up is cancelled, the alert goes to the Awana mailbox AND `GP_ALERT_TO`, the family is no longer filled in until a leader unblocks it, a family that already signed up with the fill-in is not filled in again, and a CANCEL CAR sheet prints downstairs (car numbers and leagues only). `worker/src/gpnotme.js`, tests `worker/test/gpnotme.test.js`.

- The link: only in a confirmation `/lookup/confirm` (10.31) mails to the family's on-file address(es): `https://awana.kvbchurch.org/grandprix/not-me/#<id>.<token>.<key>` (`shared/grandPrix.js gpMail` `notMe`, words `GP_NOT_ME_WORDS`). Stored `gpnotme:<id>` `{h: SHA-256(token), signup, x: race day's start, box}`; `box` = AES-256-GCM under `key` (never stored) of `{to (the on-file addresses), names (as the confirmation listed them), picks (the family's lookup picks), label (masked "Q···r family")}`. Used, closed (the family cancelled another way: `done.how` `cancelled`) or past `x`: the box is gone; the cron deletes records past `x`.
- The marks `gpnotme:state` `{season, marks: {pick: {s: 'signed', id} | {s: 'blocked', b}}, blocks: {bid: {label, cars, at}}, links: {signup: [id]}}`: `/lookup/confirm` marks every pick of the household signed (a blocked one stays blocked); the family's own cancel takes its signed marks off; a not-me blocks every pick. A lookup that finds a blocked pick (the child, a sibling or a parent) answers the miss shape; a signed one answers the miss shape plus `signedUp: true` (a child's lookup looks at the child and the siblings only: a parent may have signed up just themselves). "Clear this season" and the purge delete it all.
- The cancel is grandprix.js `cancelEntry(entry, doc, {notMe: true})` (the family's own Cancel runs the same): both copies deleted, the reminders and a typed address still waiting for a leader (10.34) forgotten, the cancel job (10.33) carries `notMe: true` and the job prints the CANCEL CAR page (`shared/gpStack.js cancelSheetPdf`) to the downstairs Epson besides striking the rows. The list keeps `notMe: true` on the cancelled entry.

| Route | Auth | Body | Answer |
|---|---|---|---|
| `POST /v1/grandprix/not-me` | public (wrong links count against the network like 10.30's, 429 `locked`) | `{id, token, key, cancel?}` (edge cap `GP_NOT_ME_BODY_MAX` 1 KiB) | without `cancel`: `{state: 'open', cars: [{n, league}]}`, or `{state: 'done' \| 'gone' \| 'over'}`; with `cancel: true`: the link id claimed in memory before the first await (a second cancel at the same time answers `{state: 'done'}`, IP-20261216-14), marked used FIRST, the family blocked, the sign-up cancelled, then `{state: 'cancelled', cars, mailed: 'sent' \| 'failed' \| 'off' \| 'none', to: [masked]}`. The family's mail (every on-file address, the names) and the alert (`MAIL_FROM` and `GP_ALERT_TO`, names and car numbers) are best effort. 404 `not-found` |
| `GET /v1/grandprix/blocked` | session | | `{blocked: [{id, label, cars, at}]}` (masks only) |
| `POST /v1/grandprix/blocked/:id/unblock` | session | `{}` | `{ok}`; 404 `not-found` |

### 10.36 Batch mode: TwoTimTwo twice a week, and the store page (BUILT, owner 2026-12-12; NOT ON)

`TWOTIMTWO_ACCESS = "batch"` in `wrangler.toml` (deploy-only; it is `"off"` until the owner flips it).
`src/batch.js` holds the whole plan; every other TwoTimTwo client refuses every request before it is
made (`twotimtwo.js` client `gate`, error `batch-only`), and the watcher's mode reads `off`.

Trimmed the same day (owner 2026-12-12, after the TwoTimTwo developer's emails: "only sniff what
you need"). NO request on a Wednesday or a Sunday, ever (`NO_REQUEST_DAYS`, the batch client's own
gate), and a missed batch is caught up the same day only.

- **Tuesday 5:00 AM Eastern** (until 11 PM): one sign-in, the church calendar (read by the core's own fetch,
  but its one request taken from the same gate first, `Batch.takeRequest`: counted, never on a
  no-request day), the roster export
  every other week (`rosterDue`, `ROSTER_EVERY_DAYS` 14; sooner when the calendar names a store night
  that Wednesday, or with none kept), the check-in page and the household export monthly
  (`monthlyDue`: the first Tuesday of a month, none kept, or 35 days old), the handbook form and the
  three clubs' sheets (only when the coming Wednesday is a club night). About 5 to 15 requests; at most
  `BATCH_REQUESTS_MAX` 25 a batch. One step per alarm turn, `STEP_GAP_MS` apart; a failed step is
  tried once more after `RETRY_GAP_MS`, then skipped, named in the status and told to the owner by
  mail (`mailTrouble`, no child's name). A mail Microsoft will not take is owed: tried every hour for
  `OWED_DAYS` (`sendOwed`; the 6:15 file only that evening, Thursday's has everyone it had). A step that is not due
  makes no request (and never signs in).
- **Wednesday**: no request. `/v1/desk/roster`, `/checkin`, `/undo`, `/checkout`, `/families` answer
  from the kept copy (`batch.deskPage`); a check-in is kept (`batch:night:<date>`, sealed), labels
  print as ever. No copy yet: 503 `no-batch`. Bible and Brought a friend stay on our side. A check-in
  made on TwoTimTwo's own page reaches us through the Chrome extension: the station's job-less
  greeting (`POST /v1/publish` with `X-Station`, no `X-Job`, `greet {clubberId}`) is kept for the
  night marked `ttt` (`SyncCore.livePublish`), never in a file.
- **Wednesday 6:15 PM** (a club day): the check-ins so far (not `ttt`), as TwoTimTwo's check-in
  import file (Meeting Date, First Name, Last Name, Club Name; no header; `IMPORT_DATE_FORMAT`
  ymd|mdy), mailed to `IMPORT_MAIL_TO`, else `GP_ALERT_TO`, else the Awana mailbox (Graph,
  `saveToSentItems: false`). No request. The owner uploads it by hand.
- **The one-time look** (owner 2026-12-17): the last step of the first Tuesday batch after it ships, `look` (`ttlook.js`): `/clubber/checkin`, its CSV tab, one child's `/clubber/update/<id>`, read once ever (`batch:look`), nothing written; the pages' shape only is mailed to the owner and the Awana mailbox. The words are kept sealed in `batch:look` after each page; a mail Microsoft does not take is sent again from them (the step's retry, then Thursday's `look-mail`, then the next Tuesday) with no second read.
- **Thursday 5:00 AM** (until 11 PM): Wednesday's attendance into `recent.js` (no request: TwoTimTwo's
  check-in report is never read; marked `attended` in the night's own sealed doc once written), the books (5 clubs), and on a store night with spending the roster
  once more (balances after the import). If a Thursday run is missed, the FIRST step of the next run of any kind (`batch.js recordKeptNights`, no request) records every kept night before tonight not yet marked, so the children who came are not shown as "not seen" on the inactivate list (IP-20261223-09). Then the late file (everyone after the 6:15 file, plus anyone
  undone after it, and any `ttt` child undone at the desk) and the store's changes are mailed. `STORE_WRITES = "on"` (off): each change is
  posted to Special Share Awards (`-min(spent, balance)`, marked before the post, at most 15). Each
  child costs two requests (the form, the post): with fewer than 2 left under `BATCH_REQUESTS_MAX` the
  writes stop and the rest stay unmarked for a later batch; a post the batch gate refused was never
  sent and is `refused`, never `unknown` (IP-20261216-16).
- No Wednesday health check job is started in batch mode (`HealthCall configured`).
- The stations are told `SINGLE_PUBLISHER` is `off` (`SyncCore.stationSwitches`, rev + 1000000):
  the Worker publishes no tally in batch mode, each station counts from its own history.

Routes (signed in with the church passphrase):

| Route | Answer |
|---|---|
| `GET /v1/batch/status` | runs (ids, times, request counts, error codes), the roster's time and size, tonight's count, `owed` (mails still to send: `{what, night}`). No name. |
| `GET /v1/batch/import?night=&part=early\|late\|all` | the import file as `text/csv` (a download, if the mail did not come); `&as=json` answers `{name, rows, csv}` (Settings → Tonight, `VisitsCard.jsx`). |
| `GET /v1/store/kids` | every child on Tuesday's roster: `id, first, last, club, start, spent, left, here`; `start` = the name tag's number (`storeTagNumber`, never under 10). Not batch mode: 409 `not-batch`. |
| `POST /v1/store/spend {night, id, amount, key?}` | takes `amount` off (negative gives back); never below 0 left, never more back than spent: 409 `not-enough` / `too-much-back`. `key` (8 to 40 letters, digits, `-`, `_`; one per tap) sent again changes nothing and answers `{spent, left, repeat: true}`; the night's last `STORE_TAPS_KEPT` 600 keys are kept. No key: as before. |

The store page: awana.kvbchurch.org/tools/store/ (`site/tools/store/`). Kept: `batch:store:<date>`
(ids, numbers and the taps' keys, sealed). Thursday's ending balance = `max(0, balance - spent)` (owner 2026-12-12).
Nights of check-ins and spending are deleted after `NIGHTS_KEPT_DAYS` 9.

### 10.37 Inactivate children who have not come (BUILT, owner 2026-12-17; the TwoTimTwo step NOT BUILT)

`worker/src/inactivate.js`. Owner only (the church session AND `X-Mail-Owner`, or the owner's kept
email sign-in), as 10.23. None of these routes makes a TwoTimTwo request.

| Route | Answers |
| --- | --- |
| `GET /v1/inactivate/candidates?since=YYYY-MM-DD` | `{since, kids: [{id, first, last, club, lastSeen}], rosterAt, recordsFrom}`: every active child on Tuesday's kept roster with no club night in our records (`recent.js lastSeenOf`, D1 `seen_nights`, and `batch.js keptSeen`, the nights still kept, tonight included) on or after `since`, minus those queued; 409 `no-roster`, 503 `no-records`, 400 `bad-date`. |
| `GET /v1/inactivate` | `{waiting, done, problems, kids: [{id, s, at, first, last, club}], writes: 'off'}` |
| `POST /v1/inactivate {ids, since?}` | the ticked children join the queue (`added`; `skipped` for any who is not a candidate: not on the roster, already inactive, or with a night on or after `since` (YYYY-MM-DD, the date the list was made for; the settings card sends it; without it, a night still kept)); at most `INACTIVATE_MAX` 400; 503 `no-records` when our records cannot be read. |
| `POST /v1/inactivate/cancel {ids}` | waiting ones leave it (`removed`). |

Kept: `inactivate:queue` sealed under the state key (ids and states only). A check-in (`batch.js recordCheckIn`, desk or TwoTimTwo's own page; not a test day) removes that child's WAITING entry (`Inactivate.dropWaiting`; owner 2026-12-17 "a check-in reactivates", IP-20261223-06); finished and problem entries stay. The step that presses
TwoTimTwo's Inactivate (a few a morning at 5 AM, never Wed or Sun; owner 2026-12-17 named Mon/Tue/Thu/Fri/Sat,
but batches run only Tuesday and Thursday (`dueRuns`), so a Mon, Fri or Sat morning would be a NEW batch) is built from Tuesday's one-time look behind its own off switch; until then the queue waits.
How many a morning (owner 2026-12-17): the balance. The step runs last and uses only the requests left under
`BATCH_REQUESTS_MAX` 25 after the morning's other steps (Activate for checked-in inactive children first).
