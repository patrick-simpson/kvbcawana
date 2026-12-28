# The sync service (`worker/`)

One always-on service that every Awana screen talks to, so nothing depends on
the check-in laptop being switched on:

- **One passphrase sets up any screen.** Type it on a lobby TV, the projector
  page, a Journey kiosk or the check-in laptop's printer app, and that screen
  gets the encryption key, the shared settings, the slides, the calendar and
  (for a lobby TV) the "new screen" template.
- **Any signed-in screen can change things for every screen**: shared
  settings, the slide deck, the template, Journey's room settings. Changes
  reach the other screens within seconds over the live channel.
- **"Refresh calendar now" really reads the church calendar**, and the service
  also reads it by itself every six hours.

It is a Cloudflare Worker with one Durable Object. Cloudflare's free plan
covers it many times over.

## Setting it up (about 10 minutes, once)

### 1. Make a free Cloudflare account

1. Go to <https://dash.cloudflare.com/sign-up> and sign up with the church
   email. Pick the **Free** plan if asked. You do not need a domain.
2. In the dashboard, open **Workers & Pages** once. It asks you to choose a
   `workers.dev` subdomain (for example `kvbc-awana`). Pick one and save.
3. Copy your **Account ID**: it is on the right-hand side of **Workers &
   Pages** → **Overview** (a 32-character code).

### 2. Make an API token

1. Top right, your profile → **My Profile** → **API Tokens** →
   **Create Token**.
2. Next to **Edit Cloudflare Workers**, press **Use template**.
3. Under **Account Resources** choose your account; under **Zone Resources**
   choose **All zones** (there are none, which is fine).
4. **Continue to summary** → **Create Token**, and copy the token (it is shown
   only once).

### 3. Put the secrets in GitHub

In this repository on GitHub: **Settings** → **Secrets and variables** →
**Actions** → **New repository secret**, once for each:

| Name | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | the token from step 2 |
| `CLOUDFLARE_ACCOUNT_ID` | the Account ID from step 1 |
| `SYNC_PASSPHRASE` | the church passphrase, for example `kennebec` |

For cloud check-in (`ROADMAP.md#cloud-check-in` at the repo root), three more:

| Name | Value |
| --- | --- |
| `TWOTIMTWO_USERNAME` | the church's dedicated TwoTimTwo check-in user (its email) |
| `TWOTIMTWO_PASSWORD` | that user's password |
| `TWOTIMTWO_HOST` | `kvbchurch.twotimtwo.com` (the default when unset; only a `*.twotimtwo.com` name is accepted) |

A secret added later reaches the Worker only when it is redeployed: **Actions**
→ **CI** → **Run workflow** with **Redeploy the sync Worker** ticked.

### 4. Deploy

**Actions** → **Deploy the sync Worker** → **Run workflow**. It tests the
service, deploys it, sets its secrets, and writes its address into
`shared/sync.json`, which redeploys the site so every screen can find it.

### 5. Sign in the check-in laptop FIRST

Make sure the printer app is 6.21.0 or newer (it updates itself). Open its
dashboard → **Settings** → **Sync service** (it appears once step 4 has
finished), type the passphrase and press **Sign in**. The laptop hands the
service the encryption key it already uses, so screens that were set up
before keep reading names. Then sign in every other screen with the same word
(lobby TV: Settings → Setup → Connect this screen; projector: Display
Settings; Journey: Settings → Sync).

## Changing the passphrase

Settings → Setup → **Change passphrase**, on any signed-in screen. It needs
the current word too. Changing it:

- signs **every** screen out, including the check-in laptop, until someone
  types the new word on it;
- replaces the encryption key, because whoever learned the old word also
  learned the old key.

`SYNC_PASSPHRASE` in GitHub is only used the very first time; after that the
service keeps its own copy, so change the word from Settings, not there.

## Guessing protection

Because the word is short, it is only ever checked by this service, never
anywhere a stranger could copy it and guess offline:

- 5 wrong tries from one address (an IPv6 address counts by its /64) lock that
  address out for 15 minutes;
- 30 wrong tries in an hour, from at least 10 different addresses, pause new
  sign-ins for an hour (so one person cannot lock everyone out);
- a try is counted the moment it arrives, so many sent at once from one address
  get no more tries than one at a time (and at most 20 are checked at once).

A screen already signed in is never affected; a lock only delays setting up a
new one. A sign-in that goes unused for 120 days ends (a screen or computer left
off that long asks for the passphrase again); one in use never does.

## What it stores

The passphrase as a salted hash (never the word), the session-signing secret,
the encryption key, the shared settings, the published slide deck, the screen
template, Journey's room settings, and the church calendar. No names of
children in the clear, ever: the laptop's check-in frames pass through sealed, and the
cloud check-in watcher (below) reads TwoTimTwo's report in memory and keeps
only counts, plus last read's clubber ids sealed under a key derived from the
TwoTimTwo password secret. The TwoTimTwo password and its session cookie are
never stored. Exceptions, each sealed under that same key and purged on
schedule (`src/routes.md` sections 5 and 8): tonight's first names for the
pickup list (`tonight:book`), who brought a friend (3 days), and, so a restart
does not leave the check-in page waiting, tonight's check-in page roster
(`desk:page`: clubber ids, full names, clubs, checked-in marks), deleted when
the watch window closes. The trends back-fill (below) keeps counts only: D1
`night_summary_import` and `trends:import` (seasons, times, fixed codes).
The stations' roster and completed books (below) rest SEALED TO THE PRINT
STATIONS' KEYS only (`station:roster`, `station:books`: the Worker cannot open
them after the seal; allergies are in the roster's Notes), award slips waiting
for their seal sit under the state key for the night (`feeds:slips`), and the
slips already queued are HMAC tags (`awards:slipped`).

## The stations' roster, completed books and award slips (`src/stationfeeds.js`, owner 2026-10-16)

What the laptop's Chrome extension fed its print server besides check-ins, now
read by the Worker from its alarm on the same one read clock (`src/routes.md`
sections 4 and 7):

- **The roster** (`/clubber/csv`, every label's allergies, birthday, group and
  photo consent): read about hourly in the watch window, once a day outside it,
  and at once when a station asks with no copy. The household's addresses,
  phones, emails and payments are left out; the rest is sealed to every
  registered station (one station per alarm tick, the free plan's CPU) and served
  by `GET /v1/station/roster`, which the print role's bundle sync
  (`printer/print-server/job-puller.js createBundleSync`) feeds to its
  `/update-csv`. A cut download, a page or a sign-in form keeps the last good copy.
- **Completed books** (`/report/completed_books`, clubs 2-6, the last 21 days):
  every 10 minutes in club hours, one club per free slot, one sealed bundle,
  `GET /v1/station/books` -> the print server's `/feed/completed-books` (the
  trophy band).
- **The meeting report** (`/meeting/report?output=csv`): every 5 minutes in club
  hours; its books and awards counts go into the Worker's own `tonight` frame,
  and each award slip becomes one sealed `/print-award` job, once per child and
  award a night.
- **The hand-over**: a station reports its app version with its heartbeat. The
  roster and books are served only to a station on KVBC Awana 10.0.0 or newer
  (an older one, which still has the extension, is answered 404 as before), and
  award slips print from the Worker only once no station is older (meanwhile
  each slip is only marked, so an update in the middle of a club night never
  prints one twice).

Check-outs made by hand on TwoTimTwo's Checkout page are the youth check-out's
(`src/ymcheckout.js`, which already reads that page every minute from 7:15 pm):
a child gone between two genuinely read pages leaves tonight's count.
`GET /v1/cloud/status` shows all of it as counts and times (`stationFeeds`,
`ymCheckout.leftPage`).

## The letterhead page's print buttons (`src/prints.js`, `src/routes.md` 10.16)

awana.kvbchurch.org/tools/print/ can send a PDF (any number of copies) or
today's handbook sheets to the downstairs Epson. Printing is a GitHub Actions job,
so the Worker needs a GitHub token that may start this repo's jobs and nothing else:

1. GitHub → your picture → Settings → Developer settings → Personal access tokens →
   **Fine-grained tokens** → Generate new token.
2. Name it "KVBC Awana print buttons". Expiration: up to a year (put a reminder on
   the calendar to replace it).
3. Repository access: **Only select repositories** → `patrick-simpson/kvbcawana`.
4. Permissions → Repository permissions → **Actions: Read and write**. Nothing else.
5. Generate, copy it, then in this repo: Settings → Secrets and variables → Actions →
   New repository secret, name `PRINT_DISPATCH_TOKEN`, paste it, save.
6. The next Worker deploy sends it to the Worker (ci.yml "Set the Worker's secrets").
   Until then the page says printing is not set up yet.

When it expires, the page says GitHub refused the token: make a new one the same way.

The Worker starts only five workflow files with it (`letterhead-print.yml`,
`handbook-print.yml`, `cast-convert.yml`, `checkin-health.yml`, the Wednesday
health check it starts on time, and `grandprix-jobs.yml`, the Grand Prix race
sheets below); any other is refused.

Optional, separate machine tokens: the print job reads and deletes the uploaded PDF,
and Cast's PowerPoint job reads its upload and sends the slides back, with
`HANDBOOK_TOKEN` today. Two optional Worker secrets split them: `PRINT_FETCH_TOKEN`
(the PDF routes) and `CAST_CONVERT_TOKEN` (the converter's routes). When one is set,
ONLY it works on its routes; when it is not, `HANDBOOK_TOKEN` does, as before. To
use one, add a GitHub secret of that name: ci.yml's "Set the Worker's secrets" pushes
it to the Worker, and its workflow (`letterhead-print.yml` for `PRINT_FETCH_TOKEN`,
`cast-convert.yml` for `CAST_CONVERT_TOKEN`) sends it instead of `HANDBOOK_TOKEN`
from then on. ci.yml pushes secrets only on a run that deploys the Worker (its
files changed, or "Redeploy the sync Worker" ticked), so run that before the next
print or PowerPoint job: until the Worker has it, that job is refused 401.

## Grand Prix "This wasn't me" alerts (`src/gpnotme.js`, `src/routes.md` 10.35)

When a family taps "This wasn't me" in their Grand Prix confirmation, an alert goes to the Awana mailbox. To get a copy at your own address too:

1. On GitHub, open the repository's Settings, then Secrets and variables, then Actions.
2. New repository secret, name `GP_ALERT_TO`, value your email address, save.
3. The next deploy pushes it to the Worker (ci.yml "Set the Worker's secrets"). To push it now, run CI by hand with "Redeploy the sync Worker" ticked.

The CANCEL CAR sheet uses the same print token as the race sheets (below).

## Grand Prix race sheets: the printer, Drive and the spreadsheet (`src/gpjobs.js`, `src/routes.md` 10.33)

After each new Grand Prix sign-up, one stack prints downstairs (a cover, then a race
sheet per racer), each racer's sheet is saved in a "Grand Prix 2027 race sheets"
Drive folder, and each racer gets a row in a "Grand Prix 2027 car numbers"
spreadsheet (tab "Racers"). Racers added to a sign-up later get their own small stack: a
cover and only their sheets. The job saves them AS YOU (your Google account), with one
narrow permission: it can only see and change the files it made itself, never the
rest of your Drive. It makes the folder and the spreadsheet on its first run, in your
"Awana" folder (`scripts/grandprix/config.json`). Owner setup, once (about 15 minutes):

1. **Check the print token.** It is the same `PRINT_DISPATCH_TOKEN` as the print
   buttons above. If the Print tool prints, it is set. Without it, sign-ups still work;
   nothing prints and the leaders' card says "Print: not set up".
2. **Make a Google Cloud project** (free): go to console.cloud.google.com, signed in
   with the Google account that owns the Awana folder, and make a project named
   "KVBC Grand Prix".
3. **Turn on two APIs:** APIs & Services → Library: **Google Drive API** → Enable,
   then **Google Sheets API** → Enable.
4. **Set up the sign-in screen** (APIs & Services → OAuth consent screen, also called
   Google Auth Platform):
   - App name "KVBC Grand Prix sheets", your email as the support and contact email.
   - Audience: **External**.
   - Data access → Add or remove scopes → tick `.../auth/drive.file` ("See, edit,
     create, and delete only the specific Google Drive files you use with this app").
     Save. Nothing else.
   - Audience → **Publish app** (status "In production"). Do not skip this: while it
     says "Testing", Google stops the token after 7 days. This permission needs no
     review by Google.
5. **Make the client:** Clients (or Credentials → Create credentials → OAuth client
   ID) → Application type **Desktop app**, name "Grand Prix job" → Create →
   **Download JSON**.
6. **Get the token on the laptop:** open a terminal in this repo's folder and run
   `node scripts/grandprix/google-auth.mjs "C:\Users\User\Downloads\client_secret_XXXX.json"`
   (the file you just downloaded). Your browser opens Google's page. Sign in with the
   same account. Google may say it "hasn't verified this app": it is your own app, so
   choose Advanced → Go to KVBC Grand Prix sheets. Allow it. The terminal then prints
   three lines. Nothing is saved on the computer.
7. **Add the three secrets.** In this repo: Settings → Secrets and variables → Actions
   → New repository secret, three times: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
   `GOOGLE_REFRESH_TOKEN`, each with the value printed beside its name. Then delete
   the downloaded JSON file and close the terminal.
8. **After the first sign-up**, look in the Awana folder for "Grand Prix 2027 race
   sheets" and "Grand Prix 2027 car numbers". If Google would not let the app add to the
   Awana folder they are in My Drive instead: drag them into Awana; they keep working
   there. A folder or sheet with the same name made by hand earlier is not used.

If the token stops working (you removed the app at myaccount.google.com → Security →
Third-party access, or it went unused for 6 months), the job's log says so and the card
shows "Drive failed": run step 6 again and replace `GOOGLE_REFRESH_TOKEN`. Without the
three secrets the job prints and skips Drive and the spreadsheet with one line in its
log. The print uses the handbook's Gmail secrets. Racers picked from the family on file
have their sheets emailed by the Worker (the club email's Microsoft app) to the
family's address on file only.

## Club email (`src/clubmail.js`, `src/routes.md` 10.19)

awana.kvbchurch.org/tools/email/ lets each director email the parents of their own club
from the Awana mailbox. It needs four GitHub secrets (Settings, Secrets and variables,
Actions); the next green run on `main` hands them to the Worker. Without the first three
the page says sending is not set up.

A Microsoft 365 admin of the church does this once:

1. Microsoft Entra admin center, App registrations, New registration. Name "KVBC Awana
   club email", single tenant, no redirect address.
2. API permissions, Add, Microsoft Graph, **Application** permissions: `Mail.Send` and
   `Mail.ReadWrite`. Then "Grant admin consent".
3. Limit the app to the ONE mailbox. Until this is done the app can read and send as
   every mailbox in the church. In Exchange Online PowerShell (the mailbox must be in a
   mail-enabled security group, here `AwanaMailApp`):
   `New-ApplicationAccessPolicy -AppId <client id> -PolicyScopeGroupId AwanaMailApp -AccessRight RestrictAccess -Description "Awana club email: awana@ only"`,
   then check with `Test-ApplicationAccessPolicy -Identity <another mailbox> -AppId <client id>`
   (it must say Denied).
4. Certificates and secrets, New client secret. Note the day it ends: sending stops that
   day until a new secret is saved here. Put that day in `MS_SECRET_ENDS` in
   `wrangler.toml` `[vars]` (`"2028-11-12"` now): from 30 days before it, the Worker mails
   awana@ once a week and the owner sees a notice on the page.

| GitHub secret | What it is |
|---|---|
| `MS_TENANT_ID` | the app's Directory (tenant) ID |
| `MS_CLIENT_ID` | the app's Application (client) ID |
| `MS_CLIENT_SECRET` | the client secret's Value |
| `MAIL_OWNER_CODE` | the owner's own code, 12 characters or more, made up by the owner. With the church passphrase it opens the Directors card; nobody else needs it |

The mailbox is awana@kvbchurch.org (`MAIL_FROM` in `wrangler.toml` `[vars]` changes it).
A club may send from a mailbox of its own: `MAIL_FROM_CLUBS` in `[vars]`
(`"puggles=puggles@kvbchurch.org, ..., journey=journey@kvbchurch.org"`; Puggles since
2026-11-13, every club since 2026-11-14: cubbies@, sparks@, tnt@ for T&T, trek@, journey@). Such a mailbox must be a
member of `AwanaMailApp` too (`Add-DistributionGroupMember AwanaMailApp -Member <address>`),
or Microsoft refuses that club's sends. For parents' replies to go to the club's address,
add the club's director on the page with that address as theirs.
"Microsoft refused" on the page means the secret ended or the permission was taken away.

## The ESV for Scripture (`src/scripture.js`, `src/routes.md` 10.24)

The Scripture choice (Cast and the Sparks remote) offers KJV (the default), ESV, BSB, WEB
and ASV. Only the ESV needs setting up; without it the pages say "The ESV is not set up yet."

1. Go to https://api.esv.org/account/create-application/ and sign in (or make a free
   Crossway account). Crossway asks you to agree to their statement of faith and terms.
2. Create an application: name it "KVBC Awana", describe it as "Scripture on the church's
   TV screens during Awana club (non-commercial)", and the website as https://awana.kvbchurch.org.
3. Copy the key it gives you (a long string of letters and numbers).
4. In GitHub: the repository, Settings, Secrets and variables, Actions, New repository
   secret. Name: `ESV_API_KEY`. Value: the key. Save.
5. The next deploy hands it to the Worker (ci.yml "Set the Worker's secrets"). To do it now:
   Actions, CI, Run workflow, tick "Redeploy the sync Worker".

/settings, Tonight, "Keys the service runs on" then lists "ESV text (Scripture)".

## Developing

```sh
cd worker
npm ci
npm run lint && npm test     # its own tools (worker/ left lobby/ on 2026-10-16)
npx wrangler dev             # a local copy on :8787
```

For `wrangler dev`, put `INITIAL_PASSPHRASE=kennebec` in
`worker/.dev.vars` (git-ignored).

## The API

All JSON. Every route but the first three needs `Authorization: Bearer
<session>` from a login.

| Route | |
| --- | --- |
| `GET /v1/health` | `{ok: true}` |
| `POST /v1/login` `{passphrase, seedKey?}` | `{session, displayKey, state}`; 401 `{reason: 'wrong', triesLeft}`; 429 `{retryAfterSec}` |
| `GET /v1/calendar` | the calendar feed (`calendar-feed.json`'s shape, plus `checkedAt`) |
| `GET /v1/state` | `{settings, slides, template, journey, calendar, kid}` |
| `PUT /v1/settings` `{settings}` | `{rev, publishedAt, keyCount, broadcast}`; seals a `settings` frame (contract v6) |
| `PUT /v1/slides` `{slides}` | `{deckRev, publishedAt, slideCount, droppedCount, broadcast}`; seals `slides` chunks (contract v5) |
| `PUT /v1/template` `{config}` | `{savedAt, config}` |
| `GET /v1/journey` | `{journey: {savedAt, settings} \| null}` (the room document alone; `src/routes.md` 10.8) |
| `PUT /v1/journey` `{settings}` | `{savedAt, settings}` |
| `POST /v1/calendar/refresh` | `{changed, generatedAt, checkedAt, clubCount, eventCount}`; 502 `{error}` keeps the last good copy |
| `POST /v1/passphrase` `{current, next, rotateKey?}` | `{session, displayKey, rotatedKey}` |

| `GET /v1/cloud/status` | the cloud check-in watcher: `{mode, configured, windowOpen, readIntervalSec, watchIntervalSec, budget: {intervalMs, interactiveWaitMs, readyInMs, reportReservedInMs, taken, refused, reportBumps, displaced}, deskPage: {held, readAt}, families: {held, readAt, waiting, lookedFor, catchUps}, checkedIn, byClub, tonight, lastError, checkinPage, log, ...}`, counts and fixed codes only |
| `GET /v1/history/import-status` | the trends back-fill: `{state, seasons: [{season, nights, importedAt}], oldestSeason, lastRunAt, nextDueAt, lastError, ...}`, fixed codes only (`src/routes.md` section 3) |
| `POST /v1/cloud/read-now` | one report read now, on any day (a rehearsal), never within 5 s of any read: `{ok, verdict?, error?, throttled?, status}` |

Changes to the template, Journey's settings and the calendar ring a plaintext
doorbell, `changed` `{what, at}` on the live channel; it carries
no content, and a screen that hears it fetches from here.

### Screens (`src/screens.js`, ROADMAP.md#settings-page phase 2)

Every lobby TV, projector, Journey kiosk and KVBC Awana computer registers here under an id it made
once and keeps in its own storage, so awana.kvbchurch.org/settings can list
them and change each one's OWN settings (its chime, motion, what plays behind
the names; never a shared setting, panic mode or a secret: the
allowlist is `SCREEN_SPECS` in `src/lib/syncSpecs.js`, which the screens
apply too). At most 40 screens; a full registry makes room only by forgetting
one silent for a month.

| Route | |
| --- | --- |
| `POST /v1/screens/hello` `{id, kind, name?, pendingRoleChange?, status?}` | `{screen, settings}`; adds a new screen (a known one keeps its name), moves `lastSeen`; its `status` (a Journey kiosk's saved lessons, a computer's app version and update, a TV's or projector's page build; one shape per kind, `src/routes.md` 10.7) is kept and listed; a `computer` (KVBC Awana) holding a print-off until its last label prints sends `pendingRoleChange` (its allowlist), kept until a hello without one |
| `GET /v1/screens` | `{screens: [{id, kind, name, createdAt, lastSeen, online, live, pendingRoleChange?, status?}], max}`; online = seen in the last 3 minutes or on the live channel |
| `POST /v1/screens/now` `{id, now?}` | a Journey kiosk's phone-remote poll: `{actions, watch, hello}`; memory only, nothing stored (`src/routes.md` 10.9) |
| `GET /v1/screens/<id>/settings` | `{screen, settings: {savedAt, settings} \| null}` |
| `PUT /v1/screens/<id>/settings` `{settings}` | `{savedAt, settings, dropped}`; the whole layer, through the kind's allowlist |
| `PUT /v1/screens/<id>/name` `{name}` | `{screen}` |
| `POST /v1/screens/<id>/action` `{action, data?}` | `{ok, delivered}`; lobby: `preview-checkin`, `reset-tally`, `board-demo`; projector: `select`, `resume`, and the opening-ceremony remote's `slide-next`, `slide-prev`, `backup` `{what: us-flag|awana-flag|verse}`, `backup-end`, and `slide-go` `{index: 0..49}` (the gym projector announcing its slide to the lobby's mirror); journey: `start-downloads`, `pause-downloads`, `resume-downloads`, `stop-downloads`, `delete-downloads`, QUEUED (`{ok, delivered: false, queued: true}`, at most 5, 10 min) and handed over once in the kiosk's next hello answer (`actions`; `src/routes.md` 10.8) |
| `DELETE /v1/screens/<id>` | `{forgotten}`; a screen still running comes back at its next hello |

A settings change, a rename and an action ring the live channel only (never
replayed to a screen that connects later): `changed` `{what:
'screen', id, at}` or `{what: 'screen-action', id, action, data?, at}`. A
screen's live socket carries its id (`/v1/live?session=…&screen=<id>`), which
is how the list knows it is on the channel.

### The settings page's own routes (`src/routes.md` section 10)

| Route | |
| --- | --- |
| `GET` / `PUT /v1/switches` | the runtime switches (`src/switches.js`): `wrangler.toml [vars]` are the defaults, a stored value overrides one; `SWITCHES_STORED = "off"` is the deploy kill |
| `GET` / `PUT /v1/church/settings` | the laptop's church-wide printing settings and the remembered leaders (`src/church.js`, allowlist `shared/churchSettings.js`): seeded once by a print station, edited with `baseRev` |
| `GET` / `POST` / `DELETE /v1/notice` | a notice to every screen for 5 min to 4 h, and "Take it down" (`src/notice.js`) |
| `GET /v1/changes`, `POST /v1/changes/<seq>/undo` | the last 200 changes, who made them (`X-Device`, `X-Device-Name`) and Undo (`src/changes.js`) |
| `GET /v1/tonight/overview` | mission control's one poll: counts, codes, times and station names only (`src/overview.js`) |

## Cloud check-in: the report watcher (phase 1, shadow)

`src/twotimtwo.js` (the client and parsers) and `src/watcher.js` (the
watcher), ROADMAP.md#cloud-check-in pieces 1 and 2. With `CLOUD_CHECKIN = "shadow"`
(`wrangler.toml`) and the three `TWOTIMTWO_*` secrets set, a Durable Object
alarm reads `/clubber/checkin_report?date=<today>` every 30 seconds on club
nights from 4:30 to 9:00 pm Eastern (the printer's `clubNights`, an hour
either side) and sleeps the rest of the week. It **publishes nothing**: it
logs the tally it would publish and what it would print
(`npx wrangler tail`, lines starting `[cloud] shadow:`) and keeps the status
above. TwoTimTwo's terms (2026-10-11): an automated user, ONE read every 5
seconds with every read combined. The Worker keeps to exactly that
(`READ_INTERVAL_MS = 5000` in `src/readbudget.js`; it was 15 s from 2026-10-12
only while the laptop's extension tab still read, which is retired), so the
watcher never reads within 5 s of any read the session made ("read now" and the
pages' reads included). Putting every read on one clock is
ROADMAP.md#online-check-in P1; how the slots are shared is routes.md section 7.

Safety: a report with fewer children than its own `Count:` footers is partial
and changes nothing; a read that would drop more than half the room is
refused; a refused sign-in waits 5, then 15, then 60 minutes; every request is
https to the one TwoTimTwo host and a redirect anywhere else is refused.

## Trends back-fill (`src/trendsimport.js`, owner 2026-10-13)

So the History section's trends reach back before the desk, the Worker reads
TwoTimTwo's Attendance Summary (`/report/attendance_summary?year_start=<year>&output=csv`:
a count per club per meeting, no names) by itself: the current season first,
then one season further back per read until a season has no meetings (20 at
most), and the current season once more after every club night's window
closes (late paper sheets). It runs from the watcher's alarm only outside the
watch window, at the lowest priority on the one read clock, and only with the
`TWOTIMTWO_*` secrets, cloud check-in not off and `HISTORY_DB` bound. A report
that does not read exactly as expected stores nothing (tried again daily, 3
times; a refused current season does not hold up the walk back meanwhile). Counts go to D1 `night_summary_import` (migration 0003); the trends'
summary answers the desk's live line where one exists, else the imported one,
so nothing is counted twice. `GET /v1/history/import-status` says how far it
got; `src/routes.md` section 3 has the details.

### Journey phone remote (`src/journeyRemote.js`, `src/routes.md` 10.9)

`POST /v1/journey/remote` `{action, data?}` sends one press to every Journey kiosk; `GET /v1/journey/remote/state` lists what each kiosk shows and how many are online. Both need a session. Held in memory only (presses 20 s, reports until replaced), never written to storage; the kiosk list is kept in memory too (refreshed when the screen registry is written), so the phone's 1.5 s polls read nothing from storage.
