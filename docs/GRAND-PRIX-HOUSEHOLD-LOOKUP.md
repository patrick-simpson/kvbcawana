# Grand Prix sign-up: suggesting a family's other children (design, APPROVED 2026-12-11)

Status: APPROVED by the owner 2026-12-11 and BUILT on the Worker side (`worker/src/gplookup.js`, routes.md 10.31, shared helpers `shared/gpHousehold.js` and `shared/nicknames.js`). The page (`site/grandprix/`) is NOT wired yet: section 7 is its contract. This replaces the earlier emailed-code design (proof by a six-digit code), which the owner turned down the same day.

## In plain words

The owner's words: "Parents shouldn't need to verify emails. Once they type a child's name, or a name that looks like the nickname of their child it should suggest siblings and auto fill email addresses." After the leak was explained (anyone who types a child's full name would see the brothers' and sisters' names and the parents' emails), the owner chose this compromise: "suggest the first three letters of sibling names, and the last name already provided, then send the confirmation in full to their email", refined to "first and last letters of their name" and, for the emails, "the first three letters and domain name of their email address", with the domain shown only for common mail providers. The owner approved using the parents' emails from TwoTimTwo.

So: when a parent has typed a child's FULL first and last name, and that child is on the TwoTimTwo roster (a nickname counts: "Maddie" finds "Madison"), the page says something like "Adding M···n and O···r Stone too? We'll send the confirmation to mad···@gmail.com." Tapping a masked sibling adds them; the leaders see the full name, the page never does. The confirmation email, with the private link, goes to the email(s) on that child's record and lists the children in full: that email may carry names because it goes only to the family's own address.

## 1. Data: no new TwoTimTwo reads

The roster export (`GET /clubber/csv`) the print stations already get (`stationfeeds.js readRoster`: daily while stations are on, hourly in the club-night window) is handed to `GpLookup.takeRoster` beside the no-photo list, the share balances and the name screen. The index is rebuilt at that same moment and on that same clock. Fields used, nothing else: Clubber ID, Inactive, First Name, Last Name, Birthdate, Email, Alt Email, Parent/Guardian#1, Parent/Guardian#2 (owner 2026-12-11, "add a parent to race"; #1 is taken to go with Email and #2 with Alt Email, as the export lists them on one line).

- A child's SIBLINGS are the other active children who share at least one email (Email or Alt Email, any case) with them. By address, not by a merged household, so one shared address joins only the children it is really on.
- Age = whole years on race day (`ageOn`); the birthdate is never kept.
- At most 8 siblings an answer (`GP_LOOKUP_SIBLINGS_MAX`), youngest first.
- No index before the Grand Prix key exists (the siblings are sealed to it) or once sign-ups close; children gone from the roster go with the next rebuild.

## 2. Keys and storage (nothing plain)

The Worker makes its own secret on first use (`gplookup:secret`, 32 random bytes in the Durable Object): the owner sets up nothing. From it, by HMAC with fixed labels: `K_tag`, `K_box`, `K_pick`, `K_household`.

- Name key: `normalizeName` (accents dropped, lower case, letters only) of first and last; `x|first|last` exactly, and `g|<group>|last` for each nickname group the first name is in (`shared/nicknames.js`, about 200 common English pairs, both directions; "Chris" is in several groups). Every child is filed under each of its keys.
- `tag = HMAC(K_tag, nameKey)`, hex. `box = AES-256-GCM(HKDF-SHA256(ikm = nameKey, salt = K_box, info "kvbc-gp-box-v1"), AAD = tag)` over the child's record (full names, emails, the siblings' names, picks and ages), padded to 2 KiB steps. Nothing opens without someone typing a real name; a stolen store with the secret still needs a name to try.
- `pick = HMAC(K_pick, season | clubberId)`, 16 bytes base64url: an opaque per-child mark. The clubber id is never stored.
- Each child's `{first, last, age}` is sealed ONCE per build to the Grand Prix public key (`sealSibling`: ECIES P-256, HKDF info `kvbc-gp-sibling-v1`, AAD `gps1:` || kid || epk, padded to 256 bytes); only a leader's browser (the GP key ring, `openSibling`) opens it.

| Key | Holds |
|---|---|
| `gplookup:secret` | the Worker's own random secret |
| `gplookup:meta` | `{at, children, names, households, digest}`: counts, a time, an HMAC (a read that changed nothing rewrites only `at`) |
| `gplookup:hh:<0-63>` | `{entries: {tag: box}}` |
| `gplookup:seal:<0-15>` | `{entries: {pick: sealed sibling}}` |
| memory | the typed name (one request), per-network counts, today's counts for the leaders' card |
| never | a plain name, email, phone, birthdate or clubber id; any IP address; a log line with any of them |

Deleted: replaced whole on each roster read; deleted once sign-ups close (on the next read and by the cron) and when older than 8 days (`GP_LOOKUP_STALE_MS`; a stale index answers nothing).

## 3. The answer

`POST /v1/grandprix/lookup {first, last}` (public; `website` is the honeypot). The Worker tries the exact name, then the nickname groups; if exactly ONE child is found it answers:

```
{ last: "Stone",
  siblings: [ { name: "M···n", league: "junior" | "senior" | "adult" | null, pick: "<22 chars>", sealed: {v, kid, epk, iv, ct} } ],
  parents: [ { name: "S···h Stone", pick: "<22 chars>", sealed: {v, kid, epk, iv, ct}, email: "mad···@gmail.com" | "" } ],
  emails: [ "mad···@gmail.com", "dad···@···" ],
  household: "<opaque token>" }
```

- `name`: the first and last letter of the sibling's first name with ALWAYS three dots between (`maskFirst`); a name of one or two letters shows the first letter only ("J···"). Never the length, never more letters.
- `last`: the matched child's last name as TwoTimTwo has it (the parent typed it already).
- `league`: from the age on race day and the season's leagues; never the age itself.
- `sealed`: the sibling's full name and age for the LEADERS (put it in the sign-up's leaders' copy); the page cannot open it.
- `emails`: each on-file email as `maskEmail`: the first three letters before the @ (one letter when that part is under four), three dots, then the domain only for a common provider (`GP_EMAIL_MASK_DOMAINS`: gmail.com, googlemail.com, yahoo.com, ymail.com, hotmail.com, outlook.com, live.com, msn.com, icloud.com, me.com, mac.com, aol.com, comcast.net, verizon.net, att.net, sbcglobal.net, protonmail.com, proton.me, gmx.com, mail.com, myfairpoint.net, roadrunner.com, charter.net, spectrum.net), else `···`.
- `household`: AES-GCM under `K_household` of `{season, expiry (2 h), the emails, the children's picks and full names}`; only this Worker reads it.
- A miss, a name that could be two children ("Sam" for Samuel and Samantha), a stale index and the honeypot all answer `{last: "", siblings: [], emails: [], household: ""}`: the same shape. Every answer waits until at least `GP_LOOKUP_ANSWER_MS` 400 ms after the request arrived.
- 400 `bad-name` (not a whole name, `nameKeys`), 409 when sign-ups are closed for everyone (`closed`, `deadline`, `full`, `not-set-up`), 429 `slow` (`retryAfterMs`) / `busy`.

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

- Anyone who knows a child's full name learns that the child is on the roster, how many siblings share an address and their initials and last letters, their leagues, and the masked emails. The owner accepted this for the convenience. The masks never give a length.
- An email on two families' records (a grandparent's) makes each family's children appear as the other's siblings, masked. Their full names still go only to the leaders and in the email to that shared address.
- A nuisance: someone can make the church send a family's address a confirmation for a sign-up the stranger made, at most 3 a day per household. It names the family's own children to the family's own address only.
- The Worker opens one box in memory per lookup; anyone who controls the Worker's code could keep what it opens.
- Microsoft sees the confirmation (as it sees every Grand Prix email).

## 7. Implementation, and how the page uses it

Built: `worker/src/gplookup.js` (index, routes, limits, purge; wired in `sync.js`, `stationfeeds.js readRoster`, the cron, `index.js BODY_CAPS`), `shared/gpHousehold.js`, `shared/nicknames.js`, tests `worker/test/gplookup.test.js`, `shared/gpHousehold.test.js`. Leaders' card data: `GET /v1/grandprix/lookup/status` (session) `{ready, index: {builtAt, children, households} | null, mail, open, why, today: {lookups, found, confirms, failed}}`; `mail: false` = confirmations to the email on file need the club email set up (lookups still answer).

The page (for the page agent; nothing here is wired yet):

1. `site/build.mjs` copies `gpHousehold.js` and `nicknames.js` into `/grandprix/shared/` beside `grandPrix.js` (gpHousehold imports `./cloud-crypto.js` and `./nicknames.js`).
2. On each racer row, when BOTH first and last fields pass `nameLooksComplete(first, last)` and either field blurs or typing pauses about 800 ms, `POST /api/v1/grandprix/lookup {first, last}` once for that pair (remember the pairs already asked; never while a field is still being typed, never for a prefix). Ask for the FIRST racer only unless the parent adds another typed child.
3. Empty `household` = nothing to show (no "not found" wording). A 429 or a 409: show nothing.
4. A match: a card "Adding <name> <last> too?" with one button per sibling (the masked `name`, the league chip from `league`), and "We'll send the confirmation to <emails joined with 'and'>." A tapped sibling becomes a racer row that shows the mask and the league, NOT editable as a name; its row carries `sealed` and `pick`. Hide a sibling whose mask matches a row the parent already typed with the same first and last letters.
5. The leaders' copy of the sign-up holds, for such a racer, `{sib: sealed, league}` instead of first/last/age (the leaders' card opens it with `openSibling(gpRing, sealed)`); the plain `racers` list sends the league as for any racer.
6. After the sign-up is created (or edited), if a household token was used: `POST /api/v1/grandprix/lookup/confirm {id, household, picks: [the chosen siblings' picks], key: the parent key, skip: the email the parent typed or omitted}` with `X-GP-Token`. Show "Sent to mad···@gmail.com" from `to`. `expired`: the typed email's confirmation is the one they get.
7. Keep the household token, masks and seals in memory only (never localStorage), and drop them on a reload.

## 8. A parent to race (owner 2026-12-11)

"Add a parent to race · Adult League" under the racers: on a match the family's Parent/Guardian #1 and #2 from the roster as one-tap buttons, masked like siblings (first and last letter, three dots; the last name shows only when it is the family name the parent typed, else it is masked too), each with its own email masked; always "Someone else", a typed racer. A picked parent is an Adult League racer row ("Adults 19 and up ($5)" preselected, changeable), its full name sealed to the leaders' key by the Worker at index time (`sealSibling`, `age: null`), and is named in the family's own confirmation. With the family's email on file, the contact email is hidden and optional; it is asked for when there is no match, or a picked parent has no email on file. Racer 1 has an "Adult" switch: a grown-up signing up first; it sets the $5 Adult League, hides the dropdown and never looks that name up (and drops suggestions already shown from it).
