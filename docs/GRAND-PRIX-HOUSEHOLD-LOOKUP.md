# Grand Prix sign-up: finding a family's other children (design, 2026-12-11)

Status: DESIGN for the owner to approve. Nothing here is built. It replaces the shorter sketch in `docs/GRAND-PRIX-SIGNUP.md` ("Phase 2: household lookup after proof"); where the two differ, this one is the newer thinking, and the reasons are given.

## In plain words

You asked that the sign-up page suggest a family's other children once the first child is typed, showing the real brothers and sisters, but only after the parent proves who they are. Here is how that can work without the public page ever showing a child's name to a stranger. When a parent has typed their first racer, a card asks "Are your other kids in Awana? We can add them." The parent types their email. If that email is on a child's record in TwoTimTwo, the church's awana@ mailbox sends a six-digit code to it; the page says the same thing whether or not the email was found. The parent types the code, and only then does the page list the children recorded under that email (first name, last name, age), each with an "Add" button. The Worker gets this from the roster read it already does for the print stations (no new TwoTimTwo reads), keeps email addresses only as scrambled fingerprints, and locks the children's names so they can only be opened by someone who types that exact email address.

**Recommended:** the emailed six-digit code (option A below), email only, using the roster the Worker already reads. It costs nothing: it sends through the club email the church already has (a text message code would need a paid service). About 30 hours of work across the Worker and the sign-up page; no printer change.

## 1. Data sources

### What the Worker can get today

| Source | How it is read today | What it holds | What the Worker keeps today |
|---|---|---|---|
| Roster export `GET /clubber/csv` (`twotimtwo.js rosterCsv`) | `stationfeeds.js readRoster`: once a day while print stations are on, every hour in the club-night window (`ROSTER_FRESH_MS`), with `waitMs 0` on the one read clock | 66 columns, one row per active child this year: Clubber ID, First/Last Name, Birthdate, Club, and the household's contact fields copied onto each row: Primary/Alt/3rd phones, Email, Alt Email, parents' names, addresses (`printer/docs/TWOTIMTWO.md` section 3) | The stations' copy with contacts removed (`ROSTER_DROP`); `photos:none` (no-photo kids' ids and names, sealed); `shares:nights` (ids and balances, sealed); `wording:names` (salted name fingerprints, sealed). The club email reads Email/Alt Email from the same export in memory for 5 minutes and never stores them. |
| Household export `GET /household/csv` (`households()`, `families.js`) | For the check-in page's family search: one read serves 30 minutes, catch-up reads on club nights | Household ID, parents, phones, emails, addresses, and "Active Clubbers" as a list of "First Last" names (no clubber id, no birthdate) | Nothing stored. Only the name lists, in memory (`families.js`); the household id and every contact column are dropped at parse time. |
| `wording:names` | From each roster read | Salted SHA-256 of first and full names | Not useful here: it holds no family grouping and no contacts. |
| Check-in page (`site/checkin`) | `GET /v1/desk/families` | Families as name lists, for a signed-in desk only | Nothing new. |

So today no stored value carries a parent's phone, email or a household id. The roster export has the emails and phones (on every child's row) and the household export has the household id; both are dropped on purpose.

### What this design reads

**The roster export, from the read the stations already get. No new TwoTimTwo read.** `readRoster` already hands its parsed rows to `photos.js`, `shares.js` and `wording.js` before trimming; the lookup would be one more taker in that list, exactly like `photos.takeRoster`.

Why the roster and not the household export (the earlier sketch used the household export):

- The roster has what the answer needs: clubber id (to tell children apart), first and last name, and birthdate (to give an age on race day and pick the league). The household export's "Active Clubbers" column is just "First Last" text, no id and no age.
- Children of one household carry the same Email and Alt Email on their rows (TwoTimTwo copies the household's fields onto each child), so grouping children by email address is grouping by household for this purpose. A household id is not needed.
- It costs no read at all. Reading the household export as well would cost one read slot (5 s of the one clock) each time; that is cheap (17,280 slots a day), but it is still a read we do not need.

If the owner ever wants the household export instead: one read every few hours on a non-club day with `waitMs 0` is one slot out of 720 an hour. It would not crowd the desk.

### Fields used, and nothing else

From each active roster row: Clubber ID, First Name, Last Name, Birthdate, Inactive, Email, Alt Email. Nothing else is touched. Phones are NOT used (see section 3: proof is email only, so a phone has no use and is not kept in any form).

### How often, stored where, in what form

- Built from every roster read while sign-ups are open (season open, before `closesAt`), so at least daily, hourly on club nights.
- Stored in the SyncStore Durable Object (where `grandprix.js` already lives) as the index in section 2: keyed fingerprints and locked boxes, never plain.
- If the last good build is more than 8 days old (stations off, a broken read), the lookup is "not available right now" for everyone, and the page falls back to today's "Signing up a brother or sister too?" card.

## 2. Matching without plaintext

Keys (Worker only, never sent anywhere):

- `K` = HKDF-SHA256 from a new Worker secret `GP_LOOKUP_SECRET` (a random string, pushed by ci.yml from the GitHub secret of the same name, like the others). Without it the feature is simply off. From `K`, with separate `info` strings: `K_tag`, `K_box`, `K_code`, `K_pick`.
- Why a new secret rather than the TwoTimTwo password (the state key): it can be changed on its own (changing it just empties the index until the next roster read), and a leak of one does not open the other.

Normalizing an email: trim, lower-case, the club email's own `cleanEmail` check. No Gmail dot or plus folding (that would match addresses TwoTimTwo does not have).

For each distinct email address `e` on an active child's row (Email or Alt Email):

- `tag(e)` = HMAC-SHA256(`K_tag`, `"gp1|" + e`), base64url. The lookup key.
- `box(e)` = AES-256-GCM, key = HKDF(`K_box`, salt = season, info = `"box|" + e`), random IV, AAD = `tag(e)`, over `{kids: [{first, last, age, pick}]}` padded to a fixed 1 KiB (so a box does not tell how many children it holds; more than 8 children under one address keeps the first 8 by age).
  - `age` = whole years on race day, from Birthdate. The birthdate itself is never kept.
  - Only children whose race-day age fits a kids' league (2-13 for 2027) are put in. A 15-year-old in Trek is left out: no reason to show them.
  - `pick` = HMAC-SHA256(`K_pick`, season + `"|"` + clubberId), shortened to 16 bytes. An opaque mark for "this child", used only for section 4's "already signed up". The clubber id itself is never stored.

Stored: `gp:hh:<0-f>`, 16 buckets by the first hex digit of the tag, each `{at, entries: {tag: box}}` (about 300 addresses in all, so each bucket is about 20 KB, under the 128 KiB value limit). Plus `gp:hh:meta {at, digest, addresses}`. `digest` is an HMAC over the whole plain set, so a roster read that changed nothing writes nothing (16 writes at most when it did).

What this gives:

- Someone who copies the storage sees keyed hashes and locked boxes. Without `GP_LOOKUP_SECRET` they cannot test a guess.
- Even with the secret, a box opens only for the exact email address it was made for. The Worker itself cannot list the children; it can only open the one box for an address a person typed, in that request.
- The email address typed by the parent is used in memory for that request only, never stored or logged (the same rule as the sign-up's confirmation email).
- The child's name the parent typed into the form is never sent for the lookup at all. Names are not proof and are not needed.

CPU: one HMAC, one HKDF and one AES-GCM per request is well under the free plan's 10 ms. A full rebuild (about 300 addresses) runs in the alarm, not in a request; WebCrypto's work happens off the metered JavaScript time, but if a build ever comes close, it is split across alarm ticks by bucket.

Rule change to note: routes.md's "Rules every route keeps" says the one kind of seal the Worker makes is to the print stations' keys. This design adds two more Worker-side locks (the boxes, and the answer in section 4). Both have to be written into that rule if approved.

## 3. Proof

Typing a contact is not proof: anyone who knows a parent's email (a coach, a neighbour, an ex-spouse) could type it. Three ways were weighed.

### (a) A one-time six-digit code emailed to the address on file (RECOMMENDED)

- The parent types their email and taps "Send me a code". The page makes a fresh key pair for this visit (ECDH P-256, private half never leaves the page's memory) and sends the email and the public half: `POST /v1/grandprix/lookup/start {email, pub, website}`.
- The Worker computes `tag(e)`. If it is in the index and every limit allows, it makes a six-digit code (`crypto.getRandomValues`, no bias), stores `gp:code:<tag>` = `{codeMac: HMAC(K_code, tag + "|" + code), pub, tries: 0, until: now + 10 min}` (one live code per address; a new one replaces it), and sends the code from awana@ through the club email's Microsoft Graph app (`clubMail.graph`, `saveToSentItems: false`).
- The answer is the same in every case: `202 {ok: true}` "If that email is on a child's Awana record, we sent it a code. It can take a minute." It is sent at a fixed 1.5 s after the request arrived, found or not, and the email is sent after the answer, so timing tells nothing.
- The parent types the code: `POST /v1/grandprix/lookup/finish {email, code, pub}`. The Worker needs the email again because it never kept it (the box opens with it). A missing code, an expired one, a wrong one, and an email that was never on file all get the same "That code didn't work. Check it, or send a new one."
- The code works only with the visit that asked for it: `pub` must match the one stored at start. So a code read off someone's screen, or forwarded, is useless in another browser.
- The code email: subject "Your Awana Grand Prix code"; body "Your code is 123456. It works for 10 minutes, on the phone or computer where you asked for it. Never give this code to anyone; the church will never ask you for it. If you didn't ask for it, you can ignore this email: nothing was shared." No child's name, no list, no link.
- Free: Graph mail from the existing awana@ app. The confirmation email already uses this path.

### (b) A code by text message

Needs a paid SMS service (Twilio and the like charge per message and a monthly number fee). The free-plan rule rules it out. Email-to-text carrier gateways are free but unreliable and being shut down. Not recommended.

### (c) No code, show only first initials

"We found M. and J." to anyone who types a known email. It still tells a stranger how many children a family has and their initials, and the parent still has to type every name, so it barely helps. Not recommended.

### Phones

A parent who types a phone number could be sent a code at the email on file for that household, but the page would then have to say where the code went ("check m\*\*\*@gmail.com"), which leaks part of the address, or say nothing, which confuses. Recommended: email only. Owner question 2.

## 4. What the browser gets back after proof

For the matched address only, the children whose race-day age fits a kids' league:

```
{ kids: [ { first: "Mia", last: "Sample", age: 8, league: "senior", pick: "<opaque>", signedUp: false } ] }
```

- First and last name (the form needs the last name, and in a blended family it may differ from the parent's), age on race day (fills the age field and the league), the opaque `pick`, and `signedUp`.
- Never sent: birthdate, club, grade, clubber id, allergies or notes, the other parent's name, phones, address, or any other email on the record.
- `signedUp`: when a parent adds a found child, the sign-up carries that child's `pick` (a new optional field `picks` on the create and edit requests, stored on the sign-up's list entry, deleted with it). A later lookup marks that child "Already signed up" (shown greyed, no Add button), so two parents of the same child do not sign them up twice. It never says by whom or on which sign-up. Owner question 4.
- The page also hides any found child whose first and last name are already in its own form.
- How it is returned: sealed to the public key the page made at "Send me a code" (ECDH P-256 to that key with a fresh Worker key, HKDF-SHA256 with info `kvbc-gp-lookup-v1`, AES-256-GCM, padded to 2 KiB), the same suite as the leaders' copy in `shared/grandPrixCrypto.js`, opened in the page. Under HTTPS this mostly guards against the answer being cached or logged on the way, and it is what ties the code to the one visit that asked. The answer is not stored; the code record is deleted the moment the right code is typed.
- The page keeps the names in memory only. Nothing goes to localStorage. The parent taps "Add Mia" for each child they want; nothing is added on its own.

## 5. Enumeration and abuse limits

All named constants, each tested, like the sign-up's. Per-network counts are memory only (as the sign-up's); per-address counts and code tries are stored under the tag, so a restart does not reset them.

| What | Limit |
|---|---|
| "Send me a code" from one network (`netOf`: IPv4, IPv6 by /64) | 5 an hour, 15 a day |
| Codes to one address (counted for misses too, by tag in memory) | 3 an hour, 5 a day |
| Codes sent in all | 60 a day (also caps mail from awana@); then "not available right now, try tomorrow" for everyone |
| Starts in all | 300 a day |
| Wrong tries per code | 5, then the code is void |
| Wrong codes from one network | 20 in 10 minutes, then that network is locked out of the lookup for 30 minutes |
| Global pause | wrong codes from 10 or more networks adding up to 100 in an hour: the lookup turns itself off for an hour (sign-ups still work; the owner gets one email, as `keys.js` does) |
| Successful lookups per address | 3 a day |
| Code life | 10 minutes, one live code per address |
| Body cap | 2 KiB at the edge for both routes (`BODY_CAPS`) |
| Honeypot | the sign-up's hidden `website` field; filled = nothing sent |
| Window | only while sign-ups are open; closed = "not available" for everyone |

What a guesser gets: a six-digit code has a million values; 5 tries a code and 5 codes an address a day is 25 guesses a day, odds of about 1 in 40,000 a day per address, and each code they burn sends the parent an email saying someone asked. Learning whether an email is on file: the answer and its timing are the same either way, so it cannot be learned from the page.

## 6. Storage and retention

| Key | Holds | Lives |
|---|---|---|
| `gp:hh:<0-f>`, `gp:hh:meta` | Keyed email fingerprints and locked boxes (section 2) | Rebuilt from each roster read while sign-ups are open; all deleted the day after sign-ups close, and by "Clear this season" |
| `gp:code:<tag>` | Code MAC, the visit's public key, tries, expiry | Deleted on the right code, after 5 wrong tries, or 10 minutes; the alarm sweeps leftovers |
| `gp:lim:<tag>` | Codes sent to that address today, successful lookups today | Deleted at the end of the day |
| `picks` on a sign-up's list entry | Opaque per-child marks | Deleted with the sign-up (cancel, Clear this season, the 60-day purge) |
| Memory | The typed email (one request), per-network counts | Gone after the request / on restart |
| Never | Plain emails, phones, birthdates, clubber ids, children's names outside a box, the code itself, any IP address | |

Nothing is logged except counts (codes sent, lookups found, lookups refused) for the /settings card.

## 7. Remaining risks, said plainly

- **Someone who can read a parent's inbox** can get the code and see the children's names, ages and last name. They could already read the confirmation emails and club emails in that inbox, so this adds little, but it is real.
- **Talking a parent into reading out the code.** Someone starts a lookup with the parent's email on their own phone, then calls the parent pretending to be the church. The code works on the caller's phone because they started it. The email says never to give the code to anyone. This is the main way around the design.
- **Shared email addresses.** If a grandparent's or a family friend's email is on two families' records, a code to that inbox shows every child listed under it. The club chose to list that address for those children, so whoever reads it is someone the families trusted, but they may not expect this.
- **Split households.** Each parent sees only the children whose record lists their address. A child recorded with only the other parent's email will not show; the parent types that child by hand, as today. Nothing tells either parent about the other.
- **A wrong address in TwoTimTwo** (a typo that happens to be another family's real address) sends a code to that other family, and if they use it, they see the first family's children. The cause is the record, not the page, but the page would expose it. Rare; the fix is the record.
- **Stale records.** A child who left but is still active in TwoTimTwo shows up. Harmless; the parent just doesn't add them.
- **The Worker sees names for a moment.** To answer, it opens one box in memory. Anyone who controls the Worker's code could keep what it opens; the same is true of the check-in routes today.
- **Microsoft** sees that awana@ sent a code to that address. Never a child's name.
- **Mail as a nuisance.** Someone who knows a parent's email can make the church send them a code, at most 3 an hour, 5 a day.
- **TwoTimTwo's terms.** This uses parents' contact data for a new purpose. No new reads, but the owner should be comfortable that TwoTimTwo is fine with it, as with the club email.
- **Visiting families** (not in TwoTimTwo) get no code and are not told why, because telling them would tell everyone which emails are on file. The page says "If you don't get a code in a few minutes, just type your kids in below."

## 8. Effort, and what it touches

| Part | Hours |
|---|---|
| Worker: new `worker/src/gplookup.js` (index build from `readRoster`, the two routes, limits, code mail, sealing the answer, purge in the alarm), `picks` on the sign-up routes, body caps, routes.md 10.30 and the route rule | 11 |
| Shared: pure helpers in `shared/grandPrix.js` (email normalizing, age on race day, padding, limits as constants); the browser side of the seal in `shared/grandPrixCrypto.js` | 3 |
| Site: the "Find my other kids" step in `site/grandprix/` (email, code box, found list with Add buttons, greyed "Already signed up", fallback words), `logic.js` tests | 6 |
| /settings Grand Prix card: "Find my other kids: on / off / not available", when the index was built, counts | 2 |
| Tests: Worker unit tests (same answer and timing found or not, every limit, nothing plain stored: the test's emails and names never appear in storage), site tests, lobby e2e on Pixel 7, iPhone 14 and 360 px | 7 |
| CI: the new secret in ci.yml's "Set the Worker's secrets", worker/README.md setup steps, CLAUDE.md | 1 |
| **Total** | **about 30 hours** (25 to 35) |

Apps touched: the Worker, the sign-up page (site), `shared/`, and the lobby's /settings card. The printer app: no code change. If `site/build.mjs` has to change, CI runs the printer's checks for it (in CI only, never on the laptop).

## 9. Questions for the owner

1. Is it OK for the Worker to use the parents' email addresses from the TwoTimTwo roster for this, kept only as scrambled fingerprints and only while sign-ups are open?
2. Email only, or should a parent also be able to start with their cell number (the code would still go to the email on file, and the page could not say which address)? I recommend email only.
3. Once a parent has proven who they are, should the page show each child's first name, last name and age? (Not birthday, club or grade.)
4. If a brother or sister was already signed up by someone else (for example the other parent), should the page show them greyed as "Already signed up", or leave them out?
5. Should children older than the kids' leagues (Trek and Journey ages) be left out of the list? I recommend leaving them out.
6. A visiting family not in TwoTimTwo will simply never get a code, and the page cannot tell them why without telling everyone which emails are on file. Is that OK?
7. Are you comfortable that TwoTimTwo is fine with us using parents' contact information this way? Do you want to ask them first?
8. Is it OK to add one new secret (`GP_LOOKUP_SECRET`, a random string you paste once into GitHub) that turns this on?
9. Should this be built now, before sign-ups open widely, or after the first wave of sign-ups, once the basic page has been used for real?
