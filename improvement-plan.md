# Improvement plan (weekly code review)

Every Wednesday at 6:47 am Eastern a scheduled Claude session (Opus) reviews what
changed in this repo since the last review and writes what it found here. The owner
set this up on 2026-11-11. This file is both the instructions for that review and
its record. It lives on `main`; the next review reads its starting point from here.

## State

- Last review date: 2026-12-09
- Last reviewed commit: 81a8512
- Reviews done: 4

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

### IP-20261209-01: A game bracket's win or undo can land on the next bracket
- Severity: Medium
- Where: worker/src/scoreboard.js:234 (`bracketWin`), :256 (`bracketUndo`); lobby/src/scoreboard/main.js:688 (`dropBracketTaps`) (commits 5a3282e, d352c4e, ae2704e)
- What: A win or undo tap carries only the club, the match and the team, and the Worker applies it to whatever bracket is running for that club. Match ids are tree positions, so they repeat in every new bracket. The phone keeps the tap that is on its way when a new bracket starts (by design, ae2704e), and a lost answer keeps a tap first in line to be sent again.
- Why it matters: A win whose answer was lost, or one sent while Start was waiting, can decide the same-named match of the NEW bracket in front of the room, even play the champion film. The leader can undo it, but on the wall.
- Suggested fix: Send the bracket's `id` with every win and undo; the Worker refuses one whose id is not the running bracket's (409 `stale`, final, not retried). Add a Worker test.
- Status: Open

### IP-20261209-02: The invite's "Suggest a friendlier email" flattens the email and sends the invite link to the AI
- Severity: Medium
- Where: worker/src/wording.js:375 (`line(b.text, ...)`) and :141-144 (`pickSuggestions`); site/cast/desk/desk.js:1066-1072 (commits aad0388, 3ff3138)
- What: The `invite` kind is a multi-line email, but the Worker squashes the text to one line before it asks the model and squashes every answer the same way. The body sent to the model also holds the whole `#invite=<token>` link.
- Why it matters: Any wording the director picks becomes one paragraph with the link run into a sentence. And the invite token, which CLAUDE.md says is shown once and never logged, leaves the Worker in an AI prompt.
- Suggested fix: On the page, swap the link for a placeholder such as `[LINK]` before sending and put it back after (`inviteKeepsLink` checks the placeholder). In the Worker, use `lines()` for the `invite` kind, on the way in and out.
- Status: Open

### IP-20261209-03: The invite's PowerPoint route runs outside the invite's turn and can wipe a new upload from the record
- Severity: Medium
- Where: worker/src/castinvite.js:555-563 (route `POST /v1/cast/invite/convert`) and :368-377 (`charge`) (commits 3b256ed, fbff15d)
- What: The route is not wrapped in `serial`, unlike the other invite writes. `charge` reads the invite record and writes it back whole after an await, so a file that finished in between is dropped from the record. If the invite is cancelled between the holder check and the read, `fresh` is null and `roomFor(null, ...)` throws, a 500 instead of the calm "cancelled" answer. The hourly count is checked and bumped across awaits too.
- Why it matters: Narrow (a PowerPoint and another file finishing together), but the lost item's file is later swept as unowned while its plan entry stays, pointing at nothing on the presenter's night.
- Suggested fix: Run the route body in `v().serial(...)`, answer a missing record with the usual gone answer, and let `charge` change only `sent` on the record it reads inside the turn. Add a test of a convert beside an upload finishing.
- Status: Open

### IP-20261209-04: The children's-name screen can use more CPU than the free plan gives one request
- Severity: Medium
- Where: worker/src/wording.js:310-330 (`NameScreen.mentions`), :253 (`fingerprint`) (commits aad0388, 5923cd0)
- What: The screen runs a SHA-256 for each word's forms and for each pair of neighbouring words (up to four pairs). A proofread may be 8,000 characters (`PROOF_TEXT_MAX`), about 1,400 words, so several thousand digests. Measured in Node here: 6,000 such digests took about 110 ms of CPU.
- Why it matters: The free plan allows 10 ms of CPU a request (the rule CLAUDE.md works to elsewhere). A long newsletter's "Check spelling and grammar" on the Print tool or a long club email can fail, and a Durable Object stopped for CPU drops every screen's live connection for a moment.
- Suggested fix: Hash each distinct word and pair once (collect them in a Set first), and hash a pair only when its first word starts with a capital, as a first name must. Measure a 8,000-character text in the Worker's own test.
- Status: Open

### IP-20261209-05: The visual-baselines workflow pushes whatever branch it was started on onto main
- Severity: Medium
- Where: .github/workflows/lobby-update-snapshots.yml (commit job checkout, `uses: ./.github/actions/push-main`) (commit e21ea3f)
- What: The workflow used to push back to the branch it ran on (`HEAD:${GITHUB_REF_NAME}`). It now uses the shared push-main action, which pushes `HEAD:main` and rebases onto main on a refusal, while the checkout is still the branch it was started from.
- Why it matters: Started by hand from any other branch, it puts that branch's unreviewed commits on main, with no CI first. Hand-started only, so narrow.
- Suggested fix: Add `if: github.ref == 'refs/heads/main'` to the jobs (or `ref: main` to both checkouts). The calendar and lesson bots could take the same guard.
- Status: Open

### IP-20261209-06: The Church events slide needs the calendar feed to show
- Severity: Low
- Where: lobby/src/lib/promos.js:254 (`buildPromoSlot`) (commit 6c3cf68)
- What: `buildPromoSlot` returns null when the calendar feed is empty before it looks at the church events list, which comes from the Worker and needs no feed.
- Why it matters: A screen with no calendar feed never shows the Church events slide, though CLAUDE.md says it shows while any event is ahead.
- Suggested fix: Build the church events descriptor before the feed check, or skip the check when `churchEvents` is given (the check is for the counting posters).
- Status: Open

### IP-20261209-07: An invite's unfinished uploads do not count against its space
- Severity: Low
- Where: worker/src/castinvite.js:337-347 (`capsFor`) (commit 3b256ed)
- What: The caps count finished items only. An upload that is started and never finished is limited only by 600 MB a day per invite, and the cron that removes quiet ones runs every 6 hours.
- Why it matters: Across midnight one invite link could hold about 1.2 GB of parts, five links several GB, past the "under 2 GB" routes.md promises, in the same storage the check-in night uses.
- Suggested fix: Count started-but-unfinished uploads in `capsFor`.
- Status: Open

### IP-20261209-11: Five name tag pictures are drawn but never compared
- Severity: Low
- Where: printer/scripts/test-label-golden.cjs:519; printer/scripts/__label_baselines__/ (commit b30b64a)
- What: The Backwards Night baselines (`backwards`, `leader-backwards`) were deleted and three `doodles-christmas*` cases were added with none. A missing baseline is written and the case passes, so on every fresh CI checkout these five are never compared.
- Why it matters: A change in how a Backwards Night or Christmas tag is drawn would pass unnoticed. CLAUDE.md says so, but two comparisons that existed were lost.
- Suggested fix: Make the five baselines on the Linux font stack CI uses, look at them, and commit them.
- Status: Open

### IP-20261209-12: The vision model's one-time "agree" call is not charged to the AI budget
- Severity: Low
- Where: worker/src/wording.js:487-490 (commit aad0388)
- What: The license call runs after every restart (`agreed` is memory only) and is never charged to `HELPER_NEURONS_PER_DAY`.
- Why it matters: A few neurons each time, so only a bookkeeping gap against the free 10,000.
- Suggested fix: Charge it like any call, or pass a small `max_tokens`.
- Status: Open

### IP-20261111-08: The home page film is out of date and cannot be rebuilt as it stands
- Severity: Medium
- Where: printer/reel/shots.mjs:157 and :163, printer/reel/film/film.js:507 (after commits 50200cd, 40c79c2)
- What: The film's recipe still films the BARF Night poster, which was deleted, and asks for 9 seconds of an intro video that is now 8 seconds. The committed film still shows that poster and the old 3D intro.
- Why it matters: The public home page shows things the lobby no longer does. A rebuild today would film ordinary slides and label them BARF Night, with no error.
- Suggested fix: Remove the BARF shot and its cut, set the intro to 8 seconds and re-pick its moment, then the owner runs `npm run reel` (it needs his music file).
- Status: Open. The recipe is fixed (2082381). The film itself is still the old one until the owner runs `npm run reel` with his music file.

## Closed findings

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

### IP-20261125-01: Send later: one error in a waiting email's step wakes the Worker every second, for good
- Severity: High
- Where: worker/src/clubmail.js:1139 `tick` catch, :1077 `arm` (commit 12f9f43a)
- What: When a step throws, the catch does not move that email's `wakeAt` forward, so `arm` sets the alarm 1 second ahead again, every time. One known trigger: a file whose pieces were deleted by a cancel (IP-20261125-04) makes the step throw on every try.
- Why it matters: About 86,000 extra Durable Object wake-ups a day, on top of normal use, against the free plan's 100,000 requests a day. If the budget runs out on a club night, check-in and the screens stop working until the next day.
- Suggested fix: In the catch, push `x.wakeAt` out (the same back-off as a failed step) and count it as a try, so 8 throws give up and mail the sender. Add a test with a step that throws.
- Status: Fixed in f9bea32c

### IP-20261125-02: The game deploy workflow uses Awana's Cloudflare account and token
- Severity: High
- Where: .github/workflows/deploy-port-calamity-city.yml:54 and :60 (commit f0d99402)
- What: A by-hand workflow checks out another repository at any ref, runs `npm ci` with its install scripts, and runs its `wrangler deploy` with this repo's Cloudflare token and account. The new game Worker lives in the same Cloudflare account as the sync Worker.
- Why it matters: The free plan's 100,000 requests a day and the Durable Object allowance are counted for the whole account, so game traffic uses up Awana's budget and check-in could fail on a club night. Code or a package in the other repo also gets a token that can deploy over the Awana Worker. The workflow's own header says it "touches nothing of Awana", and no rule in CLAUDE.md covers it.
- Suggested fix: Owner's call. Safest: deploy the game from its own repo to its own Cloudflare account (or a token scoped to that one Worker). At least add a line to CLAUDE.md's Costs section about the shared allowance.
- Status: Closed, owner's call (2026-11-26): keep sharing Awana's account and token. 8d39cfec (a separate token) was reverted; CLAUDE.md's Costs section records the choice. Do not report again.

### IP-20261125-03: The TwoTimTwo peek can print a child's name in a public Actions log
- Severity: High
- Where: worker/src/peek.js:150-154 and `pageShapeOf` :56-58, .github/workflows/twotimtwo-peek.yml:49 (commits ec95f788, de33b413)
- What: Only `/clubber/special_shekel` is cut down to yes/no answers. With `sample=clubber_id` on `/meeting/formClubberShekels`, which is also one real child's page, the answer has every heading, legend and `th` text, and `mask` hides only digits. The workflow prints the answer with `jq .`.
- Why it matters: If that page shows the child's name in a heading or a row header (the code's own comment says a one-child page may), a full name goes into a public GitHub log. routes.md 10.21 says never a name. Not confirmed against TwoTimTwo's real page; the guard is just missing in the code.
- Suggested fix: Treat any `sample` request as a one-child page: answer only the yes/no facts and field names, never headings, `th` or button words. Owner: look over any past peek runs made with a sample and delete their logs if a name shows.
- Status: Fixed in 90591323

### IP-20261125-04: Send later: Cancel can be undone, and a new schedule can be lost
- Severity: Medium
- Where: worker/src/clubmail.js:1091-1126 `tick`, :1051 `cancel` (commit 12f9f43a)
- What: `tick` reads the waiting list, then waits on TwoTimTwo and Microsoft during the step, then writes its old copy of the list back and saves the draft again. While the first step runs the line still reads `waiting`, so Cancel is allowed.
- Why it matters: A director who cancels at that moment is told it will not be sent, but the old list and the saved draft come back and the next alarm sends it to parents. A message scheduled during another one's step is overwritten and never sent, with no word to anyone.
- Suggested fix: Mark the line `sending` (and save) before the step starts, and after the step read the list again and change only that line. Skip the save if the waiting copy was deleted. Add a test that cancels during a step.
- Status: Fixed in b2349725

### IP-20261125-05: Store night "On" never turns itself off, and now gives real shares every club night
- Severity: Medium
- Where: worker/src/shares.js:163-166 `active`, worker/src/topup.js:135 and :229, lobby/src/components/settings/StoreNightCard.jsx:13 (commits fc1d7d09, 8855f9b3)
- What: The card's On hint says "tonight", but `store:mode` stays `on` until someone changes it. Since the top-up was added, On also tops up every checked-in child under 10 in TwoTimTwo.
- Why it matters: If On is left from one store night, every later club night quietly gives shares in TwoTimTwo, which has no undo. Backwards Night's On (worker/src/theme.js) stays on the same way.
- Suggested fix: Store the date with On and treat it as Automatic once that date has passed (the same for Backwards Night), or change the hint so it does not say "tonight". Owner's call which.
- Status: Fixed in 54bfa557 (owner 2026-11-25: On is for tonight only)

### IP-20261125-06: Hand out shares: a slow give can be given twice
- Severity: Medium
- Where: site/tools/shares/app.js:16 and :161-173, worker/src/givershares.js:110-128, site/tools/shares/logic.js:51 (commit 2c618641)
- What: The page gives up on a request after 60 s and sends it again with the same key, but a give can take longer than that (two queued TwoTimTwo reads plus the post). The retry then gets `outcome: 'posting'`, which `resultWords` shows as "Could not reach TwoTimTwo: try again", and the child stays ticked. If both requests arrive before the mark, both post.
- Why it matters: The owner presses Give again (a new key) and the child gets the shares twice in TwoTimTwo.
- Suggested fix: Words for `posting` ("Still going: look in TwoTimTwo before giving again") and untick the child for it. In the Worker, check the mark again right before marking `posting`. Add a test for two requests at once.
- Status: Fixed in 7833e8eb

### IP-20261125-07: Send later gets past the 6 emails a day limit
- Severity: Medium
- Where: worker/src/clubmail.js:774-778 `begin`, :1021 `later`, :1088 `tick` (commit 12f9f43a)
- What: The daily limit is checked only when a send starts by hand. `later` and the alarm's steps never check it.
- Why it matters: A director can send 6 by hand and still schedule more, so parents can get more than the rule allows in a day.
- Suggested fix: Check the limit in `later` and again before the alarm's first step, counting the sends due that day. Add a test.
- Status: Fixed in a9b6dcb3 (a rolling 24 hours, the same as the by-hand check)

### IP-20261125-08: A long list stopped partway is reported as not sent
- Severity: Medium
- Where: worker/src/clubmail.js:1133-1135 `giveUp`, :895 batches (commits b82461ed, 12f9f43a)
- What: If batch 1 of a list over 450 fails 8 times after batch 0 went out, the sender is mailed that the email "was NOT sent to parents" and told to send it again. No log line is written.
- Why it matters: Sending again gives the first 450 parents a second copy, and the day's count misses the send.
- Suggested fix: When `run.batch` is above 0, say how many messages went and do not advise sending again; write a log line for what went.
- Status: Fixed in babd87ac

### IP-20261125-09: GAME ON! can stay over the scoreboard
- Severity: Medium
- Where: lobby/src/presentation/views/ScoringView.jsx:157-165 and :263 (commit b4b75ef6)
- What: `intro` starts true when low power is off. If low power turns on while a winner film is still playing (`held`), the effect later returns before its timer, so `intro` is never set back to false, and the banner draws whenever `intro` is true.
- Why it matters: The full-wall GAME ON! banner covers the scores on the gym projector until the club changes.
- Suggested fix: When `lowPower`, call `setIntro(false)` before returning (or draw the banner only when `intro && !lowPower`). Add the case to the `held` test.
- Status: Fixed in 609bcf21

### IP-20261125-10: The classroom and Journey screens can stay backwards after Backwards Night
- Severity: Medium
- Where: lobby/src/App.jsx:273-280 (commit f84919ae)
- What: The framed lobby tells its host "off" only if this same copy of the lobby first told it "on". A lobby frame that reloads while the host is backwards never tells it to switch back.
- Why it matters: A classroom or Journey screen left running after Jan 13 keeps its cards backwards until someone reloads that page.
- Suggested fix: When framed, tell the host the current state once when the lobby loads (off included). Add a test in embed.test.js.
- Status: Fixed in cc6ff2bb

### IP-20261125-11: The calendar's store night test matches any word with "store" in it
- Severity: Low
- Where: worker/src/shares.js:46-48 `isStoreTitle`
- What: It uses `/store/i` with no word edges, while TwoTimTwo's page test uses `\bstore\b` and refuses "Restore".
- Why it matters: A club-night church event such as "Restore..." turns on Automatic store night, which now gives shares in TwoTimTwo, not only labels.
- Suggested fix: Use `\bstore\b` in both copies (here and lobby calendarLogic.js `isStoreNight`) with a "Restore" test.
- Status: Fixed in f6a2c26a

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
