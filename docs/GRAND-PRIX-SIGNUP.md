# Grand Prix sign-up (owner 2026-12-11)

Owner: "a production quality public facing web page that would let parents sign up for the Grand Prix ... mobile first optimized, super satisfying and quick and easy to use while being secure and not releasing any private information to people who shouldn't have it."

Owner's answers: ANYONE may sign up (clubbers and visiting friends). Private sign-up: no public list of names, ever. Per family: one or more racers (first name, last name, age; the age sets the league), one parent (name, phone, email), and a "Coming to build day" tick. Confirmation: a big on-page "You're in!" with each racer's car number, and an email from the church's awana@ mailbox (the existing club email sending, Microsoft Graph) with the private change link and an add-to-calendar file. The email never names a child.

The page: awana.kvbchurch.org/grandprix/ (`site/grandprix/`; `/grand-prix` redirects there; on /links). Leaders: /settings → History → "Grand Prix". Worker: `worker/src/grandprix.js`, routes.md 10.30. Rules: `shared/grandPrix.js` (pure, no imports: the season, leagues, deadline, limits, the calendar file, the email). Crypto: `shared/grandPrixCrypto.js` (on `shared/cloud-crypto.js`).

## The 2027 season (editable by leaders in /settings)

| | |
|---|---|
| Build day | Sat 2027-03-06, 2-4 PM, fellowship hall. Bring paints. |
| Car check-in | Wed 2027-03-17 during club (pre-qualify: leave the car at club; Mr. Brian makes sure it is good to go; parents may watch about 6:30-7:00 PM), or race day by 1 PM |
| Race | Sat 2027-03-20, 2 PM sharp; cars checked in 10 minutes before |
| Leagues | Junior: ages 2-7. Senior: ages 8-13 |
| Sign-ups close | when build day starts: Sat 2027-03-06, 2 PM Eastern (owner 2026-12-11: "Registrations should be open up until build day"); `season.closes {date, at}` |
| Adult League | optional: "I'd like to race in the Adult League" and how many adults (1-6); $5 each at the check-in desk on race day; sealed like the rest, the Worker counts only the number |

## Who sees what

| | Parent's browser | Leaders (/settings, passphrase typed) | The Worker | Microsoft (awana@) | Anyone else |
|---|---|---|---|---|---|
| Child's first/last name, age | yes (own) | yes | NO | NO | NO |
| Parent's name, phone | yes (own) | yes | NO | NO | NO |
| Parent's email | yes (own) | yes | only in the one create/edit request, to send the email; never stored or logged | yes (the recipient) | NO |
| Car numbers, leagues, build-day tick, adults interested (a number) | yes | yes | yes (it assigns the numbers) | in the email | NO (no list is served without a session) |
| The private change link (id, token, key) | yes | NO | only in the create/edit request, to put it in the email; stores SHA-256(token) only | the email (not kept in Sent Items) | NO |
| Counts (racers per league, build-day ticks) | | yes | yes | | the public page shows only open / closed / full |

## Two sealed copies, both made in the parent's browser

**(a) The leaders' copy.** ECIES to the Grand Prix key's PUBLIC half: a fresh ephemeral P-256 key per seal, ECDH, HKDF-SHA256 (salt = epk || SHA-256(gpPub), info `kvbc-gp-leaders-v1`), AES-256-GCM with a random 96-bit IV, AAD `gpl1:` || signupId || kid || epk. The plaintext `{v, racers: [{first, last, age}], parent: {name, phone, email}, build, adults}` is padded to `GP_PAD` (4096) bytes, so every sign-up is the same size whatever it holds. `grandPrixCrypto.js sealForLeaders` / `openAsLeaders`.

**The Grand Prix key.** ECDH P-256, made by a signed-in leader in /settings ("Set up Grand Prix sign-ups"), the first time. Its public half is published by the Worker (`GET /v1/grandprix`). Its PRIVATE half is never stored in plain anywhere: it is sealed to the church's HISTORY key (`cloud-crypto.js sealDocument`, the audited `doc1:` suite, kind `grandprix-key`), which is itself wrapped under the passphrase (routes.md section 2). So:

- only a browser that typed the passphrase can open the history key, and so the Grand Prix key, and so the sign-ups;
- a passphrase change re-wraps the history key (`rewrapHistoryKey`, one atomic put) and the Grand Prix key stays readable with no extra step (test-pinned: `shared/grandPrixCrypto.test.js`);
- the setup proves itself before it is sent: the leader's browser opens the sealed key with the history ring and checks it matches the public half (`keyMatches`); first writer wins (409 for a second key), as `PUT /v1/history/key`.

**(b) The parent's copy.** AES-256-GCM with a fresh random 32-byte key K that lives ONLY in the private link's fragment, AAD `gpp1:` || signupId, padded to `GP_PAD`. The link is `https://awana.kvbchurch.org/grandprix/#edit=<id>.<token>.<K>` (id 22, token 43, K 43 base64url characters). A browser never sends a fragment to a server. The Worker keeps SHA-256(token) and compares in constant time.

**The one exception, said plainly.** The email carries the link, and the Worker sends the email. So the link (with K) and the email address reach the Worker inside the create (and edit) request, are used once in memory to build the message, and are NEVER stored, logged or answered. The message is sent with `saveToSentItems: false`, so the shared mailbox keeps no copy. Someone who controls the Worker's code could keep them; someone who controls the Worker's code could also serve the page a different script, so this adds no new kind of trust.

## What the Worker stores (Durable Object storage)

- `gp:key` `{pub, kid, sealed, at, by}`: the public half and the sealed private half.
- `gp:season` `{rev, ...season, open, at, by}`: the dates, leagues, deadline, and the leaders' open/close switch.
- `gp:list:<season>` `{next, list: [{id, tokenHash, cars: [{n, league}], build, adults, at, changedAt, mails, cancelled?}]}`: the plain bookkeeping. `next` only ever goes up: a car number is never reused, a cancelled sign-up keeps its numbers retired.
- `gp:s:<id>` `{leaders, parent}`: the two sealed copies (ciphertext only). Deleted on cancel.

Deleted for real: a cancel deletes `gp:s:<id>`; "Clear this season" (leaders, `POST /v1/grandprix/clear`, typing the season) and the cron `GP_PURGE_DAYS` (60) days after race day delete every `gp:s:*` and empty the list (only `next` is kept, so a number is never reused).

Nothing else. No name, age, phone or address in any form; no email; no token; no IP. Tests assert that every stored value holds none of the test's names, emails or phone numbers.

## Routes (routes.md 10.30)

Public (no session; `X-GP-Token: <token>` for one's own sign-up):

- `GET /v1/grandprix`: the season's public facts (dates, leagues, deadline), `open`, `why` (`not-set-up`, `closed`, `deadline`, `full`), the Grand Prix public key and kid. No counts beyond `full`.
- `POST /v1/grandprix/signups` `{id, token, racers: [{league}], build, adults, leaders, parent, mail: {email, key}, website}` → `{id, cars: [n...], mailed}`.
- `GET /v1/grandprix/signups/:id` (token) → `{cars, build, parent, at, changedAt, open}`.
- `PUT /v1/grandprix/signups/:id` (token) `{racers: [{car | null, league}], build, leaders, parent, mail?}` → `{cars, mailed}`; a racer kept names its car, a new one is `null` and gets the next number; a racer left out is removed (its number retired).
- `DELETE /v1/grandprix/signups/:id` (token) → `{ok}`: both sealed copies deleted, the numbers retired.

Leaders (session): `GET /v1/grandprix/admin` (counts, every sign-up's leaders' copy, the key, whether the email is set up), `PUT /v1/grandprix/season`, `PUT /v1/grandprix/key`, `POST /v1/grandprix/clear {season}`.

## Limits (every one a named constant in `shared/grandPrix.js` or `worker/src/grandprix.js`, each tested)

- `GP_RACERS_PER_SIGNUP` 6 racers a sign-up; `GP_RACERS_MAX` 400 racers a season (then `full`).
- `GP_CREATES_PER_NET_HOUR` 6 and `GP_CREATES_PER_NET_DAY` 20 new sign-ups a network (`netOf`: IPv4 as is, IPv6 by /64; a church Wi-Fi with many families fits); `GP_CREATES_PER_HOUR` 120 from everywhere.
- `GP_WRONG_TOKEN_MAX` 20 wrong tokens a network in `GP_WRONG_WINDOW_MS` 10 min → 429 for that network; `GP_EDITS_PER_SIGNUP_HOUR` 30 edits.
- `GP_MAILS_PER_SIGNUP` 4 emails per sign-up (create plus three edits): no mail cannon.
- Body cap `GP_BODY_MAX` 24 KiB at the edge (`worker/src/index.js BODY_CAPS`); every field shape-checked (ids, base64 lengths exactly the padded size).
- A honeypot field (`website`, hidden, `autocomplete=off`, `tabindex=-1`): filled = refused, nothing stored.
- Closed after the deadline (`season.closes` at the church, America/New_York, computed with `Intl`; build day's start by default), or when leaders close it, or before the key exists. After the close a parent may still change names and contact or cancel, but not add a racer.
- The page: CSP `script-src 'self'` (no inline script, no third party), `connect-src 'self'`, fonts self-hosted from the brand kit, no cookies, `Referrer-Policy: no-referrer`.

## On the device

Nothing, unless the parent ticks "Keep my link on this phone": then the private link alone is kept in localStorage (`awanaGrandPrixLink.v1`) so they can find it again on that phone. The page says so plainly, and "Forget it" removes it.

## The email

From awana@ (`clubMail.from()`), through `clubMail.graph` (the club email's app and secret; `clubMail.configured()` false = no email, the page shows the link to save and says the email is not set up). Subject "You're in! Awana Grand Prix 2027". Body: "1 racer" / "2 racers", the car numbers and leagues, the dates, the rules link, the private link, "please don't forward this email". Never a child's name (the Worker never has one) and never the parent's name. Attached: `grand-prix-2027.ics` (race day; build day too if ticked; `shared/grandPrix.js icsFor`).

## Leaders (/settings → History → Grand Prix)

Signed in with the passphrase session, plus the passphrase typed once to open the names (the history's own unlock, memory only). Counts by league and build-day ticks are shown without the passphrase. Then: the list opened in the browser (car #, racer, age, league, parent, phone, email, build day), CSV download (`= + - @` defused like History's CSV), the dates/ages/deadline to edit, open/close sign-ups, and whether the email is set up. First use: "Set up Grand Prix sign-ups" makes the key. Until then the public page says sign-ups open soon.

## Phase 2: household lookup after proof (DESIGN for the owner to approve; NOT built)

Owner: "Once we know the first child ... it should suggest adding the other children in that household." Owner's choice: show the household's REAL brothers and sisters, but ONLY AFTER PROOF that the person is that family's parent. A public page must never show a child's name to someone who merely typed a name.

What is built now (phase 1): once the first racer has a first and last name, a card offers "Signing up a brother or sister too?" and one tap adds a racer with the last name filled in. No lookup. The form is laid out so phase 2 slots in where that card is, after the parent's contact: a "Find my other kids" step.

### Where the data would come from

- TwoTimTwo's household export (`/household/csv`, `twotimtwo.js households()`): today only Household ID and Active Clubbers are read; the export also carries the household's phones and emails (the code drops them on purpose).
- The roster export (`/clubber/csv`, `rosterCsv()`): has Email / Alt Email and phone columns per child (`ROSTER_DROP` removes them before anything is kept; the club email reads Email/Alt Email in memory for 5 minutes). It also has a `grandprix` column we do not read.
- Both are ONE read each on the one read clock (one read every 5 s, every read combined; `readbudget.js`). A lookup must never read TwoTimTwo per request: the Worker would read the export at most once a day off club nights (a quiet slot, `waitMs 0`) and keep only what is below.

### Matching without keeping contacts in plain

The Worker keeps, per household, `HMAC-SHA256(gpLookupKey, normalized contact)` for each email (lower-cased, trimmed) and each phone (digits only, last 10). The children's first names are NOT stored: to return them the Worker must be able to read them, so they are held only in memory from the day's read and never written. `gpLookupKey` = HKDF from a Worker-only secret (a new Worker secret `GP_LOOKUP_SECRET`, or derived from the existing state key as `watcher.js` does); it never leaves the Worker. The stored index `gp:hh` = `{at, entries: [{tags: [hmac...], kids: count}]}`: no names, no contacts. A database leak gives keyed hashes that cannot be tested without the secret.

### Proof: a one-time code to the contact

Matching a typed contact is NOT proof (anyone who knows a parent's email could type it). So:

1. The parent types their email (or mobile) in the form and taps "Find my other kids".
2. The Worker HMACs it; if (and only if) it matches a household, it sends a six-digit code to THAT address (Graph mail; for a phone, SMS would need a paid service, so email only: free). The page always answers the same "If that email is on file, we sent a code" whether it matched or not (no enumeration by answer).
3. The parent types the code (10 minutes, 5 tries, one live code per address). Right code → the Worker answers that household's active children's FIRST names only (and last names only if the parent typed one already), from the day's in-memory read, ONCE, to that request. The page fills racers from them with one tap each ("Add Mia", "Add Jonah").
4. Nothing about the match is stored after the answer: the code hash is deleted, the answer is not cached.

### Rate limits against enumeration

- Codes sent: 3 a network an hour, 5 an address a day, 40 a day in all (also caps mail spam to parents).
- Wrong codes: 5 per code (then it is void), 20 a network in 10 min → that network locked 10 min (as Cast and Send to a TV).
- The same reply for match and no match, and the same timing (the reply waits a fixed 1.5 s either way).

### Stored, and for how long

- `gp:hh`: the keyed-hash index, rebuilt daily during the sign-up window only, deleted the day after sign-ups close.
- `gp:code:<hmac>`: `{hash(code), tries, until}`, deleted on use or after 10 minutes.
- Children's first names: memory only, from the day's read; never stored, never logged.

### What could still leak

- Someone who controls the parent's mailbox sees the children's first names (they already could).
- A person who knows a parent's email can make the church send that parent a code (annoying, rate-limited, harmless; the email says "If this wasn't you, ignore it").
- Microsoft sees that a code was sent to that address, never a child's name (the code mail carries none).
- Whoever controls the Worker's code sees names in memory during a lookup (the same trust as today's check-in desk routes).
- TwoTimTwo terms: reading the export once a day for this is within one read per 5 s; the owner should confirm the use is fine with TwoTimTwo, as with the club email.

### Recommendation

Build the email-code version above, first names only, email only (no SMS: not free), index rebuilt daily in the window and deleted after. It gives parents the one-tap siblings without ever showing a name to someone who only typed one. Owner decisions needed: approve reading household contacts for this; the new Worker secret; whether a visiting family (not on TwoTimTwo) simply sees no match (recommended: yes, silently).
