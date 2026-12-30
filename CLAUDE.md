# CLAUDE.md — kvbc-awana (master rules for every app)

This one repo holds the apps for Kennebec Valley Baptist Church's Awana club:

- `lobby/`: signage and the projector screens.
- `worker/`: the sync Worker (Cloudflare). Its routes are described in `worker/src/routes.md`.
- `shared/`: the family's shared modules, data and brand kit, one master copy each. The site serves it at `/lobby/shared/`; the lobby's lint and vitest cover it.
- `journey/`: the Journey room kiosk.
- `classroom/`: the downstairs classroom screen (Cubbies, Sparks Large Group Time, the Sparks lobby).
- `printer/`: KVBC Awana (the Windows app: print server, sound room display, or both), the public site, and the check-in page's source.
- `site/`: the pages that are not an app of their own (Cast, the congregation deck, the tools, Grand Prix, the store) and the site build.

## How to use these rules

This file is short on purpose: it is read at the start of every session. The detail is in `docs/rules/`, one file per part. **Before changing a part, read its file in full**, and for an app start with the one marked "read first". Those rules are the authority: most exist because something broke on a club night, or because the owner decided it (dates and quotes are kept). When you change how a part works, update its file in the same commit. Add to this file only what applies to every app.

| File | Read it before touching |
|---|---|
| `docs/rules/batch-mode.md` | `worker/src/batch.js`, `ttlook.js`, `inactivate.js`, the store's writes, anything that reads or writes TwoTimTwo |
| `docs/rules/security.md` | secrets, sign-in, headers and CSP, `worker/src/keys.js`, `site/privacy/`, any change to what is collected or kept |
| `docs/rules/lobby.md` | anything in `lobby/` (read first) |
| `docs/rules/lobby-privacy.md` | live events, sanitizers, names, the pickup board, tonight's counter |
| `docs/rules/lobby-scene.md` | the lobby scene, overlays, season promos, snow alerts, the flagship slide |
| `docs/rules/brand-kit.md` | `shared/brand/`, colours, fonts, logos in any app |
| `docs/rules/settings-sync.md` | `worker/` (read first), the settings page, shared settings |
| `docs/rules/projector.md` | `lobby/src/presentation/` (/countdown.html) |
| `docs/rules/sound-room.md` | Configure mode, the display role's screens |
| `docs/rules/journey.md` | anything in `journey/` (read first) |
| `docs/rules/journey-lessons.md` | lesson data, video playback, saved lessons, offline |
| `docs/rules/journey-remote.md` | `journey/public/src/sync.js`, `journey/public/remote/` |
| `docs/rules/classroom.md` | anything in `classroom/` |
| `docs/rules/printer.md` | anything in `printer/` (read first), and before every release |
| `docs/rules/printer-app.md` | `printer/electron-app/`, `printer/print-server/` |
| `docs/rules/labels.md` | how a label looks or prints |
| `docs/rules/checkin.md` | /checkin, `phone.html`, print stations, tonight's count, the check-in extension |
| `docs/rules/website.md` | the home page, /help, `printer/reel/` |
| `docs/rules/cast.md` | anything of Cast: `site/cast/`, `worker/src/cast*.js`, `slides.js`, slide editor |
| `docs/rules/presentation.md` | `site/presentation/`, the congregation deck |
| `docs/rules/send-to-tv.md` | sending something to a screen |
| `docs/rules/club-email.md` | `site/tools/email/`, club mail |
| `docs/rules/print-jobs.md` | `scripts/handbook/`, `scripts/letterhead/`, `site/tools/print/`, the downstairs Epson |
| `docs/rules/game-time.md` | the scoreboard, brackets, poster vote |
| `docs/rules/leader-tools.md` | `worker/src/wording.js`, `site/tools/photos/`, the store night |
| `docs/rules/club-nights.md` | the black gap between clubs, `shared/transitionGap.js`, Backwards Night |
| `docs/rules/joy.md` | `shared/joy.js`, anything that moves on a screen for fun: a tossed name, a number turning over, the big paper, the marble, the paint |
| `docs/rules/grand-prix.md` | `site/grandprix/`, `worker/src/grandprix.js` |
| `docs/rules/parked.md` | picking up leftover work |

Long-term plans are in `ROADMAP.md`. Why things are the way they are: each app's `docs/DECISIONS.md`.

## Never break these

- **Children's names**: first names only on screens, sealed end to end, never in plaintext, a log, a URL or browser storage. If something cannot be sealed, send nothing. Every live event passes its allowlist sanitizer. (`lobby-privacy.md`, `printer.md`)
- **A child at the door gets a label** even if the key, the live channel and the network are all broken. (`printer.md`)
- **No test ever prints.** Every print suite loads `print-safety.cjs` first. On the owner's Windows PC do not run `npm test` in `printer/` or any `printer/scripts/test-*.cjs` at all: twice they printed real labels. Let CI run them. (`printer.md`)
- **TwoTimTwo is read only by `worker/src/batch.js`**, and never on a Wednesday or Sunday. (`batch-mode.md`)
- **Photos of a child only on a clear yes**; blank or unknown means no. (`leader-tools.md`)
- **Awana's lessons, marks and videos** have licence limits set by the owner. (`journey.md`, "licensing"; `lobby/TRADEMARKS.md`)
- **`?lowPower=1` means zero animation**, and reduced motion is respected. (`lobby.md`)
- **`journey/public/src/schedule.js` is built**: edit `journey/src/schedule/`. Brand kit and shared copies are generated too: edit `shared/`. (`journey.md`, `brand-kit.md`)
- **A screen never reloads while someone is watching it.** (`lobby.md`, `journey.md`)

## Git

- Push to `main` directly, as the owner's standing rule. Do not create branches or pull requests unless asked.
- Run the app's own checks before committing. Each app's section names them.
- Apps read each other's files. Before pushing, run every app's checks that CI would run for the files you changed: the "What changed" step in `.github/workflows/ci.yml` lists which paths start which jobs. For example, a change to `site/build.mjs` or `site/checkin/` also needs `cd printer && npm test`.
- Make one finding per commit.
- Model names are allowed in commit messages and files.
- Never work in the archived repos (`Print-TwoTimTwo-Labels`, `Awana-Check-in-Display`, `Journey-Display`). All work lands here.

## CI and deploy

- `.github/workflows/ci.yml` runs on every push and pull request, using Node 22. It runs each app's checks.
- The `windows` job (owner 2026-11-15) runs the lobby's, the Worker's and the site's unit tests on a Windows checkout too, and fails if a source file was checked out with CRLF. Root `.gitattributes` keeps every text file LF in every checkout (batch files CRLF). It is not one of the deploy's needs. Reason: 20 tests failed on the owner's Windows PC for weeks with nothing wrong in the apps (CRLF checkouts, and a Linux-only path in the Worker's vitest config).
- The site's browser tests (Cast, the page policies, the Grand Prix layout) run in BOTH the `site` job and the `windows` job, with Chromium installed and `SITE_BROWSER_TESTS=required` (a missing piece fails the job instead of skipping; `site/test/browser.mjs`). The `site` job is one of the deploy's needs, so a Cast TV that goes black or a CSP slip stops the deploy (IP-20261223-03; until 2026-12-23 only the Windows job ran them, and it is not a need). Chromium is cached by the lobby's Playwright version, as in the lobby's browser job. Both jobs install the Worker's packages too: `castReturn.test.mjs` runs the real Worker code, which needs them.
- `scripts/check-mirrors.mjs` confirms that shared files match across apps. The brand kit has one master copy, in `shared/brand/`. Copies are made at build time by `scripts/family-assets.mjs`. Do not edit the copies.
- Deploy runs only on `main`, after all checks pass. It builds the site and publishes it to Cloudflare Pages at awana.kvbchurch.org. It deploys the sync Worker only when the Worker's files changed.
- Every Worker deploy restarts the Durable Object and drops every screen's connection for a moment. That is accepted, so deploy the Worker whenever its changes need to go out.
- No club-evening hold on Worker deploys (owner 2026-11-11: "Get rid of the club evening hold. Builds during the night are okay."; it existed 2026-11-10 to 2026-11-11): a changed Worker deploys on any green run, Wednesday evening included. Still true: the running Worker names its commit (`GET /v1/health/build`, var `BUILD_COMMIT` from `wrangler deploy --var`; routes.md 10.10a), and ci.yml's "Did the Worker change?" compares the Worker's sources with THAT commit, so a change a cancelled or failed run missed is deployed by the next run. To redeploy with no change: run CI by hand with "Redeploy the sync Worker" ticked.
- Journey kiosks reload only when Journey's own files change.
- The release workflow (`printer-release.yml`) builds the KVBC Awana installer (`desktop-release.yml` went with the old sound room app). Its run files (workflow artifacts) are kept one day, then deleted by `clean-artifacts.yml`, whose `installers` job (owner 2026-11-15, after 77 releases had reached 18.5 GB) also keeps only the newest 5 `printer-v*` RELEASES each morning, plus the one the update feed on main names and the last good one named in `site/updates/printer/last-good.txt`: it deletes nothing when it cannot read the feed, and leaves git tags. The update feeds live on our site, not on GitHub's "Latest" releases.
- `brand-catalog-release.yml` is run by hand. It downloads the large catalog PDF to a release. Never add that PDF to the repo.
- Nightly bots commit to `main`. `lobby-update-calendar.yml` and `journey-update-lesson.yml` run each night. `clean-artifacts.yml` deletes old workflow files to save storage.
- `checkin-health.yml` (Wednesdays about 5:12 and 5:47 pm Eastern) and `handbook-print.yml` (tries every half hour noon to 4:30 pm Eastern daily, prints once, only on club nights; "Handbook sheets" below) are scheduled checks/jobs; a failed run emails the owner.
- `checkin-health.yml` is STARTED BY THE WORKER (2026-11-10): GitHub's scheduler ran it 3 to 4 hours late (after club, 2026-10-28 and 2026-11-04), so the Worker's alarm starts it on time at 5:12 pm (`station` false), 5:47 pm and, during check-in, 6:15 pm (`station` true) Eastern on a club day (`worker/src/healthcall.js`: once each a night, storage `health:called` marked BEFORE the dispatch, 3 tries within 15 min, each dispatch given up after 8 s (`DISPATCH_TIMEOUT_MS`, so a slow GitHub never holds the alarm; the print path's dispatch has NO time limit on purpose), needs `PRINT_DISPATCH_TOKEN`; `prints.js DISPATCH_WORKFLOWS` now lists five workflows, `grandprix-jobs.yml` since 2026-12-11). The workflow's own schedule stays as the backup; a scheduled run more than 45 min late only checks the service answers. Never trust a GitHub `schedule:` for anything that must happen at a given time: have the Worker start it. Tests `worker/test/healthcall.test.js`.

## TwoTimTwo: batch mode only (owner 2026-12-12)

- TwoTimTwo's developer (Devon Clark, 2026-12-12) asked for far fewer automated requests and no reporting requests on Sunday and Wednesday nights; Wednesday 2026-12-09 saw 8,152 in an hour, almost all from AwanaReports' report sweep (`AwanaReportsExtract`), retried 4 times during club by a Claude session. The project was paused that day and reopened the same night in batch mode: `TWOTIMTWO_ACCESS = "batch"`, `CLOUD_CHECKIN = "off"`, `PAUSED = "off"` in `worker/wrangler.toml` (`worker/src/index.js servicePaused` and `site/maintenance/` stay for a future pause: `site/maintenance/README.md`). Never set `TWOTIMTWO_ACCESS` to anything but "off" or "batch" without the owner (`worker/test/twotimtwo-off.test.js` pins it).
- AwanaReports (`patrick-simpson/awanareports`): all three workflows DISABLED in GitHub 2026-12-12 (its refresh, the handbook marker that writes to TwoTimTwo, the book-forms probe). Owner to Devon: it stays off until it lives within KVBC Awana's data, at most one completed-sections pull on a Thursday at 2 AM.
- GitHub jobs: `twotimtwo-peek.yml` and `checkin-health.yml` stay disabled (the Worker starts no health check in batch mode, `sync.js` HealthCall `configured`); the calendar and Journey lesson jobs run Tuesdays only.

## Costs: everything stays free

- Every part runs on a free plan: Cloudflare Workers free tier, Durable Objects and D1 free allowances, and GitHub Actions free minutes and storage.
- Any change that needs a paid plan is the wrong change.
- The free allowances (100,000 Worker requests a day, Durable Objects, D1) count for the whole Cloudflare ACCOUNT. The owner's game (`deploy-port-calamity-city.yml`, by hand) deploys to Awana's account with its `CLOUDFLARE_API_TOKEN` on purpose (owner 2026-11-26: "put it back to just share", after weekly review IP-20261125-02): its requests share the same daily allowance.
- Encryption and decryption run in the browser or the app, never in the Worker. The Worker only routes and stores scrambled data.

## Current state

- Live updates: every screen connects to the Worker's live channel. Names are sealed end to end. The old Pusher service is gone.
- The check-in laptop's Chrome extension was retired in KVBC Awana 10.0.0 (2026-10-16) and is back, much smaller, in 12.10.0 (printer section "The check-in extension"). Check-in is awana.kvbchurch.org/checkin; the sync Worker is the one TwoTimTwo client (in batch mode only its Tuesday and Thursday batches read; see "TwoTimTwo: batch mode only" above) and every print station pulls sealed jobs from it. The laptop relay, the `/phone/*` paths and the old passphrase login are deleted. Read `ROADMAP.md#online-check-in` before touching check-in or the print path.
- The one-app plan (`ROADMAP.md#kvbc-awana-one-app`) is released: KVBC Awana (printer 9.x) is the label printer and the sound room display, and the old sound room app (`lobby/desktop`) was retired on 2026-10-16.

## Keeping it simple and safe

- Prefer small, clear changes. Explain each change in plain English.
- Read a file before changing it.
- Use helper agents for simple, low-stakes jobs such as running a check or searching for text. Use Claude Haiku (the fast, low-cost model) for these. Keep harder work with the main model.
- Never store passwords, tokens, or passphrases in files.
- If a check fails, stop and report it. Do not change a test to make it pass.

## Where each section went

Code comments, tests and docs cite sections as `CLAUDE.md "Section name"`. Each keeps its name in its new file:

- `batch-mode.md`: Batch mode: TwoTimTwo twice a week (owner 2026-12-12; ON)
- `security.md`: The keys the service runs on; Security hardening (2026-11-09 review); Security audit (2026-11-29); Privacy policy
- `lobby.md`: App: lobby/ — signage, projector, sync Worker; lobby: Workflow / checks; Zero-animation / `?lowPower=1` (the M rule); Embedding in Journey (host contract); Self-updating pages; lobby: Where things are
- `lobby-privacy.md`: Privacy invariant — DO NOT relax; Tonight counter: the printer's tally is the source of truth
- `lobby-scene.md`: Lobby scene, director, overlays (rebrand stages 4, 4b, 4b-2); Season promos, snow alerts, flagship (signage only; projector and Journey never see them); Soft squish (the jelly motion)
- `brand-kit.md`: Brand kit — `shared/brand/` (2026-27 catalog)
- `settings-sync.md`: Settings panel, shared settings, sync service
- `projector.md`: Projector (`src/presentation/` -> /countdown.html)
- `sound-room.md`: Sound room desktop app (`desktop/`) and Configure mode
- `journey.md`: App: journey/ — Journey kiosk; journey: Purpose; journey: Workflow / checks; Test traps; Invariants: build/update; Invariants: performance / UI; Invariants: schedule / views; Invariants: licensing (owner-only boundary; never move either direction without owner); Invariants: brand kit; Invariants: configure mode (`?configure=1`; `test/configure-mode.test.mjs`); Invariants: embedding the Check-in Display; journey: Where things are
- `journey-lessons.md`: Invariants: lesson data; Invariants: playback / offline (no service worker: Cache API, OPFS + blob URLs only; reboot in total outage = no shell, accepted)
- `journey-remote.md`: Invariants: room sync (`public/src/sync.js`, test `test/sync.test.mjs`); Invariants: phone remote (owner 2026-10-13; `public/remote/`, `src/schedule/28-phone-remote.js`, `public/src/sync.js`; Worker `worker/src/routes.md` 10.9)
- `classroom.md`: App: classroom/ — downstairs classroom screen; classroom: Purpose and schedule; classroom: Checks; classroom: Look; classroom: The black board (owner 2026-10-18); classroom: The Sparks remote (owner 2026-10-18); classroom: Welcomes and privacy (owner 2026-10-17)
- `printer.md`: App: printer/ — KVBC Awana (print server, Windows app), public site; printer: Purpose; Identifiers: brand vs internal (never conflate); printer: Workflow / checks; Releasing the Windows app; Privacy / realtime invariants — DO NOT relax; printer: Where things are
- `printer-app.md`: KVBC Awana (9.0.0): roles, display, setup (`electron-app/`); Print server structure (`print-server/`); Online-only server + settings page (`security.js`, `server/http.js`, `server/config-routes.js`)
- `labels.md`: Labels
- `checkin.md`: Tonight's count (P5: one function); Phone actions (gone in 10.0.0) and the check-in page; Check-in STATION (P2, `ROADMAP.md#online-check-in`; contract `worker/src/routes.md`)
- `website.md`: Public website (root React app: awana.kvbchurch.org `/` and `/help`); The reel (the film, the home page's finale; `reel/`, guide `reel/README.md`)
- `cast.md`: Cast
- `presentation.md`: Presentation
- `send-to-tv.md`: Send to a TV
- `club-email.md`: Club email
- `print-jobs.md`: Handbook sheets; Letterhead
- `game-time.md`: Poster vote tally; Game time scoreboard
- `leader-tools.md`: The writing helper (Cloudflare's free AI); No photos; Awana store night
- `club-nights.md`: Club transitions; Backwards Night
- `joy.md`: The joyful moves (new 2026-12-23, never a section here)
- `grand-prix.md`: Grand Prix sign-up
- `parked.md`: Deferred work (do not start unless the owner asks); Design pass (2026-11-10)

