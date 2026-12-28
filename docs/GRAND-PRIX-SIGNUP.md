# Grand Prix sign-up (owner 2026-12-11)

Owner: "a production quality public facing web page that would let parents sign up for the Grand Prix ... mobile first optimized, super satisfying and quick and easy to use while being secure and not releasing any private information to people who shouldn't have it."

Owner's answers: anyone may sign up (clubbers, visiting friends, students and adults; a parent can add themselves as a racer). No public list of names, ever. Per family: one or more racers (first name, last name, age; the age sets the league), one parent (name and email; no phone number, owner 2026-12-11: "we shouldn't collect phone numbers. That's not needed."; the email may be left empty when a matched family's email on file gets the confirmation), and a "Coming to build day" tick. Afterwards the page shows "You're in!" with each racer's car number and one short list of dates (owner 2026-12-27: the page was "too wordy" and "after they've registered it feels like there's way too much text"), and the church's awana@ mailbox (the club email's Microsoft Graph app) sends an email with the private change link and a calendar file. That email never names a child. For a family matched by the sibling suggestions a second one goes to the addresses on the club's own record, and names the children in full.

The page: awana.kvbchurch.org/grandprix/ (`site/grandprix/`; `/grand-prix` redirects there; on /links). Leaders: /settings → History → "Grand Prix". Worker: `worker/src/grandprix.js`, routes.md 10.30. Rules: `shared/grandPrix.js` (pure, no imports: the season, leagues, deadline, limits, the calendar file, the email). Crypto: `shared/grandPrixCrypto.js` (on `shared/cloud-crypto.js`).

## The 2027 season (editable by leaders in /settings)

| | |
|---|---|
| Build day | Sat 2027-02-27, 2-4 PM, fellowship hall (owner 2026-12-27: moved from Sat 2027-03-06). |
| Car check-in | Wed 2027-03-17 during club (pre-qualify: leave the car at club; Mr. Brian makes sure it is good to go; parents may watch about 6:30-7:00 PM), or family race day by 1 PM |
| Family race day | Sat 2027-03-20, 2 PM sharp; cars checked in 10 minutes before |
| Leagues | One form, the league from the age (owner 2026-12-11): Junior 2-7 (Puggles to Sparks), Senior 8-13 (T&T and Trek), Adult League 14 and up (Journey and adults). The cut-offs are settings leaders can change. |
| Cost | Free for kids and students, Journey included. Racers 19 and up (`season.feeAge`) pay $5, paid at the check-in desk any Wednesday night before the race. No payments on family race day. |
| Sign-ups close | At the end of build day: Sat 2027-02-27, 4 PM Eastern (owner 2026-12-11; moved with build day from March 6, owner 2026-12-27); `season.closes {date, at}`. The lobby promo's QR uses the same `closesAt`. |

## Who sees what

| | Parent's browser | Leaders (/settings, passphrase typed) | The Worker | Microsoft (awana@) | Anyone else |
|---|---|---|---|---|---|
| Child's first/last name, league | yes (own; a brother or sister picked from the family on file only as a mask) | yes | not from the form. For a family on file: opened from the sealed index for a match, the confirmation, the print job and the reminders, never kept in plain or logged | NO in an email to an address a parent typed. YES in the ones to the family's addresses on file (the confirmation, the reminders, "This wasn't me") and the "This wasn't me" alert to the leaders | whoever reads the Awana mailbox: it gets a blind copy of every Grand Prix email, those names too (owner 2026-12-27) |
| Parent's name | yes (own) | yes | NO, but for one picked from the family on file, as a child's above | only a parent who races, in the confirmation and the reminders to the addresses on file | NO |
| Parent's email | yes (own; the ones on file only as masks) | yes | only in the one create/edit request, to send the email; never logged. The one exception: it is kept SEALED until the family's last reminder goes, and the ones on file until race day starts (below) | yes (the recipient) | NO |
| Car numbers, leagues, build-day tick, which racers pay the $5 (yes or no each) | yes | yes | yes (it assigns the numbers) | in the email | NO (no list is served without a session) |
| The private change link (id, token, key) | yes | whoever reads the Awana mailbox (the blind copy, owner 2026-12-27) | only in the create/edit request, to put it in the email; stores SHA-256(token) only | the email and its blind copy to awana@kvbchurch.org (not kept in Sent Items) | NO |
| Counts (racers per league, build-day ticks) | | yes | yes | | the public page shows only open / closed / full |

## Two sealed copies, both made in the parent's browser

**(a) The leaders' copy.** ECIES to the Grand Prix key's PUBLIC half: a fresh ephemeral P-256 key per seal, ECDH, HKDF-SHA256 (salt = epk || SHA-256(gpPub), info `kvbc-gp-leaders-v1`), AES-256-GCM with a random 96-bit IV, AAD `gpl1:` || signupId || kid || epk. The plaintext `{v, racers: [{first, last, age}], parent: {name, email}, build}` (a record made before 2026-12-11 may also hold `parent.phone`; the leaders' card no longer shows it) is padded to `GP_PAD` (24 KiB; 4096 bytes until 2026-12-11, those still open), so every sign-up is the same size whatever it holds. `grandPrixCrypto.js sealForLeaders` / `openAsLeaders`.

**The Grand Prix key.** ECDH P-256, made by a signed-in leader in /settings ("Set up Grand Prix sign-ups"), the first time. Its public half is published by the Worker (`GET /v1/grandprix`). Its PRIVATE half is never stored in plain anywhere: it is sealed to the church's HISTORY key (`cloud-crypto.js sealDocument`, the audited `doc1:` suite, kind `grandprix-key`), which is itself wrapped under the passphrase (routes.md section 2). So:

- only a browser that typed the passphrase can open the history key, and so the Grand Prix key, and so the sign-ups;
- a passphrase change re-wraps the history key (`rewrapHistoryKey`, one atomic put) and the Grand Prix key stays readable with no extra step (test-pinned: `shared/grandPrixCrypto.test.js`);
- the setup proves itself before it is sent: the leader's browser opens the sealed key with the history ring and checks it matches the public half (`keyMatches`); first writer wins (409 for a second key), as `PUT /v1/history/key`.

**(b) The parent's copy.** AES-256-GCM with a fresh random 32-byte key K that lives ONLY in the private link's fragment, AAD `gpp1:` || signupId, padded to `GP_PAD`. The link is `https://awana.kvbchurch.org/grandprix/#edit=<id>.<token>.<K>` (id 22, token 43, K 43 base64url characters). A browser never sends a fragment to a server. The Worker keeps SHA-256(token) and compares in constant time.

**The one exception, said plainly.** The email carries the link, and the Worker sends the email. So the link (with K) and the email address reach the Worker inside the create (and edit) request, are used once in memory to build the message, and are NEVER stored, logged or answered. The message is sent with `saveToSentItems: false`; the one copy kept is the blind copy every Grand Prix email sends to awana@kvbchurch.org (owner 2026-12-27, `worker/src/gpbcc.js`). Someone who controls the Worker's code could keep them; someone who controls the Worker's code could also serve the page a different script, so this adds no new kind of trust.

## What the Worker stores (Durable Object storage)

- `gp:key` `{pub, kid, sealed, at, by}`: the public half and the sealed private half.
- `gp:season` `{rev, ...season, open, at, by}`: the dates, leagues, deadline, and the leaders' open/close switch. Written the first time a leader saves the dates OR taps Pause or Open sign-ups, and from then on its dates win over `GP_SEASON_DEFAULT`: a date moved in the code after that must be typed in /settings too.
- `gp:list:<season>` `{next, list: [{id, tokenHash, cars: [{n, league, fee}], build, at, changedAt, mails, mailed?, cancelled?}]}`: the plain bookkeeping (`mailed`: how the last email went, one word, never an address). `next` only ever goes up: a car number is never reused, a cancelled sign-up keeps its numbers retired.
- `gp:s:<id>` `{leaders, parent}`: the two sealed copies (ciphertext only). Deleted on cancel.

Deleted for real: a cancel deletes `gp:s:<id>`; "Clear this season" (leaders, `POST /v1/grandprix/clear`, typing the season) and the cron `GP_PURGE_DAYS` (60) days after race day delete every `gp:s:*` and empty the list (only `next` is kept, so a number is never reused).

- `gpreminder:*`: every sign-up's addresses for the reminders, SEALED under a Worker-only key, until its last reminder goes, the ones on file until race day starts (the one exception, below).

Nothing else. No name, age, phone or address in plain in any form; no email in plain; no token; no IP. Tests assert that every stored value holds none of the test's names, emails or phone numbers.

## Routes (routes.md 10.30)

Public (no session; `X-GP-Token: <token>` for one's own sign-up):

- `GET /v1/grandprix`: the season's public facts (dates, leagues, deadline), `open`, `why` (`not-set-up`, `closed`, `deadline`, `full`), the Grand Prix public key and kid. No counts beyond `full`.
- `POST /v1/grandprix/signups` `{id, token, racers: [{league, fee}], build, leaders, parent, mail: {email, key}, website}` → `{id, cars: [n...], mailed}`.
- `GET /v1/grandprix/signups/:id` (token) → `{cars, build, parent, at, changedAt, mailed, onFile, open}` (`mailed`: how the last email went, null while it is on its way; `onFile`: the family's addresses on file that a change is emailed to, masked).
- `PUT /v1/grandprix/signups/:id` (token) `{racers: [{car | null, league, fee}], build, leaders, parent, mail?}` → `{cars, mailed, to}` (`to`: the addresses on file it was emailed to, masked); a racer kept names its car, a new one is `null` and gets the next number; a racer left out is removed (its number retired).
- `DELETE /v1/grandprix/signups/:id` (token) → `{ok}`: both sealed copies deleted, the numbers retired.

Leaders (session): `GET /v1/grandprix/admin` (counts, every sign-up's leaders' copy, the key, whether the email is set up), `PUT /v1/grandprix/season`, `PUT /v1/grandprix/key`, `POST /v1/grandprix/clear {season}`.

## Limits (every one a named constant in `shared/grandPrix.js` or `worker/src/grandprix.js`, each tested)

- `GP_RACERS_PER_SIGNUP` 40 racers a sign-up (owner 2026-12-11; was 6); `GP_RACERS_MAX` 400 racers a season (then `full`).
- `GP_CREATES_PER_NET_HOUR` 6 and `GP_CREATES_PER_NET_DAY` 20 new sign-ups a network (`netOf`: IPv4 as is, IPv6 by /64; a church Wi-Fi with many families fits); `GP_CREATES_PER_HOUR` 120 from everywhere.
- `GP_WRONG_TOKEN_MAX` 20 wrong tokens a network in `GP_WRONG_WINDOW_MS` 10 min → 429 for that network; `GP_EDITS_PER_SIGNUP_HOUR` 30 edits.
- `GP_MAILS_PER_SIGNUP` 4 emails per sign-up (create plus three edits; a change counts once although it goes to the address typed and to the ones on file): no address gets more than that.
- Body cap `GP_BODY_MAX` 96 KiB at the edge (two copies of `GP_PAD` 24 KiB each, base64) (`worker/src/index.js BODY_CAPS`); every field shape-checked (ids, base64 lengths exactly the padded size).
- A honeypot field (`website`, hidden, `autocomplete=off`, `tabindex=-1`): filled = refused, nothing stored.
- Closed after the deadline (`season.closes` at the church, America/New_York, computed with `Intl`; the end of build day by default), or when leaders close it, or before the key exists. After the close a parent may still change names and contact or cancel, but not add a racer.
- The page: CSP `script-src 'self'` (no inline script, no third party), `connect-src 'self'`, fonts self-hosted from the brand kit, no cookies, `Referrer-Policy: no-referrer`.

## On the device

After a sign-up the private link is saved on that phone (localStorage `awanaGrandPrixLink.v1`, owner 2026-12-11: no choice to tick), so the page can say "You're signed up." with "Change my sign-up" there next time. "Forget it on this phone" (the change view) removes it. The finish screen shows the link itself only when no email went out. Nothing else is kept, and no cookie is set.

## The email

From awana@ (`clubMail.from()`), through `clubMail.graph` (the club email's app and secret; `clubMail.configured()` false = no email, the page says it couldn't send one and shows the link to save). Subject "You're signed up for the Awana Grand Prix". Body: how many racers, the car numbers and leagues (and, only with a racer who pays, one line with the fee and when to pay), the finish screen's list (`nextSteps`: car kit, build day only when ticked, car check-in, family race day), the private link, until when racers can be added, and "please don't forward this email". Nothing to print or download: the leaders print the race sheets and hand each family theirs (owner 2026-12-27). To an address a parent typed: never a child's name and never the parent's name. The confirmation to the addresses on file (`gplookup.js`) has one line more, "Signed up: <the children's full names>.", and the "This wasn't me" button; the blind copy in the Awana mailbox has them too. Attached: `grand-prix-2027.ics` (car check-in and family race day; build day too if ticked; `shared/grandPrix.js icsFor`).

A change sends the same email under "Your Grand Prix sign-up was changed", to the address typed and to everyone on the family's record, each address once (owner 2026-12-27: both parents, whoever fills in the form). The ones on file are those kept sealed for the reminders, opened for that send; with none kept, only the typed address. An address typed that is not on file gets its own message. A cancel sends none.

## The reminders (build day: owner 2026-12-11; race week: owner 2026-12-12)

Owner 2026-12-11: "if they said they are going to build day, send them a reminder email the week before about build day. Also mention that build day is parent-led, for safety purposes. Please make sure that children are not running, and are highly supervised." Owner 2026-12-12: a race-week reminder to EVERY family, on the same engine.

- When: the build-day reminder `season.reminderDaysBefore` (default 7) days before build day at 10:00 AM Eastern (Sat 2027-02-20 for the 2027-02-27 build day; owner 2026-12-27: build day moved from March 6, so the reminder moved from February 27), once per sign-up with build day ticked. The race-week reminder `season.raceReminderDaysBefore` (default 7) days before race day at 10:00 AM Eastern (Sat 2027-03-13 for the 2027-03-20 race), once per sign-up. Both are season settings on the leaders' card ("Reminder emails"). Started by the Worker's own alarm (DST-correct), never a GitHub schedule.
- **The one exception, said plainly.** Everywhere else the Worker never keeps a parent's email. For the reminders, every sign-up's destination address(es) (the address the parent typed and, for a family matched by the sibling suggestions, the emails on file, as `/lookup/confirm` uses them) are kept SEALED (AES-256-GCM) under a key the Worker made and keeps in its own storage, until the race-week reminder is sent (a build-day family: until the later of its two reminders); the ones on file stay until race day starts, because a change is emailed to them too. Deleted then, or on cancel, at the start of race day, or with the season's sign-ups ("Clear this season", the 60-day purge), whichever comes first. Unticking build day, or build day starting, only takes the build-day reminder off. Never logged. A change's email goes to the ones on file too, and the family's own private link is answered their masks (`dad···@···`), never the whole address (owner 2026-12-27). A sign-up made before 2026-12-12 without build day kept no address, so it gets no race-week reminder.
- The build-day mail (subject "Build day is next Saturday"): the date, time and place; the car numbers; the safety note in a box ("Build day is led by parents. For everyone’s safety, please stay with your children the whole time, keep them from running, and watch them closely around the tools.", `GP_BUILD_SAFETY`, the same words as the FAQ); "Open the link in your confirmation email to see or change your sign-up" (the private link cannot be rebuilt: the Worker keeps no token or key); "Can’t make it? You can build at home and check your car in on Wed, Mar 17 or family race day by 1 PM."
- The race-week mail (subject "Family race day is next Saturday"; "Family race day" everywhere families read it since owner 2026-12-27): "Family race day is Saturday, March 20th, at 2:00 p.m." and the place; the car numbers; "Car check-in is Wednesday, March 17th during club, or family race day by 1 p.m."; for a sign-up with a racer 19 and up, the fee once ("Racers 19 and up: $5, paid at the check-in desk any Wednesday night before the race."); the link line; "Questions? Ask Brian Swift or Patrick Simpson." No safety note.
- Children's names only to the on-file addresses (the confirmation's rule), never to a typed address. Once only: marked before Microsoft is asked; a send never answered is never sent again; sent or given up, never owed again whatever edits follow.
- Leaders: the card shows "Build-day reminders: N waiting, sends Sat, Feb 20 at 10 AM" and "Race-week reminders: N waiting, sends Sat, March 13th at 10 a.m.", each with "Send a test to me" (to the Awana mailbox). `worker/src/gpreminder.js`, routes.md 10.32.

## Leaders (/settings → History → Grand Prix)

Signed in with the passphrase session, plus the passphrase typed once to open the names (the history's own unlock, memory only). Counts per league, build-day ticks and "Adults interested" (Adult League racers 19 and up, the number the kit order needs) are shown without the passphrase. Then: the list opened in the browser (car #, racer, age, league, parent, email, build day), CSV download (`= + - @` defused like History's CSV), the dates/ages/deadline to edit, open/close sign-ups, and whether the email is set up. First use: "Set up Grand Prix sign-ups" makes the key. Until then the public page says sign-ups open soon.

## Phase 2: household lookup

The design for suggesting a family's other children after the parent proves who they are is in `docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md`. It is built and in use: a child's name that is on the club's list offers the family's other children as masks. The form's own buttons are "Add a racer" and "Add an adult".
