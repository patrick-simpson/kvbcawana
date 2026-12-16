# Improvement plan (weekly code review)

Every Wednesday at 6:47 am Eastern a scheduled Claude session (Opus) reviews what
changed in this repo since the last review and writes what it found here. The owner
set this up on 2026-11-11. This file is both the instructions for that review and
its record. It lives on `main`; the next review reads its starting point from here.

## State

- Last review date: 2026-12-16
- Last reviewed commit: 19da742
- Reviews done: 5

## Instructions for the reviewer

Follow these in order. `CLAUDE.md` is the authority for every app's rules; read the
sections for the apps the changes touch before judging them.

### 1. Find what changed

1. `git fetch origin main` and work from the newest `main`.
2. List the commits after "Last reviewed commit" (`git log <commit>..origin/main`).
   A fresh checkout holds only the newest 50 commits: first run
   `git fetch --shallow-since=<two days before Last review date> origin main`.
   If the commit is still missing, use the commits since "Last review date".
3. Leave out the nightly bots' commits (calendar, Journey lesson, release feeds) unless
   one looks wrong.
4. No commits to review: write a one-line entry in the Review log, update State, stop.

### 2. Review

- Use at most 4 helper agents in total. Split the changes by app (lobby and shared,
  worker, printer and site, journey and classroom and scripts) only when there is
  enough in each to be worth a helper; a small week needs none.
- Use Haiku helpers for simple jobs (running a check, searching for text) and keep
  the judging with the main model. A helper's finding is a lead: confirm it against
  the code yourself before writing it down.
- Read the diff, then the code around it. Look for, in this order:
  1. **Privacy and safety**: anything that weakens a "DO NOT relax" rule in
     `CLAUDE.md` (first names only, sealed frames, fail closed, secrets never in
     files or pages, names never in storage).
  2. **Bugs**: wrong behaviour on a club night, a label that could print twice or
     not at all, a screen that could go black or wedge, a race, a missed error path.
  3. **Cost**: anything that could need a paid plan, or a new always-on poll faster
     than once a minute (the 100,000 requests a day budget).
  4. **Rules drift**: code that no longer matches what `CLAUDE.md` or a README says,
     a constant written in two places that disagree, a generated copy edited by hand.
  5. **Missing tests**: a behaviour change with no test, or a test changed to pass.
  6. **Simplification**: dead code, a duplicate of something in `shared/`, a section
     of `CLAUDE.md` describing something that is gone.
- Do not report style preferences, things a linter already catches, or guesses you
  could not confirm in the code. Fewer, confirmed findings beat a long list.
- Check last week's Open findings: if a commit fixed one, move it to Closed.

### 3. Write the findings

Add each finding under "Open findings", most serious first, in this shape:

```
### IP-YYYYMMDD-NN: short title
- Severity: High | Medium | Low
- Where: path/to/file.js:line (commit abc1234)
- What: one or two plain sentences on what is wrong.
- Why it matters: what could happen, to whom, and when.
- Suggested fix: the smallest change that fixes the cause.
- Status: Open
```

Severity: **High** = could hurt a club night, privacy, or cost money. **Medium** = a
real bug or drift with a narrow effect. **Low** = clean-up.

Plain English, short sentences, no em dashes. Never write a real child's name, a
passphrase, a token or a key in this file (the repo is public).

### 4. Fix the small safe ones (owner 2026-11-11)

You may fix a finding yourself only when ALL of these are true:

- It changes no behaviour: a typo, a stale or wrong line in a doc or comment, a
  broken link in a doc, a `CLAUDE.md` line that names something deleted.
- It is not in `worker/`, not a test, not a generated copy or build output
  (`journey/public/src/schedule.js`, anything `scripts/family-assets.mjs` makes),
  not a file under a "DO NOT relax" rule, and needs no version bump or release.
- The checks `CLAUDE.md` names for the files you touched pass afterwards.

One finding per commit, pushed to `main`. If a check fails, undo the fix, leave the
finding Open, and say what failed. Never change a test to make it pass. Mark a fixed
finding `Status: Fixed in <commit>` and move it to Closed. Everything else is written
up only: the owner decides.

### 5. Finish

1. Update State: the date (Eastern), the newest commit you reviewed, the count.
2. Add one line to the Review log: date, commit range, number of commits, findings
   by severity, what was fixed.
3. Commit this file alone (`Weekly review YYYY-MM-DD: N findings`) and push to `main`.
4. End with a short summary for the owner: the High findings first, then counts.
   Lead with "Nothing needs you" when that is true.

Keep this file readable: when Closed findings pass 30, delete the oldest (git
history keeps them).

## Open findings

### IP-20261216-01: A phone's "Send to a TV" changes the computer's screen for good, and can turn on its 8 pm shutdown
- Severity: High
- Where: printer/electron-app/main.js:1726 `onAction` -> src/display/display.js:751 `showScreen` -> `setScreen` -> src/display/settings.js:92 `settingsForScreen` (commits f2d6735, 2a1ce80; KVBC Awana 12.7.0, shipped in 12.8.0)
- What: `show-screen` from a phone is handled exactly like choosing a screen by hand, so the screen's defaults are applied and saved. Sending "classroom" to the lobby PC saves it as the classroom screen with hours 4 to 8 pm and the Windows shutdown at 8 pm turned on; sending "lobby" back does not turn the shutdown off. Sending "lobby" to the classroom PC ends its classroom job (pen watch, SMART Ink clearing) until someone changes it back.
- Why it matters: One tap by any passphrase holder, perhaps on the wrong row, quietly changes a church PC's job and can shut it down every night. On a club night the lobby TV could show the classroom page, or switch off at 8 pm. The changed hours are also pushed up to /settings.
- Suggested fix: Show a screen sent from afar without its defaults (set `keepSettingsOnce` before `setScreen` in that path, as `castOff` does), or better, make it a temporary override the next scheduled choice clears. Add a `display.test.cjs` case. Needs a KVBC Awana release.
- Status: Open

### IP-20261216-02: Grand Prix: anyone who finds a family can tie their own email to that child, and the confirm does its work before its limits
- Severity: High
- Where: worker/src/gplookup.js:679-682 `confirm` (commits 3440813, 4e55ff5, 9cc90ce); worker/src/gpemails.js `note`
- What: A household token comes from the public lookup (a child's first name and three letters of the last name). It is not tied to one sign-up, so anyone can make their own sign-up and call `/lookup/confirm` with it, again and again for two hours. Before any mail or limit check, each call marks the real family "signed up" (their fill-in is then hidden), keeps the family's on-file addresses for the stranger's sign-up reminders, and queues the caller's own typed email as a "new family email" for that child.
- Why it matters: The leaders' card then offers "Add to TwoTimTwo" for the stranger's address with nothing to say it was never confirmed. If a leader adds it, that address is on the child's record and gets every club email for the club. The real family is also told it is "already signed up".
- Suggested fix: Make a household token single-use (keep a hash of a used token until it expires) and run the three side effects only after the limit and mail checks pass. On the leaders' card, say plainly that the typed address was never confirmed by the family.
- Status: Open

### IP-20261216-03: Grand Prix sibling suggestions are off about 6 days in every 14 in batch mode, and "Refresh the family list" does nothing
- Severity: Medium
- Where: worker/src/gplookup.js:65 `GP_LOOKUP_STALE_MS` (8 days), :742 (cron drops the index), :754 refresh route; worker/src/batch.js:81 `ROSTER_EVERY_DAYS` 14 (commits 3440813, 3cd300b, ae322a3)
- What: The index is built only from a roster read, which batch mode makes every 14 days, but it counts as stale and is deleted after 8. `askForRoster` then asks the stations' feed, whose client is refused (`batch-only`), so nothing is read, yet the refresh route answers `asked: true`.
- Why it matters: Families signing up get no sibling suggestions and no on-file confirmation for days at a time while sign-ups are open (until March 6). routes.md 10.31 and CLAUDE.md still say the index is rebuilt from daily reads.
- Suggested fix: While `TWOTIMTWO_ACCESS = "batch"`, keep the index at least 15 days (or until the next batch roster), and have refresh answer `asked: false` with a reason. Update routes.md 10.31.
- Status: Open

### IP-20261216-04: Grand Prix print job: one sign-up can be printed twice, and a print mark can be lost
- Severity: Medium
- Where: worker/src/gpjobs.js:299-317 `send` (commit 00dcd3c)
- What: The state is read, then several awaits follow (season, list, the household unwrap, `sealWithKey`) before `st.printed` is checked and written. Two jobs for one sign-up can both pass the check and both dispatch; two sends for different sign-ups can each write back a stale copy and lose the other's mark and counters.
- Why it matters: Breaks "one print per sign-up, ever": a second stack prints downstairs, or a lost mark lets a later job print again.
- Suggested fix: Claim the sign-up in a memory set before the first await, and re-read the state right before marking with no await between check and write (the `doc.js` rule). Or refuse `start` while a print job for that sign-up is open.
- Status: Open

### IP-20261216-05: Send to a TV: a pairing code from anywhere hands a full church sign-in and the display key
- Severity: Medium
- Where: worker/src/tv.js:97 (pair, no session) and :154-166 (approve) (commit d7fb13b)
- What: Anyone can ask for a real code. If they get a leader to type it at /tv/send (a text, a fake "TV setup"), `collect` gives them a normal session and the display key. The pairing already records the network (`net`) but approve never compares it with the leader's.
- Why it matters: That session can do anything a signed-in device can, including reading names on the live channel and registering a print station (which is sent the sealed roster with medical notes).
- Suggested fix: In approve, compare the approver's network with `p.net`; if they differ, answer `different-network` and have the phone page ask a clear second question. Consider marking TV sessions so they can be signed out on their own.
- Status: Open

### IP-20261216-06: The Tuesday batch also reads the household export when Grand Prix sign-ups are open, uncounted by the tests
- Severity: Medium
- Where: worker/src/stationfeeds.js:447-452 `readRoster` (commit 4e55ff5), called by the batch's roster step
- What: The batch passes its own client to `feeds.readRoster`, which also calls `householdGroups` while the Grand Prix key exists and sign-ups are open. The batch already reads the household export monthly itself (`readFamilies`), so on some Tuesdays it is read twice. `batch.test.js` never wires `gpLookup`, so its request count misses it.
- Why it matters: Works against TwoTimTwo's request ("only sniff what you need") and the documented "about 18 a week".
- Suggested fix: In batch mode build the groups from the kept `batch:families` copy and skip the live read; add a batch test with `gpLookup` wired.
- Status: Open

### IP-20261216-07: The Grand Prix index build may be too heavy for one alarm turn
- Severity: Medium
- Where: worker/src/gplookup.js `takeRoster`, sealing at about :503-507 (commits 3440813, 4e55ff5, 53b9a14)
- What: One build makes an ECDH key and key agreement per child and per parent, plus HKDF and AES per name form (every nickname), all in one turn; the digest shortcut skips only the storage writes. Not measured.
- Why it matters: The free plan's CPU limit could cut the turn off, and in batch mode that is inside the Tuesday roster step. The repo's own rule is one seal per alarm tick (`adopt.js`).
- Suggested fix: Seal only when the digest changed, and spread the sealing over several turns. Measure one build with a full roster first.
- Status: Open

### IP-20261216-08: The check-in extension's new fixed id needs checking on the desk laptop
- Severity: Medium
- Where: printer/extension/manifest.json `key`, printer/print-server/security.js:370 `EXTENSION_ID`, printer/electron-app/src/extension-sync.js `installExtension` (commit b0d1af4)
- What: Since 10.0.0 the folder held a stub manifest with no `key`, so Chrome registered that unpacked extension under an id taken from its path. 12.10.0 writes a manifest with a `key`, and the print server lets in only the key's id. Whether Chrome now uses the key's id or keeps the old one could not be checked here.
- Why it matters: If the ids differ, every check-in made on TwoTimTwo's own page gets a 403 from the print server and prints no label, with no message anywhere (no log line for a refused origin).
- Suggested fix: Look at the id in chrome://extensions on the desk laptop once. Add a log line when POST /print is refused for its origin.
- Status: Open

### IP-20261216-09: Batch mode leaves several features failing quietly, and CLAUDE.md does not say so
- Severity: Low
- Where: worker/src/givershares.js:136 (Hand out shares), worker/src/topup.js (store-night top-up), worker/src/gpemails.js:429 `householdId`; CLAUDE.md "Current state" ("the sync Worker is the one TwoTimTwo client (one read every 5 s...)") and the public website claims line ("no Chrome extension since 10.0.0")
- What: These all use the gated client, so every try fails with `batch-only` while batch mode is on. The pages do not say the feature is off, and CLAUDE.md still describes them as working.
- Why it matters: A leader taps Give or Add to TwoTimTwo and gets a failure with no reason.
- Suggested fix: Owner's call per feature: say "off in batch mode" on the page (and hide the button), or route it through the batch. Update CLAUDE.md "Current state" and the website claims line.
- Status: Open

### IP-20261216-10: Grand Prix: a season moved to the next year leaves the old season's copies behind
- Severity: Low
- Where: worker/src/grandprix.js `purge()`/`clear()` about :495-510; season id from `race.date.slice(0, 4)` in shared/grandPrix.js:125 (commit c2ff98b)
- What: Purge, clear and gpnotme work only on the current season id. A race date moved into another year before the 60-day purge leaves `gp:list:<old>` and its sealed copies for good, and closes every family's link.
- Why it matters: Breaks "Deleted for real"; done mid-season it also breaks every private link.
- Suggested fix: Refuse a year change while the old list has entries before its purge day, or purge every `gp:list:*` past its own purge date.
- Status: Open

### IP-20261216-11: The printer reset's request folder can be swapped for a link after setup
- Severity: Low
- Where: printer/print-server/printer-repair.js:240-244 (setup ACL) and :148-157, :192-194 (the SYSTEM script) (commit 9d96cb8)
- What: The "is this a link?" check runs once, at setup. Users then have Modify (including delete) on the ProgramData request folder, so any user can later replace it with a junction; the SYSTEM script reads `request.json` from it and writes exception text into a `result.json` users can read.
- Why it matters: A narrow way for a standard user on the laptop to read parts of files only SYSTEM can read. The script itself stays safe in Program Files.
- Suggested fix: In the SYSTEM script refuse a reparse point for the folder and the file, and write only fixed words into `steps`. Give Users create and write only on the folder, no delete.
- Status: Open

### IP-20261216-13: Send to a TV: a failed approve leaves the TV's code taken until it runs out
- Severity: Low
- Where: worker/src/tv.js:120-126 `find`, :158-163 (commit d7fb13b)
- What: `taken` is set before the awaits; if minting the session or the display key fails, it stays taken. The TV waits up to 10 minutes and a retyped code counts as a wrong one.
- Suggested fix: try/catch around the approve, `p.taken = false` on failure.
- Status: Open

### IP-20261216-14: Grand Prix: two "This wasn't me" taps at once send the emails twice
- Severity: Low
- Where: worker/src/gpnotme.js:223-235 `handle` (commit 9cc90ce)
- What: `rec.done` is checked before several awaits and the link is marked used after them. The second cancel stops itself, but the emails and the alert go twice.
- Suggested fix: Claim the link id in a memory set before the first await.
- Status: Open

### IP-20261216-15: Grand Prix: after sign-ups close, a family with a "given at check-in" racer cannot change anything
- Severity: Low
- Where: worker/src/grandprix.js:378-383 (commit b89a6ad)
- What: A racer with no car number can only be sent as `car: null`, which counts as an added racer, and adding is refused after the close.
- Suggested fix: Send racers by position, or count a kept no-number racer as kept.
- Status: Open

### IP-20261216-16: Store writes (off now) would pass the batch's request cap and report unsent posts as "unknown"
- Severity: Low
- Where: worker/src/batch.js:93 `STORE_WRITES_MAX` 15, about :905; worker/src/twotimtwo.js:1211-1216 (commit 3cd300b)
- What: Each store write costs two requests, so the 25 cap is reached after about 8 children; the rest are refused unsent but marked `read-failed`, and a refused post comes back `unknown`.
- Suggested fix: Before each child check that two requests are left and stop unmarked; map `batch-only` to `refused`. Matters only once `STORE_WRITES = "on"`.
- Status: Open

### IP-20261216-17: Small leftovers: the TV page's CSP, the privacy page, a calendar read and a stored name
- Severity: Low
- Where: site/lib/securityHeaders.js:182-188 `tvSendPolicy`; site/privacy/index.html; worker/src/batch.js:671; worker/src/gpemails.js `note`
- What: (a) /tv/send/ allows all of `https://www.gstatic.com` for scripts on a page that holds the session; only the Cast sender paths are needed. (b) The privacy page does not say a paired TV keeps a church sign-in and the display key in its own storage. (c) The batch's calendar read uses the plain fetch, not the batch client, so it is not counted or day-gated (only runs Tuesday). (d) The new-family-email box holds the child's full name under the Worker's own key, where CLAUDE.md says it is sealed to the Grand Prix key.
- Suggested fix: Narrow (a) to the sender paths; add one sentence for (b); count (c) in the batch client; drop the name from (d)'s box or correct CLAUDE.md.
- Status: Open

### IP-20261111-08: The home page film is out of date and cannot be rebuilt as it stands
- Severity: Medium
- Where: printer/reel/shots.mjs:157 and :163, printer/reel/film/film.js:507 (after commits 50200cd, 40c79c2)
- What: The film's recipe still films the BARF Night poster, which was deleted, and asks for 9 seconds of an intro video that is now 8 seconds. The committed film still shows that poster and the old 3D intro.
- Why it matters: The public home page shows things the lobby no longer does. A rebuild today would film ordinary slides and label them BARF Night, with no error.
- Suggested fix: Remove the BARF shot and its cut, set the intro to 8 seconds and re-pick its moment, then the owner runs `npm run reel` (it needs his music file).
- Status: Open. The recipe is fixed (2082381). The film itself is still the old one until the owner runs `npm run reel` with his music file.

## Closed findings

### IP-20261216-12: CLAUDE.md's printer section still says the check-in extension is deleted
- Severity: Low
- Where: CLAUDE.md printer "Purpose" and "Online-only server" (after commit b0d1af4)
- What: Two lines said the extension was deleted in 10.0.0 and that `isAllowedOrigin` admits no `chrome-extension://` origin; 12.10.0 brought it back and admits its one origin on POST /print from loopback.
- Why it matters: The next session would trust the wrong picture of who may call the print server.
- Suggested fix: Say it came back in 12.10.0 and name `EXTENSION_ID` / `extensionRoute`.
- Status: Fixed in 97e72b5

### IP-20261209-01: A game bracket's win or undo can land on the next bracket
- Severity: Medium
- Where: worker/src/scoreboard.js:234 (`bracketWin`), :256 (`bracketUndo`); lobby/src/scoreboard/main.js:688 (`dropBracketTaps`) (commits 5a3282e, d352c4e, ae2704e)
- What: A win or undo tap carries only the club, the match and the team, and the Worker applies it to whatever bracket is running for that club. Match ids are tree positions, so they repeat in every new bracket. The phone keeps the tap that is on its way when a new bracket starts (by design, ae2704e), and a lost answer keeps a tap first in line to be sent again.
- Why it matters: A win whose answer was lost, or one sent while Start was waiting, can decide the same-named match of the NEW bracket in front of the room, even play the champion film. The leader can undo it, but on the wall.
- Suggested fix: Send the bracket's `id` with every win and undo; the Worker refuses one whose id is not the running bracket's (409 `stale`, final, not retried). Add a Worker test.
- Status: Fixed in ab80726.

### IP-20261209-02: The invite's "Suggest a friendlier email" flattens the email and sends the invite link to the AI
- Severity: Medium
- Where: worker/src/wording.js:375 (`line(b.text, ...)`) and :141-144 (`pickSuggestions`); site/cast/desk/desk.js:1066-1072 (commits aad0388, 3ff3138)
- What: The `invite` kind is a multi-line email, but the Worker squashes the text to one line before it asks the model and squashes every answer the same way. The body sent to the model also holds the whole `#invite=<token>` link.
- Why it matters: Any wording the director picks becomes one paragraph with the link run into a sentence. And the invite token, which CLAUDE.md says is shown once and never logged, leaves the Worker in an AI prompt.
- Suggested fix: On the page, swap the link for a placeholder such as `[LINK]` before sending and put it back after (`inviteKeepsLink` checks the placeholder). In the Worker, use `lines()` for the `invite` kind, on the way in and out.
- Status: Fixed in fb1d758.

### IP-20261209-03: The invite's PowerPoint route runs outside the invite's turn and can wipe a new upload from the record
- Severity: Medium
- Where: worker/src/castinvite.js:555-563 (route `POST /v1/cast/invite/convert`) and :368-377 (`charge`) (commits 3b256ed, fbff15d)
- What: The route is not wrapped in `serial`, unlike the other invite writes. `charge` reads the invite record and writes it back whole after an await, so a file that finished in between is dropped from the record. If the invite is cancelled between the holder check and the read, `fresh` is null and `roomFor(null, ...)` throws, a 500 instead of the calm "cancelled" answer. The hourly count is checked and bumped across awaits too.
- Why it matters: Narrow (a PowerPoint and another file finishing together), but the lost item's file is later swept as unowned while its plan entry stays, pointing at nothing on the presenter's night.
- Suggested fix: Run the route body in `v().serial(...)`, answer a missing record with the usual gone answer, and let `charge` change only `sent` on the record it reads inside the turn. Add a test of a convert beside an upload finishing.
- Status: Fixed in 44d26d0.

### IP-20261209-04: The children's-name screen can use more CPU than the free plan gives one request
- Severity: Medium
- Where: worker/src/wording.js:310-330 (`NameScreen.mentions`), :253 (`fingerprint`) (commits aad0388, 5923cd0)
- What: The screen runs a SHA-256 for each word's forms and for each pair of neighbouring words (up to four pairs). A proofread may be 8,000 characters (`PROOF_TEXT_MAX`), about 1,400 words, so several thousand digests. Measured in Node here: 6,000 such digests took about 110 ms of CPU.
- Why it matters: The free plan allows 10 ms of CPU a request (the rule CLAUDE.md works to elsewhere). A long newsletter's "Check spelling and grammar" on the Print tool or a long club email can fail, and a Durable Object stopped for CPU drops every screen's live connection for a moment.
- Suggested fix: Hash each distinct word and pair once (collect them in a Set first), and hash a pair only when its first word starts with a capital, as a first name must. Measure a 8,000-character text in the Worker's own test.
- Status: Fixed in 180d576. Each distinct word and pair is hashed once; a pair only when its first word is a child's first name or one letter (not only capitalised words: the existing test that refuses "liam stone" in lowercase stays).

### IP-20261209-05: The visual-baselines workflow pushes whatever branch it was started on onto main
- Severity: Medium
- Where: .github/workflows/lobby-update-snapshots.yml (commit job checkout, `uses: ./.github/actions/push-main`) (commit e21ea3f)
- What: The workflow used to push back to the branch it ran on (`HEAD:${GITHUB_REF_NAME}`). It now uses the shared push-main action, which pushes `HEAD:main` and rebases onto main on a refusal, while the checkout is still the branch it was started from.
- Why it matters: Started by hand from any other branch, it puts that branch's unreviewed commits on main, with no CI first. Hand-started only, so narrow.
- Suggested fix: Add `if: github.ref == 'refs/heads/main'` to the jobs (or `ref: main` to both checkouts). The calendar and lesson bots could take the same guard.
- Status: Fixed in 4c515e0.

### IP-20261209-06: The Church events slide needs the calendar feed to show
- Severity: Low
- Where: lobby/src/lib/promos.js:254 (`buildPromoSlot`) (commit 6c3cf68)
- What: `buildPromoSlot` returns null when the calendar feed is empty before it looks at the church events list, which comes from the Worker and needs no feed.
- Why it matters: A screen with no calendar feed never shows the Church events slide, though CLAUDE.md says it shows while any event is ahead.
- Suggested fix: Build the church events descriptor before the feed check, or skip the check when `churchEvents` is given (the check is for the counting posters).
- Status: Fixed in 305023b.

### IP-20261209-07: An invite's unfinished uploads do not count against its space
- Severity: Low
- Where: worker/src/castinvite.js:337-347 (`capsFor`) (commit 3b256ed)
- What: The caps count finished items only. An upload that is started and never finished is limited only by 600 MB a day per invite, and the cron that removes quiet ones runs every 6 hours.
- Why it matters: Across midnight one invite link could hold about 1.2 GB of parts, five links several GB, past the "under 2 GB" routes.md promises, in the same storage the check-in night uses.
- Suggested fix: Count started-but-unfinished uploads in `capsFor`.
- Status: Fixed in a9207bc.

### IP-20261209-11: Five name tag pictures are drawn but never compared
- Severity: Low
- Where: printer/scripts/test-label-golden.cjs:519; printer/scripts/__label_baselines__/ (commit b30b64a)
- What: The Backwards Night baselines (`backwards`, `leader-backwards`) were deleted and three `doodles-christmas*` cases were added with none. A missing baseline is written and the case passes, so on every fresh CI checkout these five are never compared.
- Why it matters: A change in how a Backwards Night or Christmas tag is drawn would pass unnoticed. CLAUDE.md says so, but two comparisons that existed were lost.
- Suggested fix: Make the five baselines on the Linux font stack CI uses, look at them, and commit them.
- Status: Fixed in 94a76da.

### IP-20261209-12: The vision model's one-time "agree" call is not charged to the AI budget
- Severity: Low
- Where: worker/src/wording.js:487-490 (commit aad0388)
- What: The license call runs after every restart (`agreed` is memory only) and is never charged to `HELPER_NEURONS_PER_DAY`.
- Why it matters: A few neurons each time, so only a bookkeeping gap against the free 10,000.
- Suggested fix: Charge it like any call, or pass a small `max_tokens`.
- Status: Fixed in 5c9734e.

### IP-20261209-08: CLAUDE.md says the writing helper has 60 calls a day
- Severity: Low
- Where: CLAUDE.md lobby "Church events" (commit 15e96fd)
- What: The line said "60 calls a day church-wide"; the code and the root "The writing helper" section use one budget of 7,000 neurons a day.
- Status: Fixed in d7c2011

### IP-20261209-09: CLAUDE.md says Clicker mode still needs a release
- Severity: Low
- Where: CLAUDE.md Cast "Clicker mode" (commit 2c0a554)
- What: It shipped in KVBC Awana 12.3.0 (f802d90).
- Status: Fixed in 5920189

### IP-20261209-10: The tag doodles comment names the holly that was dropped
- Severity: Low
- Where: printer/print-server/server/label-render.js:294 (commit b30b64a)
- What: The Christmas set is snowflake, star, candy cane and ornament (`doodles.json`).
- Status: Fixed in 4f6c929

### IP-20261202-01: Speaker notes go to the TV and to any visiting presenter
- Severity: High
- Where: worker/src/slides.js:551 and :554 (commit c00bc66)
- What: `GET /v1/cast/screen/slides/:id` (the TV) and `GET /v1/cast/slides/:id` (a presenter's code token) both answer the whole deck with every slide's `notes`. The format doc says notes are "never on the TV", and the editor says "Only on this computer".
- Why it matters: A one-time visitor who joins with the six-digit code reads the plan's deck ids from `/v1/cast/state` and can then read every saved slideshow's notes. The TV page receives them too.
- Suggested fix: In `mountSlides`, take `notes` off every slide before answering the screen and presenter routes; only the desk route keeps them. Add a test.
- Status: Fixed in 033d9ee

### IP-20261202-02: A phone's PowerPoint is opened in the lobby PC's own PowerPoint with no check for outside links
- Severity: High
- Where: printer/electron-app/src/display/slides-local.js:75 and `convertRemote` (commit 5a5339f)
- What: A .pptx uploaded by anyone holding the TV code is opened through PowerPoint's COM object and saved as PDF. Nothing looks for `TargetMode="External"` links first (only pptx-notes.js reads them, to skip them).
- Why it matters: A picture linked to a `\\server\file` address makes Windows connect out over SMB while drawing the PDF and hand over the lobby user's Windows password hash. That is the same leak KVBC Awana 11.6.1 closed for printer names.
- Suggested fix: Before `exportPdf` (and the desk's `convertSlides`), read every `*.rels` with the zip reader in pptx-notes.js; any external target = `SlidesFailure('type')`, so the cloud job (sandboxed, no network) makes the slides instead. Add a test.
- Status: Fixed in a6e97f0 (KVBC Awana 12.3.1). Web and email hyperlinks are allowed; an old binary .ppt chosen for Import a PowerPoint cannot be read this way and has no cloud fallback, so since 2026-12-07 (owner's decision, PRT2-SEC-01) the desk is asked first, in a Windows box ("Open anyway" / "Cancel", Cancel the default), and Cancel answers `cancelled`; nothing is opened until it says yes

### IP-20261202-03: Quitting or updating the app with Cast on brings up "Turn Cast off?" and stops the app
- Severity: Medium
- Where: printer/electron-app/src/display/cast-desk.js:154 (commits 1cdb3c5, d3677c8); display.js:1510 and :1525
- What: The control window skips its box only on cast-desk.js's own `closingByApp`. `display.beforeQuit()` and `prepareInstall()` set display.js's separate flag and never close the desk first, so an update's `app.quit()` closes the desk window as if by hand.
- Why it matters: The box is synchronous: the whole main process (print server included, on a computer with both roles) waits for a person at an unattended PC. "Keep Cast on" cancels the quit and the update; "Turn Cast off" saves Cast off.
- Suggested fix: Close the desk with `castDesk.close()` (or a `quitting()` flag) in `beforeQuit` and `prepareInstall`, or skip the box when `app.isQuitting`. Add a test.
- Status: Fixed in 6e65b8a (KVBC Awana 12.3.1)

### IP-20261202-04: ESV text in slideshows has no limit
- Severity: Medium
- Where: shared/castSlides.js:295 `cleanScripture` (commit 7f05af7), worker/src/slides.js (c00bc66)
- What: A deck's Scripture item may be ESV with up to 40 pages of 900 characters, in each of up to 200 decks, kept for good. routes.md 10.24 shares Crossway's 500 verses between the cache, the Sparks buttons, the Cast plan and the TVs; slideshows are not counted.
- Why it matters: Crossway's terms (CLAUDE.md: "under 500 verses kept in all", "the owner: Keep in mind that we need to follow these guidelines").
- Suggested fix: Count ESV verses across stored decks in `Slides.cleanDeck` and refuse past a share given to slideshows in routes.md 10.24, or allow only the KJV in decks.
- Status: Fixed in 53b040e (slideshows share 50 ESV verses; the Worker cache drops to 100)

### IP-20261202-05: The deploy job can run past its time limit, and then the site is not published
- Severity: Medium
- Where: .github/workflows/ci.yml:680-710 (commit d4b0fff)
- What: "Is the new Worker the one answering?" runs before "Publish the site". `wait_for` now loops 60 times of up to 15 s curl plus 5 s sleep, twice: up to about 40 minutes against the job's 30 minute limit. Even a plain stale answer holds the site about 11 minutes.
- Why it matters: A slow or hanging API cancels the job, and neither site publishes. CLAUDE.md says the sites "still publish first".
- Suggested fix: `timeout-minutes: 12` on that step, or move it after both publish steps.
- Status: Fixed in 87ec351

### IP-20261202-06: The local push action can still hand the push token to changed code
- Severity: Medium
- Where: .github/actions/push-main/action.yml:56-90, used by lobby-update-calendar.yml, journey-update-lesson.yml, lobby-update-snapshots.yml (commit b53af99)
- What: `persist-credentials: false` keeps the token out of earlier steps, but `uses: ./.github/actions/push-main` is read from the workspace when the step runs, and its `git commit` and `git rebase` run `.git/hooks` with the token in the environment.
- Why it matters: An npm install script in an earlier step could rewrite the action or plant a hook and get a token that pushes to main, which the 2026-11-29 audit rule forbids.
- Suggested fix: `git -c core.hooksPath=/dev/null` on commit, rebase and push, and check the action file is unchanged (or push from a separate job that only gets the changed file).
- Status: Fixed in a16b5a6 (the bots run npm in a read-only job; a second job with no package pushes)

### IP-20261202-07: Slide editor: leaving while saves are held back loses the last change
- Severity: Medium
- Where: site/cast/desk/slides/editor.js:1831-1846 `leave`, `save` :357-362 (commit 8faeb5e)
- What: After a 429 the state is `saving` or `wait`, not `bad`, so `leave()` closes without asking; `close()` clears the scheduled retry, and `onClose(deck)` puts the unsaved deck in the library as if saved.
- Why it matters: The last edits are lost with no word, and the library shows changes the Worker does not have.
- Suggested fix: Ask "Not saved yet" whenever `!ok` and the state is not `saved`.
- Status: Fixed in de5580b

### IP-20261202-08: A slideshow save does several full passes over a deck of up to 2 MiB
- Severity: Medium
- Where: worker/src/slides.js:262-265 and :353-370 (commit c00bc66); sync.js:360 `slideBuilds`
- What: Each autosave parses the body, reads and parses the stored deck only to compare `rev` (the head has it), cleans, stringifies three times, and cleans again for `deckAssets`. Every plan Next onto a slide reads and cleans the whole deck to count builds.
- Why it matters: A large text-heavy deck could pass the free plan's 10 ms CPU and fail saves (error 1102). Not measured.
- Suggested fix: Compare `head.rev`, parse the stored deck only for a 409, stringify once, take assets from the cleaned deck, and keep build counts per slide in the index.
- Status: Fixed in 55052b9

### IP-20261202-09: Journey: things under the Scripture keep running
- Severity: Low
- Where: journey/src/schedule/33-scripture.js:121-124 (commit 828e35f)
- What: Only a video already playing is paused. During the lesson intro the video is still paused, so the intro starts it under the Scripture with sound; teaching-slide auto-advance keeps stepping underneath.
- Why it matters: CLAUDE.md says nothing under it changes.
- Suggested fix: Cancel or hold the intro and pause auto-advance while `scriptureUp()`.
- Status: Fixed in bf4d992 (an intro video that errors under the Scripture still starts, a known small gap)

### IP-20261202-10: Journey: a failed Scripture lookup is reported under the previous press's id
- Severity: Low
- Where: journey/src/schedule/33-scripture.js:117, 28-phone-remote.js:330 (commit 828e35f)
- What: `showScripture` reads `remoteLast.id` before `remoteCommand` sets it for this press, so a failed lookup goes out tagged with the press before. The test checks only `reason`.
- Why it matters: The phone ties "not found" to the wrong press.
- Suggested fix: Pass `cmd.id` through to `showScripture`, and assert the id in the test.
- Status: Fixed in 9a4ee3e

### IP-20261202-11: Cast plan: a late 2 s read can draw an older plan over an edit
- Severity: Low
- Where: site/cast/plan.js:141-143 `fromRead` (commit 072a1bc)
- What: The page keeps its own plan only while an edit is on its way; a read sent before the edit and answered after it replaces the newer plan for up to 2 s, and the next edit then hits a 409.
- Why it matters: A row seems to vanish for a moment; CLAUDE.md says this never happens.
- Suggested fix: Also keep `before` when the answer's `rev` is older. Add a test.
- Status: Fixed in 0501c5b

### IP-20261202-12: The ESV verse limit is checked after Crossway is asked
- Severity: Low
- Where: worker/src/scripture.js:108 and :139 (commit 8507886)
- What: A long passage within half a book (Psalm 119) is fetched, counted against the 900-an-hour allowance, then refused 400 `too-long`. The presenter route has no per-caller limit.
- Why it matters: A visitor can use up the church's hourly ESV calls.
- Suggested fix: Have `overHalf()` return the verse total and refuse over 60 before the fetch.
- Status: Fixed in daf59ce

### IP-20261202-13: Slide editor: the last try when the window closes is not kept alive
- Severity: Low
- Where: site/cast/desk/slides/editor.js:1864-1872 `onHide`, site/cast/desk/slides/api.js:29-40 (commit 8faeb5e)
- What: The 60,000 character guard matches keepalive's limit, but `api.call` never sets `keepalive`, so the browser drops the PUT as the page goes.
- Why it matters: A change made in the last 1.6 s before Cast turns off is lost.
- Suggested fix: Add a `keepalive` option to `call()` and use it from `onHide`.
- Status: Fixed in edff755

### IP-20261202-14: PowerPoint on the lobby PC: a good export can count as failed, and a hung start is not stopped
- Severity: Low
- Where: printer/electron-app/src/display/slides-local.js:221, deck-import.js:478 (commits 5a5339f, 699c36f)
- What: Success is decided on the child's `exit`, which can come before stdout's last `DONE` line is read; and a PowerPoint that hangs before the script prints its PID is not killed by the 90 s time-out, so later runs think it was already running.
- Why it matters: Slides fall back to the cloud for no reason, or an invisible PowerPoint stays open.
- Suggested fix: Decide on `close`; on time-out with no PID, kill PowerPoint processes that were not running at the start.
- Status: Fixed in 11eadb6 (KVBC Awana 12.3.1)

### IP-20261202-15: Small leftovers in Cast
- Severity: Low
- Where: site/cast/desk/desk.js:126-132 `assetUrl`; worker/src/cast.js:627 and :893 (state reads)
- What: A picture that fails to load once is cached as blank until the desk reloads. Each 2 s state read cleans the whole plan again and sends it twice (`plan` and `lineup`).
- Why it matters: A blank thumbnail for the week; more CPU and bytes per read for a large plan.
- Suggested fix: Forget a failed asset (as api.js:107 does); answer the stored plan as is and send `lineup` only when it fits the old shape.
- Status: Fixed in d34afda (desk) and d4ca39b (Worker; `lineup` is still sent on every read for one release, as CLAUDE.md says)

### IP-20261202-16: CLAUDE.md names app versions 12.1 and 12.2 that were never released
- Severity: Low
- Where: CLAUDE.md "Motion and sound" and "Super simple"; printer/VERSION is 12.0.0 (commits 7ad1ba5, 4c29f17)
- What: CLAUDE.md credits "KVBC Awana 12.1" and "12.2", but VERSION, the feed and changes.md stop at 12.0.0.
- Why it matters: Those commits changed only the site and the Worker (no file under printer/), so the names suggest an app release that does not exist; the next reader cannot tell what the installed app holds.
- Suggested fix: Call them by date in CLAUDE.md (for example "Cast slides, 2026-11-30"), unless the owner means to release them as app versions.
- Status: Fixed in 7ee179e and 7940428

### IP-20261125-02: The game deploy workflow uses Awana's Cloudflare account and token
- Severity: High
- Where: .github/workflows/deploy-port-calamity-city.yml:54 and :60 (commit f0d99402)
- What: A by-hand workflow checks out another repository at any ref, runs `npm ci` with its install scripts, and runs its `wrangler deploy` with this repo's Cloudflare token and account. The new game Worker lives in the same Cloudflare account as the sync Worker.
- Why it matters: The free plan's 100,000 requests a day and the Durable Object allowance are counted for the whole account, so game traffic uses up Awana's budget and check-in could fail on a club night. Code or a package in the other repo also gets a token that can deploy over the Awana Worker. The workflow's own header says it "touches nothing of Awana", and no rule in CLAUDE.md covers it.
- Suggested fix: Owner's call. Safest: deploy the game from its own repo to its own Cloudflare account (or a token scoped to that one Worker). At least add a line to CLAUDE.md's Costs section about the shared allowance.
- Status: Closed, owner's call (2026-11-26): keep sharing Awana's account and token. 8d39cfec (a separate token) was reverted; CLAUDE.md's Costs section records the choice. Do not report again.

## Review log

- 2026-11-11: set up. Starting point 58721b9 (2026-11-03), so the first review covers the week before. No review run yet.
- 2026-11-11: first review, by Fable with four Fable helpers (the owner asked for Fable this once). 58721b9..331b5cc, 171 commits (about 165 without the bots). 22 findings: 1 High, 8 Medium, 13 Low. Fixed 3 (13, 14, 15: stale words in docs and comments). Nothing weakened a privacy rule; no paid-plan risk found.
- 2026-11-11, later: the owner said to build them all. 18 findings fixed the same day (see Closed); IP-08 half done (the film needs the owner's rebuild). Three small follow-ups found while fixing: IP-23, IP-24, IP-25. The club-evening deploy hold was removed at the owner's word (0036b72).
- 2026-11-11, evening: the three follow-ups fixed (IP-23, IP-24, IP-25). Only IP-08 is open: the film needs the owner's rebuild with his music file.
- 2026-11-25: second review (no run on 2026-11-18, so this covers two weeks), by Opus with three Opus helpers and one Haiku helper for the checks. 331b5cc..63144340, 114 commits (72 without the bots and the 2026-11-11 fixes, already reviewed then). 18 findings: 3 High, 7 Medium, 8 Low. Fixed 2 (14, 15: a stale doc line and a stale comment). IP-08 still open. Checks: all pass except one classroom remote test that failed once and passed twice on rerun, and the handbook PDF test, which needs a Chromium this session could not install.
- 2026-11-25, evening: the owner said to fix them all and chose: the game deploy gets its own Cloudflare token (02), On means tonight only (05), the site publishes anyway (18). All 16 fixed on main the same evening (four helpers: one Opus, two Sonnet, one Haiku; each checked and tested before the push: Worker 918, lobby 3150, site 199 tests). Only IP-20261111-08 is open: the film needs the owner's rebuild with his music file. The owner should also check past peek runs made with a sample and delete their logs if a name shows (03), and make the game's own Cloudflare token (02).
- 2026-12-02: third review, by Opus with three Opus helpers and one Haiku helper for the checks. 63144340..203740c, 130 commits (about 92 after the 2026-11-25 fixes already reviewed; almost all Cast: slides, the plan, the editor, Scripture, super simple). 16 findings: 2 High, 6 Medium, 8 Low. Fixed none (none was a doc-only fix). IP-20261111-08 still open. Checks: mirrors, Worker 969, lobby 3205, printer 48 suites + app 304, Journey 293, classroom 84, Cast convert 16 all pass; the site suite failed once on castEditor.test.mjs ("move with the mouse...", 100px for 160px) and passed 19/19 run alone, so it looks timing-dependent under load.
- 2026-12-02, afternoon: the owner said to fix them all. All 16 fixed on main (three Opus helpers in their own worktrees plus the main session; one finding per commit): KVBC Awana 12.3.1 carries 02, 03 and 14. Checks on the combined result: Worker 987, lobby 3205, printer 48 suites + app 332, Journey 295, classroom 84, site 360 of 362 (the two castEditor drag tests that fail the same way on main without these changes). Only IP-20261111-08 is open (the film needs the owner's rebuild). Owner: decide whether Import a PowerPoint should refuse old .ppt files (02).
- 2026-12-09: fourth review, by Opus with three Opus helpers and one Haiku helper for the checks. 203740c..81a8512, 170 commits (about 140 without the bots and the 2026-12-02 fixes already reviewed): church events, brackets, the writing helper, no photos, Cast invites and presenter tools, KVBC Awana 12.3.0 to 12.6.0, and a large 2026-12-07 fix batch. 12 findings: 0 High, 5 Medium, 7 Low. Fixed 3 (08, 09, 10: two stale CLAUDE.md lines and a stale comment). IP-20261111-08 still open. Nothing weakened a privacy rule; no paid-plan risk except the CPU question in 04. Checks on 81a8512: mirrors pass, Worker 1035, lobby 3350, printer 49 suites + app 351, Journey 298, classroom 86, Cast convert 16 all pass; site 394 of 395 (cast.test.mjs "Invite a presenter ... Ready in Coming up" failed under load and passed 66/66 alone). The Haiku helper overstepped (it wrote its own review into this file and reset a working edit); nothing of it was pushed and this entry replaces it.
- 2026-12-10, just after midnight: the owner said to fix them all. All 9 open findings of 2026-12-09 fixed on main (three Opus helpers in their own worktrees plus the main session; one finding per commit). Checks on the combined result: Worker 1057, lobby 3364 (full, before the bracket commit) and the scoreboard, church events and shared suites after it (340), printer 50 suites (the five new label baselines compared), site 409 of 410 (the same Invite a presenter desk test that fails only under load; 66/66 alone, twice). Only IP-20261111-08 is open (the film needs the owner's rebuild).
- 2026-12-16: fifth review, by Opus with three Opus helpers and one Haiku helper for the checks. 81a8512..19da742, 150 commits (about 125 without the bots and the 2026-12-10 fixes already reviewed): Send to a TV and KVBC Awana 12.7.0 to 12.10.0 (printer repair, the extension back), no test prints, pickup switches, the Grand Prix sign-up (most of the week), the pause and batch mode. 17 findings: 2 High, 6 Medium, 9 Low. Fixed 1 (12: two stale CLAUDE.md lines about the extension). IP-20261111-08 still open. Batch mode's gate held everywhere the helpers looked; the Highs are a phone's Send to a TV saving the screen's defaults (01) and the Grand Prix household token (02). Checks on 19da742: mirrors pass, Worker 1246, lobby 3479, printer 52 suites (under the no-print guard), Journey 298, classroom 86, Grand Prix job 23 all pass; site 441 of 443 (castEditor drag/resize and the Invite a presenter desk test, the same Cast desk tests that failed under load in earlier reviews, here also alone).
