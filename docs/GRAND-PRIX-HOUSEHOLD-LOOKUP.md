# Grand Prix sign-up: suggesting a family's other children (design, APPROVED 2026-12-11)

Status: APPROVED by the owner 2026-12-11 and BUILT (`worker/src/gplookup.js`, routes.md 10.31, shared helpers `shared/gpHousehold.js` and `shared/nicknames.js`, the page `site/grandprix/app.js`). Section 9 (the partial last name) is the owner's change after testing the live page. This replaces the earlier emailed-code design (proof by a six-digit code), which the owner turned down the same day.

## In plain words

The owner's words: "Parents shouldn't need to verify emails. Once they type a child's name, or a name that looks like the nickname of their child it should suggest siblings and auto fill email addresses." After the leak was explained (anyone who types a child's full name would see the brothers' and sisters' names and the parents' emails), the owner chose this compromise: "suggest the first three letters of sibling names, and the last name already provided, then send the confirmation in full to their email", refined to "first and last letters of their name" and, for the emails, "the first three letters and domain name of their email address", with the domain shown only for common mail providers. The owner approved using the parents' emails from TwoTimTwo.

Owner 2026-12-11, after testing the live page: "when I typed in Olivia Simpkins, without any other data entered in, it should have defaulted her to the senior League and suggested her brother. Honestly, after I typed in Olivia sim it should have done that." So the lookup now takes a whole first name and the FIRST THREE LETTERS of the last name (section 9), answers only when exactly one child fits, and also gives that child's whole last name and league.

So: when a parent has typed a child's first name and the start of the last name, and that child is on the TwoTimTwo roster (a nickname counts: "Maddie" finds "Madison"), the page says "More of the Stone family?" with a button for each, and in the parent section "We'll email mad···@gmail.com." Tapping a masked sibling adds them; the leaders see the full name, the page never does. The confirmation email, with the private link, goes to the email(s) on that child's record and lists the children in full (only when it knows them all: with one typed instead of tapped it lists the cars alone): that email may carry names because it goes only to the family's own address.

## 1. Data: no new TwoTimTwo reads

The roster export (`GET /clubber/csv`) the print stations already get (`stationfeeds.js readRoster`: daily while stations are on, hourly in the club-night window) is handed to `GpLookup.takeRoster` beside the no-photo list, the share balances and the name screen. The index is rebuilt at that same moment and on that same clock. Fields used, nothing else: Clubber ID, Inactive, First Name, Last Name, Birthdate, Email, Alt Email, Parent/Guardian#1, Parent/Guardian#2 (owner 2026-12-11, "add a parent to race"; #1 is taken to go with Email and #2 with Alt Email, as the export lists them on one line).

- A child's SIBLINGS: section 11 (since 2026-12-11, TwoTimTwo's own household, else a shared email AND last name). Until then they were every child sharing any email, which pooled unrelated families.
- Age = whole years on race day (`ageOn`); the birthdate is never kept.
- At most 8 siblings an answer (`GP_LOOKUP_SIBLINGS_MAX`), youngest first.
- No index before the Grand Prix key exists (the siblings are sealed to it) or once sign-ups close; children gone from the roster go with the next rebuild.

## 2. Keys and storage (nothing plain)

The Worker makes its own secret on first use (`gplookup:secret`, 32 random bytes in the Durable Object): the owner sets up nothing. From it, by HMAC with fixed labels: `K_tag`, `K_box`, `K_pick`, `K_household`.

- Name key (since section 9): `n|<first>|<first 3 letters of the last name>` (`lookupKey`; `normalizeName`: accents dropped, lower case, letters only), for the child's real first name and its nicknames (since section 10: `rosterFirstForms`, `shared/nicknames.js`: the public dataset both directions, the diminutive rules, the family's own; never another child's real first name with the same 3 letters). Every child is filed under each of its keys.
- `tag = HMAC(K_tag, nameKey)`, hex. `box = AES-256-GCM(HKDF-SHA256(ikm = nameKey, salt = K_box, info "kvbc-gp-box-v1"), AAD = tag)` over WHO the name finds: for each child, its record id (`pick`), its record key, whether this is its real first name, and its last name normalized (to check the rest of what was typed), padded to 512-byte steps. Each child's record (full names, age, emails, the siblings' and parents' names, picks and ages) is sealed ONCE under a random key of its own (`gplookup:rec:`), which only its name boxes hold. Nothing opens without someone typing a real first name and the start of the real last name; a stolen store with the secret still needs those to try.
- `pick = HMAC(K_pick, season | clubberId)`, 16 bytes base64url: an opaque per-child mark. The clubber id is never stored.
- Each child's `{first, last, age}` is sealed ONCE per build to the Grand Prix public key (`sealSibling`: ECIES P-256, HKDF info `kvbc-gp-sibling-v1`, AAD `gps1:` || kid || epk, padded to 256 bytes); only a leader's browser (the GP key ring, `openSibling`) opens it.

| Key | Holds |
|---|---|
| `gplookup:secret` | the Worker's own random secret |
| `gplookup:meta` | `{v, at, children, names, households, digest}`: the format, counts, a time, an HMAC (a read that changed nothing rewrites only `at`; an index of an older format is rebuilt, never read) |
| `gplookup:hh:<0-127>` | `{entries: {tag: box}}`: the name boxes |
| `gplookup:rec:<0-31>` | `{entries: {pick: record box}}`: each child's record under its own key |
| `gplookup:seal:<0-15>` | `{entries: {pick: sealed sibling}}` |
| memory | the typed name (one request), per-network counts, today's counts for the leaders' card |
| never | a plain name, email, phone, birthdate or clubber id; any IP address; a log line with any of them |

Deleted: replaced whole on each roster read; deleted once sign-ups close (on the next read and by the cron) and when older than 8 days (`GP_LOOKUP_STALE_MS`; a stale index answers nothing).

## 3. The answer

`POST /v1/grandprix/lookup {first, last}` (public; `website` is the honeypot). `last` may be just its first three letters. The Worker opens the box for the first name and those three letters, keeps the children whose last name starts with ALL that was typed, prefers a real first name over a nickname, and if exactly ONE child is left it answers:

```
{ last: "Stone",
  league: "junior" | "senior" | "adult" | null,
  siblings: [ { name: "M···n", league: "junior" | "senior" | "adult" | null, pick: "<22 chars>", sealed: {v, kid, epk, iv, ct} } ],
  parents: [ { name: "S···h Stone", pick: "<22 chars>", sealed: {v, kid, epk, iv, ct}, email: "mad···@gmail.com" | "" } ],
  emails: [ "mad···@gmail.com", "dad···@···" ],
  household: "<opaque token>" }
```

- `name`: the first and last letter of the sibling's first name with ALWAYS three dots between (`maskFirst`); a name of one or two letters shows the first letter only ("J···"). Never the length, never more letters.
- `last`: the matched child's whole last name as TwoTimTwo has it (the page completes the field with it).
- `league` (top level): the matched child's own league from the roster's age (the page picks it in her dropdown; the parent can change it).
- `league`: from the age on race day and the season's leagues; never the age itself.
- `sealed`: the sibling's full name and age for the LEADERS (put it in the sign-up's leaders' copy); the page cannot open it.
- `emails`: each on-file email as `maskEmail`: the first three letters before the @ (one letter when that part is under four), three dots, then the domain only for a common provider (`GP_EMAIL_MASK_DOMAINS`: gmail.com, googlemail.com, yahoo.com, ymail.com, hotmail.com, outlook.com, live.com, msn.com, icloud.com, me.com, mac.com, aol.com, comcast.net, verizon.net, att.net, sbcglobal.net, protonmail.com, proton.me, gmx.com, mail.com, myfairpoint.net, roadrunner.com, charter.net, spectrum.net), else `···`.
- `household`: AES-GCM under `K_household` of `{season, expiry (2 h), the emails, the children's picks and full names}`; only this Worker reads it.
- A miss, a name that could be two children ("Sam" for Samuel and Samantha; "Olivia Sim" for Olivia Simpkins and Olivia Simms), a stale index and the honeypot all answer `{last: "", league: null, siblings: [], parents: [], emails: [], household: ""}`: the same shape. Every answer waits until at least `GP_LOOKUP_ANSWER_MS` 400 ms after the request arrived.
- 400 `bad-name` (under two letters either side, `lookupKey`), 409 when sign-ups are closed for everyone (`closed`, `deadline`, `full`, `not-set-up`), 429 `slow` (`retryAfterMs`) / `busy`.

## 4. The confirmation to the email on file

`POST /v1/grandprix/lookup/confirm {id, household, picks, key, skip?}` with `X-GP-Token` (the sign-up's own id, token and parent key, exactly what the sign-up made): after a sign-up that used a match, the Worker opens the household token and mails the confirmation (the same email as `gpMail`, with the private link and the .ics) to the on-file address(es), with one more line naming in full the matched child and the siblings whose `pick` is in `picks`: "Signed up: Madison Stone, Oliver Stone." This overrides the "no child's name in an email" rule for matched families only, because it goes only to the family's own address. `skip` = the address the parent typed (the sign-up itself already mailed it), so nobody gets it twice. `saveToSentItems: false`. Answer `{mailed: 'sent' | 'off' | 'failed' | 'limit' | 'none', to: [masked]}`; 400 `expired` (the token ran out, is from another season or was altered), 404 `not-found` (wrong sign-up token, counted as the sign-up's own routes count it).

## 5. Limits (named constants in `gplookup.js`, each tested)

| What | Limit |
|---|---|
| Lookups from one network (`netOf`, IPv6 by /64) | `GP_LOOKUP_GAP_MS` 2 s apart, `GP_LOOKUPS_PER_NET_HOUR` 30 an hour; misses count |
| Lookups in all | `GP_LOOKUPS_PER_DAY` 300 a day |
| Answer floor | `GP_LOOKUP_ANSWER_MS` 400 ms, hit or miss |
| Household token | `GP_HOUSEHOLD_TTL_MS` 2 hours |
| Confirmations to one household's addresses | `GP_CONFIRMS_PER_HOUSEHOLD_DAY` 3 a day, and the sign-up's own `GP_MAILS_PER_SIGNUP` |
| Body | `GP_LOOKUP_BODY_MAX` 4 KiB at the edge (`BODY_CAPS`) |
| Only while sign-ups are open | closed = 409 for everyone |

Per-network and global counts are memory only (a restart forgets them), like the sign-up's.

## 6. Risks, said plainly

- Partial matching (section 9) makes fishing easier: a first name and three letters are easier to guess than a whole name, and a match returns the child's whole last name and league. Mitigated by: an answer only when exactly ONE child fits what was typed (a common first name with a common start of a last name answers nothing), the same limits (2 s apart, 30 an hour a network, 300 a day in all, misses counted), the same 400 ms floor and empty shape for a miss, and nothing but masks for the brothers, sisters, parents and emails. The owner asked for it after trying the page.
- Anyone who knows a child's full name learns that the child is on the roster, how many siblings share an address and their initials and last letters, their leagues, and the masked emails. The owner accepted this for the convenience. The masks never give a length.
- An email on two families' records (a grandparent's) no longer joins them (section 11). Left over: without the household export, two families of the SAME last name sharing a grandparent's email still appear as one, masked.
- A nuisance: someone can make the church send a family's address a confirmation for a sign-up the stranger made, at most 3 a day per household. It names the family's own children to the family's own address only.
- The Worker opens one box in memory per lookup; anyone who controls the Worker's code could keep what it opens.
- Microsoft sees the confirmation (as it sees every Grand Prix email).

## 7. Implementation, and how the page uses it

Built: `worker/src/gplookup.js` (index, routes, limits, purge; wired in `sync.js`, `stationfeeds.js readRoster`, the cron, `index.js BODY_CAPS`), `shared/gpHousehold.js`, `shared/nicknames.js`, tests `worker/test/gplookup.test.js`, `shared/gpHousehold.test.js`. Leaders' card data: `GET /v1/grandprix/lookup/status` (session) `{ready, index: {builtAt, children, households} | null, mail, open, why, today: {lookups, found, confirms, failed}}`; `mail: false` = confirmations to the email on file need the club email set up (lookups still answer).

The page (for the page agent; nothing here is wired yet):

1. `site/build.mjs` copies `gpHousehold.js` and `nicknames.js` into `/grandprix/shared/` beside `grandPrix.js` (gpHousehold imports `./cloud-crypto.js` and `./nicknames.js`).
2. (Since section 9.) On each typed racer row, when `lookupReady(first, last)` (a whole-looking first name, three letters of the last) and typing pauses `LOOKUP_PAUSE_MS` 400 ms, or a name field is left with `nameLooksComplete` (two letters will do there), `POST /api/v1/grandprix/lookup {first, last}`. No other field is needed. Each question (normalized first|last) once; never a second while one is in flight; never sooner than 2 s after the last (the Worker's gap); a 429 `slow` is asked again after the gap.
3. Empty `household` = nothing to show (no "not found" wording). A 429 or a 409: show nothing.
4. A match: a card "More of the <last> family?" with one button per sibling (the masked `name` and the league), and, once, in the parent section "We'll email <emails joined with 'and'>." with "Add another email" (owner 2026-12-27: "too wordy"). "Not my family" shows once at a time, in the first family box on screen, and by the email line when no box shows: never missing while a family is matched. A tapped sibling becomes a racer row that shows the mask and the league, NOT editable as a name; its row carries `sealed` and `pick`. Hide a sibling whose mask matches a row the parent already typed with the same first and last letters.
5. The leaders' copy of the sign-up holds, for such a racer, `{sib: sealed, league}` instead of first/last/age (the leaders' card opens it with `openSibling(gpRing, sealed)`); the plain `racers` list sends the league as for any racer.
6. After the sign-up is created (or edited), if a household token was used: `POST /api/v1/grandprix/lookup/confirm {id, household, picks: [the chosen siblings' picks], key: the parent key, skip: the email the parent typed or omitted}` with `X-GP-Token`. The finish screen says "We emailed mad···@gmail.com your car numbers and a link to make changes." from `to`. `expired`: the typed email's confirmation is the one they get. A later change goes to the same addresses on file by itself (the Worker kept them sealed, `gpreminder.js`): the change view gets their masks as `onFile` with the opened sign-up and needs no household token (owner 2026-12-27).
7. Keep the household token, masks and seals in memory only (never localStorage), and drop them on a reload.

## 8. A parent to race (owner 2026-12-11)

"Add an adult" under the racers ("Add a parent to race" until owner 2026-12-27): on a match the family's Parent/Guardian #1 and #2 from the roster as one-tap buttons, masked like siblings (first and last letter, three dots; the last name shows only when it is the family name the parent typed, else it is masked too), each with its own email masked; always "Someone else", a typed racer. A picked parent is an Adult League racer row ("Adults 19 and up ($5)" preselected, changeable), its full name sealed to the leaders' key by the Worker at index time (`sealSibling`, `age: null`), and is named in the family's own confirmation. With the family's email on file, the contact email is hidden and optional; it is asked for when there is no match, or a picked parent has no email on file. Racer 1 has an "Adult" switch: a grown-up signing up first; it sets the $5 Adult League, hides the dropdown and never looks that name up (and drops suggestions already shown from it).

## 9. The start of the last name is enough (owner 2026-12-11)

The owner, after testing the live page: "when I typed in Olivia Simpkins, without any other data entered in, it should have defaulted her to the senior League and suggested her brother. Honestly, after I typed in Olivia sim it should have done that."

Why "Olivia Simpkins" found nothing on the live page (2026-12-11):

1. NO INDEX. The index is built only from a roster read, and outside club nights the stations' feed reads the roster once a calendar day. The day's read came before the lookup was deployed and before the Grand Prix key was made (`takeRoster` builds nothing without the key), so there was no index until the next day's read: every lookup answered the empty shape. Fixed: a lookup that finds no index (or one of an older format) asks the feed for a roster read at once (`GpLookup.askForRoster` -> `stationfeeds.js want('roster')`, through the stations' read clock, at most every `GP_LOOKUP_WANT_MS` 10 min), and so do making the Grand Prix key, the cron, and the leaders' new "Refresh the family list" button (`POST /v1/grandprix/lookup/refresh`, session). The card says "Sibling suggestions: off until the family list is read from TwoTimTwo" until it is built.
2. THE PAGE LOST THE QUESTION. The page asked about every pause in typing ("Olivia Sim", "Olivia Simps"...), each a miss that also used up the Worker's 2 s gap; the whole name then came back 429 `slow` and, already marked as asked, was never asked again. Fixed: one question in flight at a time, never sooner than the gap, and a `slow` answer is asked again.

What changed:

- The index key is the first name (real or a common nickname) and the first `GP_LAST_PREFIX` 3 letters of the last name (`lookupKey`); the box lists who that finds with their last names, the Worker keeps those whose last name starts with all that was typed, and answers only when exactly ONE child is left. "Olivia Simms" after a "Olivia Simpkins" match: the page drops the match.
- The answer adds the child's own `league` (from the roster age, mapped by the Worker) and its whole `last`. The page completes the last name (the rest selected while typing, so typing on replaces it), picks the league in her dropdown (marked as picked by the page: a league the parent chose is never changed, and a dropped match clears only the page's pick), and shows the chips and masked emails as before.
- Limits unchanged (2 s apart, 30 an hour, 300 a day). The page dedupes identical questions and never asks while one is in flight.
- Risk: section 6, first point.

## 10. Nicknames for every name (owner 2026-12-11)

The owner: "go through the roster and find common nicknames for every single name and auto allow those as replacements." The roster is private, so this is done with data and rules, never by reading names: each child's first name is expanded when the Worker builds the index (`gplookup.js takeRoster` -> `shared/nicknames.js rosterFirstForms`).

- The dataset: carltonnorthern/nickname-and-diminutive-names-lookup (Apache-2.0, about 1,100 given names), kept verbatim with its LICENSE and a NOTICE in `scripts/nicknames/data/`, plus our own pairs (`local.csv`: the hand-made table it replaced). `node scripts/nicknames/build.mjs` writes the grouped table into `shared/nicknames.js` (`--check`; `shared/nicknames.test.js` fails when it is stale). Both directions as before: "Liz" finds Elizabeth, "Elizabeth" finds a child named Liz.
- The rules (`diminutives`, for names the dataset lacks): -ia/-ya to -ie (Sophia: Sophie); the first syllable of a name of 5+ letters when the dataset knows it as a name (Benjamin: Ben, Thomas: Tom; never "Mad", a bare part of Madison); for a name starting with a vowel, the syllable after it from l, m, n or r (Olivia: Liv, Alexander: Lex) and its first two syllables closing on x (Alex); -y/-ie on those syllables, the consonant doubled (Maddie, Maddy, Tommy, Danny, Abby, Izzy, Livvy, Katie); the last two syllables of a 6+ letter name ending in a vowel (Isabella: Bella). Every rule variant is at least 3 letters (Al, Ed, Jo come only from the dataset) and is never another given name of the dataset unless the dataset already pairs them (Harper is not Harry).
- COLLISION GUARD: no child is filed under another rostered child's REAL first name with the same first 3 letters of the last name (any source, the family's own included), so a real Maddie is never made ambiguous by a Madison.
- A family's own nickname (Bubba for Robert): the leaders' card "Nicknames" panel (`lobby/src/components/settings/GrandPrixNicknames.jsx`) opens every rostered child's name in the leader's browser (the GP key, as the sign-ups), shows the nicknames that find each child (the same shared rules, guard included) and adds or removes the family's own. `GET /v1/grandprix/nicknames` (session) answers `{children: [{pick, sealed, custom}], max, longest}`; `PUT /v1/grandprix/nicknames {pick, names}` (session) replaces one child's list (at most 6, 2-20 letters, letters only; 404 for a pick not in the last build). Stored as ONE AES-GCM value under a key derived from the lookup's own secret (`gpnick:custom`, keyed by pick, never a name) beside the last build's picks (`gpnick:kids`); applied at the next index build, which a save asks for (`askForRoster`); another season's reads empty; deleted with the index once sign-ups close (`worker/src/gpnicknames.js`).
- Tests: `shared/nicknames.test.js` (dataset round-trip, the rules, no 2-letter rule variant, the guard), `worker/test/gpnicknames.test.js` (the sealed store, a custom nickname reaching the index, the guard through the Worker, nothing plain at rest), `lobby/src/components/settings/GrandPrixNicknames.test.jsx`.

## 11. One family, never pooled (owner 2026-12-11)

The bug, live: typing "Caleb Simpkins" offered eight sibling chips (the cap), all labelled "… Simpkins". Siblings were every roster child who shared ANY email with the typed child, so one adult email on several families' records (a leader, a grandparent, a driver listed as a contact) pooled unrelated children, and the page labelled every chip with the typed child's last name.

Siblings now (`worker/src/gplookup.js childrenFrom`):

1. TwoTimTwo's OWN household, whenever it can be known. The roster export has no household column, so while sign-ups are open and the Grand Prix key exists, each roster read the stations already get brings ONE read of the household export (`/household/csv`, `twotimtwo.js householdGroups`), through the same read clock (one read every 5 s, all reads combined), queued at most `GP_HOUSEHOLDS_WAIT_MS` 15 s. Only Household ID, Active Clubbers ("First Last" names) and Email / Alt Email are read; they are held in memory for that one build and never stored. A roster child belongs to a household when its normalized first + last name is listed there AND, where both sides have an email, they share one. A name that fits two households, or none, is not matched. A matched child's siblings are the other children matched to the same household (a blended family with two last names stays one family).
2. Fallback (no export, a refused read, or a child not matched): the other unmatched children who share an email AND a last name (`shared/gpHousehold.js surnamesMatch`: the same name, or a part of a hyphenated or two-word name in common, so "Smith-Jones" goes with "Smith" or "Jones"). Never by email alone. An email on children of `GP_SHARED_EMAIL_SURNAMES` 3 or more families' last names (names sharing a part count once) is a shared contact and joins nobody.

Still at most `GP_LOOKUP_SIBLINGS_MAX` 8 siblings, youngest first; a larger family shows the first 8 and nothing else (no "and N more": it would leak a count). Parents come only from the child's own roster row (its own household), as before.

The chips: each sibling carries its OWN last name (`last` in the answer, `maskLast`): in full only when it is the family name typed (the matched child's last name), otherwise masked like a first name, so a chip reads "M···n D···s" and no other family's surname is shown. The page (`site/grandprix/logic.js siblingLast`, `siblingWords`) and the leaders' copy's `mask` use it; the full names stay sealed to the leaders' key. A parent's last name follows the same rule.

The index format is 3: an index built by the old rule is never read, so the first lookup after the deploy asks for a roster read at once (`askForRoster`), and the leaders' "Refresh the family list" rebuilds it at once by the new rule. The leaders' status adds `index.matched` (children grouped by TwoTimTwo's household; 0 = the fallback only). Tests: `worker/test/gplookup.test.js` ("siblings: one family, never pooled", the chip labels), `worker/test/stationfeeds.test.js` (the one household read), `worker/test/twotimtwo.test.js` (`householdGroups`), `shared/gpHousehold.test.js`, `site/test/grandprix.test.mjs`.

## 12. The parent or guardian section (owner 2026-12-11)

The owner: "If an adult is selected in the adult league, you should auto fill their name in the parent section. If only an adult is listed, gray out the parent name. If the name matches something that we have an email address on file for, go ahead and pre-fill that in." Then: "If a parent name is known it should also be selectable with typing it as a secondary option."

- Auto-fill (`site/grandprix/app.js drawParent`): an adult racer (racer 1's Adult switch, or the "Adults 19 and up" league) fills the parent name with that racer's first and last name, only while the field is empty or still holds an earlier fill (`data-auto`); anything typed there is never filled over. A parent picked from the family on file is not used (the page has only the mask).
- Only grown-ups racing (every racer an adult, racer 1 typed): the name is racer 1's, grayed out (disabled). A child added makes it editable again.
- An adult racer's name is looked up among the GROWN-UPS on file (`POST /v1/grandprix/lookup {first, last, adult: true}`): the index (format 4) also files each Parent/Guardian #1/#2 with ONE email on file under their first name (and its nicknames, `firstForms`) and last name, in the same boxes, marked `g`; two people of one name with different emails are filed under neither. A child's name never finds a grown-up and an adult's name never finds a child. A match answers only `{last, league: null, siblings: [], parents: [], emails: [masked], household}`: never the children, never the whole email. The page then shows "We'll email mad···@gmail.com.", the typed email turns optional, and `/lookup/confirm` mails that address. Same limits, unique-match rule and 400 ms floor; a miss shows nothing. A child typed after that parent is still looked up, and the child's match takes the parent's place: it has the whole family, so both parents get the confirmation. A parent who signed up only themselves does not make the children "already signed up".
- The family's parents as choices: once a CHILD's name matched, the parent section offers the family's Parent/Guardian #1 and #2 as one-tap masked chips ("S···h Stonebridge", the same masks as the parent chooser) and "Someone else"; typing in the name box stays the other way. A picked parent fills the name with the mask (the name box itself is hidden: the filled chip says who); the leaders' copy carries `parent: {name: mask, sib: sealed, mask}` (the leaders' card opens `sib`); `/lookup/confirm {contact: pick}` mails every address on the family's record, that parent's own among them (owner 2026-12-27: both parents get it, whoever signed up; before that only the picked parent did). The household token carries each parent's email; never the page.
- Tests: `worker/test/gplookup.test.js` ("an adult racer whose name is a parent on file"), lobby `e2e/grandprix.spec.js` ("parent section").
