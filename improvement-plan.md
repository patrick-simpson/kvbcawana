# Improvement plan (weekly code review)

Every Wednesday at 6:47 am Eastern a scheduled Claude session (Opus) reviews what
changed in this repo since the last review and writes what it found here. The owner
set this up on 2026-11-11. This file is both the instructions for that review and
its record. It lives on `main`; the next review reads its starting point from here.

## State

- Last review date: 2026-12-30
- Last reviewed commit: ff08c8a
- Reviews done: 7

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

### IP-20261230-01: Reprinting a name tag can leave off the child's allergy sign
- Severity: High
- Where: printer/print-server/server/reprint.js:187; the same slip in server/tonight-count.js:129 (older than this week)
- What: The first print finds the child on the roster by clubber id. A reprint looks by first and last name only, though the history row holds the id. A child with a two-word first name is kept in the history split differently from the roster, so the reprint finds nobody and prints no allergy sign, with no message. Tried with the real functions and a made-up "Mary Ann" with a peanut allergy: found by id with NUTS, not found by name. For two children with the same name, the reprint uses the first one's allergies and photo answer.
- Why it matters: A reprinted tag looks like the first one but the warning is gone, on a club night. 13.0.0's help sends volunteers to "Reprint a name tag" more often. The leaders' allergy list can miss the same child.
- Suggested fix: Pass `entry.clubberId` as the third argument at reprint.js:187 and `e.clubberId` at tonight-count.js:129. Add a test that prints and reprints a two-word first name with an allergy. Needs a release.
- Status: Open

### IP-20261230-02: A misspelled EpiPen in Notes gives no allergy sign
- Severity: Medium
- Where: printer/print-server/server/allergies.js:325
- What: Written in the Notes column with no allergen named, "epipin", "carries epipin", "eppi pen" and "epinepherine" print nothing. "epipen" and "epi pin" print ALLERGY. "No nutts" and "tree nits" print nothing either. The Allergies column still prints a sign for all of them.
- Why it matters: labels.md says an EpiPen with nothing named prints ALLERGY. A child who carries one could get a tag with no warning.
- Suggested fix: Widen that one spelling pattern (epi or eppi or eppy, then pen or pin, and any word starting "epineph"), and add these notes to allergy-notes.cjs. Needs a release.
- Status: Open

### IP-20261230-03: Grand Prix: a family that said "This wasn't me" can still be emailed by the same stranger for up to 2 hours
- Severity: Medium
- Where: worker/src/gplookup.js `confirm` and `householdAllowedFor` (older than this week)
- What: Only the lookup checks that a family is blocked. A stranger who looked the child up several times before the block holds several valid household tokens, and `confirm` accepts the next one with a new sign-up. `mailChanged` (new this week) then writes to the family again too.
- Why it matters: The family asked for it to stop and gets "You're signed up" again, up to 3 confirmations a day plus change emails.
- Suggested fix: In `confirm` (before anything is marked) and in `householdAllowedFor`, refuse when `familyState` of the household's picks is `blocked`. Add a test.
- Status: Open

### IP-20261230-04: Grand Prix: a sign-up whose first print job never starts is never in the spreadsheet or Drive, and nothing says so
- Severity: Medium
- Where: worker/src/gpjobs.js `start` (the `busy` answer) and `done` (leader branch); lobby/src/lib/grandPrixPrints.js:32 `driveWords`
- What: Rows and Drive copies are written only by a family's own job. Past the day's print limit, or when the parent closes the page before the upload ends, there is none. A leader then prints the race sheet, the card says it printed, and an empty Drive state shows as nothing.
- Why it matters: The leaders' spreadsheet can miss a racer on a busy sign-up day, with a card that looks fine.
- Suggested fix: Past the limit, accept the first job with no paper in it, so the rows and copies are still written. At the least, show "Not saved to Drive" when a live sign-up has no Drive state.
- Status: Open

### IP-20261230-05: The shutdown switch in Screen settings can turn the computer off before its hours end
- Severity: Medium
- Where: printer/electron-app/src/display/display.js `applyPatch` (commit fb08e10 fixed the other two ways in)
- What: Setup and new hours go through `offAfterHours`. Ticking the switch in the Screen settings window does not, so the stored 8:15 PM is used even when the hours run to 9:00 PM.
- Why it matters: The TV, and the name tags on a computer that also prints, stop at 8:15 PM, 45 minutes early. A two-minute card does offer "Not tonight". Only computers with hours past 8:15 PM are touched.
- Suggested fix: In `applyPatch`, when the switch is turned on and no time was sent, wrap the result in `offAfterHours`. Add that case to display-facts.test.cjs. Needs a release.
- Status: Open

### IP-20261230-06: On a phone, "This page is out of date" covers the check-in page's top bar
- Severity: Medium
- Where: printer/print-server/public/phone.html:197 `.reload-bar` (commit 007f334)
- What: The notice is fixed 8 px from the top, above the top bar and the family page, almost as wide as a phone. It cannot be put away, and after 5 PM the page does not reload itself. Read from the styles, not tried on a phone.
- Why it matters: After a deploy during club, a volunteer must reload in the middle of check-in to reach Check out or the + menu.
- Suggested fix: Place it under the top bar, as `.toast` is, or give it a "Later" button.
- Status: Open

### IP-20261230-07: Grand Prix reminders can name a child who was swapped out
- Severity: Medium
- Where: worker/src/gpreminder.js:544 (`sameCars`)
- What: The names kept for the family's reminders are dropped only when the car numbers change. A racer changed to another child in the same league keeps the number, so the old name stays.
- Why it matters: The build-day and race-week emails tell the family the wrong child is signed up.
- Suggested fix: Drop the kept names when a change says a racer was `renamed`, or a racer with no number was swapped. Add a test.
- Status: Open

### IP-20261230-08: Cast: a late "closing" mark ends the room for real 3 minutes later, with the TV still on
- Severity: Low
- Where: worker/src/cast.js:498 `close({soft})` and :509 (commit 7e6d567)
- What: Only opening the page again clears the mark; the TV's own steady reading does not. A second tab of the TV page that is closed, or an old page's close that arrives after the new page opened, leaves it set. Joining is refused, then the talk and its files are cleared.
- Suggested fix: When the TV reads the room more than about 10 seconds after the mark and still inside the 3 minutes, clear it. Add a test.
- Status: Open

### IP-20261230-09: Grand Prix: a cancel after six changes in a day never reaches the spreadsheet
- Severity: Low
- Where: worker/src/gpjobs.js:568 `cancelled`
- What: The six-a-day limit for changes also stops the cancel job, and nothing tries later. The rows stay "Signed up", though the privacy page says the leaders' copy is marked cancelled.
- Suggested fix: Leave cancels out of the limit: a sign-up can be cancelled only once.
- Status: Open

### IP-20261230-10: Grand Prix: an unfinished print job's sealed data can outlive the season purge
- Severity: Low
- Where: worker/src/gpjobs.js:301 `sweep` and :740 `purged`
- What: `sweep` runs only when another job starts. An upload left halfway, with no job after it, keeps its sealed names and emails in storage after "Clear this season" or the 60-day purge.
- Suggested fix: Call `sweep` from the cron, and delete every leftover job in `purged`.
- Status: Open

### IP-20261230-11: Check-in page: after a second deploy an out-of-date page never reloads by itself
- Severity: Low
- Where: printer/print-server/public/phone.html:3013
- What: Once old, the page looks only for the first new build it heard of. When a later build replaces that one, it never matches, and while idle before 5 PM the page downloads /checkin/ every 20 seconds. No Worker requests; the Reload button works.
- Suggested fix: When old, keep asking version.json every 3 minutes.
- Status: Open

### IP-20261230-12: A failed quiet retry of the print server can bring the big window over the check-in page
- Severity: Low
- Where: printer/electron-app/main.js:1142
- What: The once-a-minute retry does not pass `stay: true`, as the other restarts do. If the start throws (rare; a busy port does not), the window opens and takes the keyboard from whoever is typing.
- Suggested fix: `{ retry: true, stay: true }`, and one test case. Needs a release.
- Status: Open

### IP-20261230-13: The joyful moves: three places where the rules and the code disagree
- Severity: Low
- Where: lobby/src/lib/lobbyJoy.js:44; journey/src/schedule/35-joy.js:25; shared/joy.js:431 and :787
- What: (a) lobby-scene.md says TONIGHT does not turn while a name is up; the code waits for the toss, then turns beside the name. (b) `?lowPower=1` on Journey stops its own moves but not those of the lobby in its frame; the classroom passes the flag on. (c) joy.md says screens use `asFramer` and `shove`; none does.
- Suggested fix: (a) Correct the rule, since the code follows joy.md. (b) Set the flag on the frame when the page loads, or say so in journey.md. (c) Delete both with their tests and correct joy.md.
- Status: Open

### IP-20261230-14: Leftovers: unused code, wrong class times and stale comments
- Severity: Low
- Where: printer/print-server/server/printing.js:188-303 and tags.js:225; printer/electron-app/src/display/display.js:1738, src/station.js:16, src/power-hold.js, static/display/configure.html:156, src/display/settings.js:7; worker/src/sync.js:1505
- What: Nothing prints through `printImages` any more, and it lacks the new check for an unclear print. `menuItems`, `stationSummary` and power-hold's `release` have no caller in the app. Screen settings says "Cubbies at 6:30, Sparks at 7:03"; the classroom starts them at 6:00 and 7:00. Comments still say hours from 5:00 PM (settings.js) and addresses gone at build day (sync.js).
- Suggested fix: Delete the unused code with its tests, drop the clock times from that line, correct the comments.
- Status: Open

### IP-20261223-16: Two places in the print server still count any text in the Inactive column as inactive
- Severity: Low
- Where: printer/print-server/server/eligibility.js:226 `twinDisambiguation`; printer/print-server/server/tags.js:86 `dropOffTagFor` (both older than this week; found while checking IP-20261223-04)
- What: Both test the column for any text at all. The Worker now takes a yes only (`shared/photoRelease.js isInactive`).
- Why it matters: If the roster export writes "N" for active children, two children with the same name get no middle initial or birth month on their tags, and brothers and sisters are missing from the drop-off label. Nothing changes if the export leaves the column empty for them.
- Suggested fix: One helper in the print server with the same yes-only rule, used by both, and a test for each with an "N" row. Needs a release.
- Status: Open

### IP-20261216-08: The check-in extension's new fixed id needs checking on the desk laptop
- Severity: Medium
- Where: printer/extension/manifest.json `key`, printer/print-server/security.js:370 `EXTENSION_ID`, printer/electron-app/src/extension-sync.js `installExtension` (commit b0d1af4)
- What: Since 10.0.0 the folder held a stub manifest with no `key`, so Chrome registered that unpacked extension under an id taken from its path. 12.10.0 writes a manifest with a `key`, and the print server lets in only the key's id. Whether Chrome now uses the key's id or keeps the old one could not be checked here.
- Why it matters: If the ids differ, every check-in made on TwoTimTwo's own page gets a 403 from the print server and prints no label, with no message anywhere (no log line for a refused origin).
- Suggested fix: Look at the id in chrome://extensions on the desk laptop once. Add a log line when POST /print is refused for its origin.
- Status: Open. The log line is in (221bb99, KVBC Awana 12.10.1): a refused origin is now logged with the id the server lets in. Still to do: the owner checks the id once in chrome://extensions on the desk laptop.

### IP-20261216-09: Batch mode leaves several features failing quietly, and CLAUDE.md does not say so
- Severity: Low
- Where: worker/src/givershares.js:136 (Hand out shares), worker/src/topup.js (store-night top-up), worker/src/gpemails.js:429 `householdId`; CLAUDE.md "Current state" ("the sync Worker is the one TwoTimTwo client (one read every 5 s...)") and the public website claims line ("no Chrome extension since 10.0.0")
- What: These all use the gated client, so every try fails with `batch-only` while batch mode is on. The pages do not say the feature is off, and CLAUDE.md still describes them as working.
- Why it matters: A leader taps Give or Add to TwoTimTwo and gets a failure with no reason.
- Suggested fix: Owner's call per feature: say "off in batch mode" on the page (and hide the button), or route it through the batch. Update CLAUDE.md "Current state" and the website claims line.
- Status: Open. Hand out shares is done (57fe9d4: the page says giving is off, Give is hidden, the Worker refuses at once). The CLAUDE.md and website lines are corrected (b65dc74). Still open: the store-night top-up and the Grand Prix household lookup.

### IP-20261111-08: The home page film is out of date and cannot be rebuilt as it stands
- Severity: Medium
- Where: printer/reel/shots.mjs:157 and :163, printer/reel/film/film.js:507 (after commits 50200cd, 40c79c2)
- What: The film's recipe still films the BARF Night poster, which was deleted, and asks for 9 seconds of an intro video that is now 8 seconds. The committed film still shows that poster and the old 3D intro.
- Why it matters: The public home page shows things the lobby no longer does. A rebuild today would film ordinary slides and label them BARF Night, with no error.
- Suggested fix: Remove the BARF shot and its cut, set the intro to 8 seconds and re-pick its moment, then the owner runs `npm run reel` (it needs his music file).
- Status: Open. The recipe is fixed (2082381). The film itself is still the old one until the owner runs `npm run reel` with his music file.

## Closed findings

### IP-20261230-15: The docs said the upgrade test had never run
- Severity: Low
- Where: docs/rules/printer.md:32, .github/workflows/release-app.yml (comment)
- What: It ran and passed in the 13.0.0 release (2026-12-27, evening). Both places tie dropping `continue-on-error` to its record.
- Suggested fix: Say it has passed once.
- Status: Fixed in 80f0cff

### IP-20261230-16: Two rules files gave a screen's default hours as 5 to 8 PM
- Severity: Low
- Where: docs/rules/printer-app.md:8, docs/rules/sound-room.md:9
- What: The code (`DEFAULT_HOURS`) has 4:00 to 8:00 PM.
- Suggested fix: Correct both lines.
- Status: Fixed in 48aa254

### IP-20261223-13: No test that the new 6:30 and 7:00 club sweep stays off in low power
- Severity: Low
- Where: lobby/src/presentation/App.jsx `gameChange`, `ColorSweep` (commit e5403b6)
- What: The code gates it on `!lowPowerNow` today, but no App-level test checks it, so the zero-animation rule has nothing guarding this path.
- Suggested fix: One App test: game time A to B with low power on shows no `[data-sweep]`; with it off, exactly one.
- Status: Fixed in the commit whose title ends (IP-20261223-13). New test file lobby/src/presentation/App.clubSweep.test.jsx (App.jsx itself untouched): one sweep with low power off, none with it on; checked by taking the low-power gate out once. The hash is in git log --grep=IP-20261223-13.

### IP-20261223-12: The gym wall's "Turn club on" can fail with no message once its menu is full
- Severity: Low
- Where: lobby/src/presentation/lib/scheduleOverlay.js:28 and :129-133 `holdClubOn` (commits fa171d6, fa21997)
- What: `sanitizeOverlay` keeps the first 30 entries; `holdClubOn` adds its entry last with no limit check, and past dates are never cleared. With 30 old entries the new one is cut off and nothing is saved or shown.
- Suggested fix: Drop past dates on load, and give `holdClubOn` the same check as `addSkipDate`.
- Status: Fixed in the commit whose title ends (IP-20261223-12). scheduleOverlay.js: a full menu lets go of its past dates before adding (done when full rather than on load, so the stored list is not rewritten on every start), and holdClubOn now gives the same "Too many overrides" answer as addSkipDate. A second commit with the same id makes the menu (QuickNav.jsx, the hover panel and the touch sheet) show that answer on the night's own row; it needs 30 dates still to come. The hashes are in git log --grep=IP-20261223-12.

### IP-20261223-11: Stale batch times in Worker comments and the Inactivate days in the docs
- Severity: Low
- Where: worker/src/twotimtwo.js:95 ("Tuesday and Thursday 2 AM Eastern"), worker/src/batch.js:167 (2:05 and 2:01 examples); docs/rules/batch-mode.md:10 and routes.md 10.37 ("5 AM Mon/Tue/Thu/Fri/Sat ... LAST in that morning's batch")
- What: 524217b moved the batch to 5 AM; these lines were left. Batches run only Tuesday and Thursday (`dueRuns`), so the Mon/Fri/Sat Inactivate mornings do not exist yet.
- Suggested fix: Fix the two comments (in `worker/`, so not fixed here) and say in batch-mode.md that Mon/Fri/Sat batches would be new.
- Status: Fixed in the commit whose title ends (IP-20261223-11). The two Worker comments, a third in inactivate.js, routes.md 10.37 and batch-mode.md now say 5 AM and that only Tuesday and Thursday batches exist. The hash is in git log --grep=IP-20261223-11.

### IP-20261223-10: The one-time look can be used up on a Wednesday
- Severity: Low
- Where: worker/src/batch.js:744-746 `lookOnce` (commit eae1528)
- What: The `batch:look` mark is written before the first read. A late Tuesday run that reaches `look` after midnight has every read refused (no-request day) and the look is used up with nothing read.
- Suggested fix: In `lookOnce`, return a skip before marking when today is in `NO_REQUEST_DAYS`.
- Status: Fixed in the commit whose title ends (IP-20261223-10). lookOnce now skips, unmarked, on a Sunday or Wednesday or when the batch's requests are spent (the second case is a small extra); a test. The hash is in git log --grep=IP-20261223-10.

### IP-20261223-09: One Wednesday's attendance has one chance to be recorded
- Severity: Low
- Where: worker/src/batch.js:1056-1061 `THURSDAY_STEPS` `attendance`
- What: Wednesday's check-ins reach `seen_nights` only in Thursday's run between 5 AM and 11 PM. If the run misses that window, the night is kept 9 days but never recorded, and the children who came show as "not seen" on the inactivate list.
- Suggested fix: Also record any kept `batch:night:*` not yet recorded in the next run's first step. It makes no request.
- Status: Fixed in the commit whose title ends (IP-20261223-09). The first step of every run now records any kept night before tonight that is not marked attended (batch.js recordKeptNights; no request); a night is marked once its check-ins are known to be written. The hash is in git log --grep=IP-20261223-09.

### IP-20261223-06: The inactivate list keeps a child who comes back
- Severity: Medium
- Where: worker/src/inactivate.js:96-108 `add`; batch.js `recordCheckIn` (commits 4e6c88d, a287c2a)
- What: A queued child stays "waiting" until the owner cancels, even after checking in, and `add` accepts any roster id without checking the child is still a candidate.
- Why it matters: Nothing is written to TwoTimTwo yet (`writes: 'off'`). Once the Inactivate step is built, a child queued Monday who comes Wednesday would be made inactive after club, against "a check-in reactivates".
- Suggested fix: Drop a waiting id from `inactivate:queue` when the child checks in, and refuse ids that are not in `candidatesFrom(...)`. A test for each.
- Status: Fixed in the commit whose title ends (IP-20261223-06). A check-in now takes the child off the waiting list (Inactivate.dropWaiting, called by batch.js recordCheckIn), and POST /v1/inactivate refuses a child who is not a candidate (and, when the page sends its date as since, one seen on or after it). A second commit with the same id closed what the first left open: a check-in made before the owner ticks the list now counts at once (batch.js keptSeen reads tonight's kept check-ins, which reach the long-term records only on Thursday), and the settings card sends its date. The hashes are in git log --grep=IP-20261223-06.

### IP-20261223-04: Three readers of the roster's Inactive column disagree about "N"
- Severity: Medium
- Where: worker/src/batch.js:304-309 `kidsFromRoster` (strict: only y, yes, true, 1, x, inactive); worker/src/clubmail.js:293 `recipientsByClub` and worker/src/gplookup.js:195 (any value means inactive); worker/test/fixtures.js:150 writes "N" for every active child
- What: If TwoTimTwo's export writes "N" for an active child, as the test fixture assumes, `takeRoster` builds the batch's club mail list with nobody on it, and the Grand Prix lookup leaves every child out. No test runs the fixture roster through `recipientsByClub`.
- Why it matters: Club email in batch mode could quietly reach no parents. The clubmail line predates this week; a287c2a made the strict rule the one that counts elsewhere.
- Suggested fix: One shared `isInactiveCell()` with the strict rule (shared/photoRelease.js already has `isInactive`), used by all three, and a clubmail test with an "N" row. Check one real export's Inactive values first.
- Status: Fixed in the commit whose title ends (IP-20261223-04). One rule now: the Worker's three readers all call shared/photoRelease.js isInactive (a yes only). The print server's two readers are IP-20261223-16. The hash is in git log --grep=IP-20261223-04. Not checked against a real export (the owner said not to read TwoTimTwo): if the real column holds something else for inactive, change isInactive in that one place.

### IP-20261223-03: The site's browser tests still skip in the job that gates the deploy
- Severity: Medium
- Where: .github/workflows/ci.yml:428-459 (`site` job), :466-506 (`windows` job); site/test/grandprixLayout.test.mjs:49-50 (commits 7794906, a25eb01)
- What: Only the Windows job installs Chromium and sets `SITE_BROWSER_TESTS=required`, and that job is not one of the deploy's needs. The Linux `site` job has no Chromium, so the Cast, CSP and Grand Prix layout browser tests skip there, and a25eb01 turned the Grand Prix one from a failure into a skip.
- Why it matters: A Cast TV that goes black, a broken rejoin or a CSP regression fails only the Windows job, and the site deploys anyway.
- Suggested fix: In the `site` job, install Chromium (`npx --prefix lobby playwright install --with-deps chromium`) and set `SITE_BROWSER_TESTS: required` on the test step. Or make `windows` one of the deploy's needs. Update CLAUDE.md "CI and deploy" either way.
- Status: Fixed in the commit whose title ends (IP-20261223-03). The site job now installs Chromium (cached by the Playwright version) and runs the site's tests with SITE_BROWSER_TESTS=required; CLAUDE.md "CI and deploy" says so, and docs/rules/cast.md (a second commit with the same id). The job could only be tried on GitHub's own computers: watch its first run after the push, because the deploy waits for it. That first run (51432495907) failed 16 tests. 13 were castReturn.test.mjs: the site job did not install the Worker's packages (linkedom, parse5); it does now. One, castPlan.test.mjs, was a real fault in the desk's plan: a section's old name was selected a frame after its field took the keys, so quick typing on a slow computer lost its first letters ("Opening" became "pening"); fixed in site/cast/plan.js. The last two, castEditor.test.mjs, were the test's own: it read the slide's place in the one frame between More options opening and the slide being laid out for it; it now waits for that. The hashes are in git log --grep=IP-20261223-03.

### IP-20261223-15: Cast's docs and a comment say the phone page never uses localStorage
- Severity: Low
- Where: docs/rules/cast.md:31, site/cast/app.js:394 (after commit 5e74580)
- What: Since 5e74580 the presenter token is kept in localStorage for up to 8 hours; two lines still said the page never uses it, against cast.md's own later lines.
- Why it matters: A later session could take the old line as the rule and undo the owner's 2026-12-21 choice.
- Suggested fix: Reword both to cover only the version pick.
- Status: Fixed in 66bc69e

### IP-20261216-03: Grand Prix sibling suggestions are off about 6 days in every 14 in batch mode, and "Refresh the family list" does nothing
- Severity: Medium
- Where: worker/src/gplookup.js:65 `GP_LOOKUP_STALE_MS` (8 days), :742 (cron drops the index), :754 refresh route; worker/src/batch.js:81 `ROSTER_EVERY_DAYS` 14 (commits 3440813, 3cd300b, ae322a3)
- What: The index is built only from a roster read, which batch mode makes every 14 days, but it counts as stale and is deleted after 8. `askForRoster` then asks the stations' feed, whose client is refused (`batch-only`), so nothing is read, yet the refresh route answers `asked: true`.
- Why it matters: Families signing up get no sibling suggestions and no on-file confirmation for days at a time while sign-ups are open (until March 6; February 27 since the owner moved build day, 2026-12-27). routes.md 10.31 and CLAUDE.md still say the index is rebuilt from daily reads.
- Suggested fix: While `TWOTIMTWO_ACCESS = "batch"`, keep the index at least 15 days (or until the next batch roster), and have refresh answer `asked: false` with a reason. Update routes.md 10.31.
- Status: Fixed in 8af5677

### IP-20261216-04: Grand Prix print job: one sign-up can be printed twice, and a print mark can be lost
- Severity: Medium
- Where: worker/src/gpjobs.js:299-317 `send` (commit 00dcd3c)
- What: The state is read, then several awaits follow (season, list, the household unwrap, `sealWithKey`) before `st.printed` is checked and written. Two jobs for one sign-up can both pass the check and both dispatch; two sends for different sign-ups can each write back a stale copy and lose the other's mark and counters.
- Why it matters: Breaks "one print per sign-up, ever": a second stack prints downstairs, or a lost mark lets a later job print again.
- Suggested fix: Claim the sign-up in a memory set before the first await, and re-read the state right before marking with no await between check and write (the `doc.js` rule). Or refuse `start` while a print job for that sign-up is open.
- Status: Fixed in 1ccbf78

### IP-20261216-05: Send to a TV: a pairing code from anywhere hands a full church sign-in and the display key
- Severity: Medium
- Where: worker/src/tv.js:97 (pair, no session) and :154-166 (approve) (commit d7fb13b)
- What: Anyone can ask for a real code. If they get a leader to type it at /tv/send (a text, a fake "TV setup"), `collect` gives them a normal session and the display key. The pairing already records the network (`net`) but approve never compares it with the leader's.
- Why it matters: That session can do anything a signed-in device can, including reading names on the live channel and registering a print station (which is sent the sealed roster with medical notes).
- Suggested fix: In approve, compare the approver's network with `p.net`; if they differ, answer `different-network` and have the phone page ask a clear second question. Consider marking TV sessions so they can be signed out on their own.
- Status: Fixed in 8e8c959 (the separate TV session label was left out: not a small change)

### IP-20261216-06: The Tuesday batch also reads the household export when Grand Prix sign-ups are open, uncounted by the tests
- Severity: Medium
- Where: worker/src/stationfeeds.js:447-452 `readRoster` (commit 4e55ff5), called by the batch's roster step
- What: The batch passes its own client to `feeds.readRoster`, which also calls `householdGroups` while the Grand Prix key exists and sign-ups are open. The batch already reads the household export monthly itself (`readFamilies`), so on some Tuesdays it is read twice. `batch.test.js` never wires `gpLookup`, so its request count misses it.
- Why it matters: Works against TwoTimTwo's request ("only sniff what you need") and the documented "about 18 a week".
- Suggested fix: In batch mode build the groups from the kept `batch:families` copy and skip the live read; add a batch test with `gpLookup` wired.
- Status: Fixed in 15912e4

### IP-20261216-07: The Grand Prix index build may be too heavy for one alarm turn
- Severity: Medium
- Where: worker/src/gplookup.js `takeRoster`, sealing at about :503-507 (commits 3440813, 4e55ff5, 53b9a14)
- What: One build makes an ECDH key and key agreement per child and per parent, plus HKDF and AES per name form (every nickname), all in one turn; the digest shortcut skips only the storage writes. Not measured.
- Why it matters: The free plan's CPU limit could cut the turn off, and in batch mode that is inside the Tuesday roster step. The repo's own rule is one seal per alarm tick (`adopt.js`).
- Suggested fix: Seal only when the digest changed, and spread the sealing over several turns. Measure one build with a full roster first.
- Status: Fixed in d338863 (the digest check already came first; the commit adds the test and a comment)

### IP-20261216-10: Grand Prix: a season moved to the next year leaves the old season's copies behind
- Severity: Low
- Where: worker/src/grandprix.js `purge()`/`clear()` about :495-510; season id from `race.date.slice(0, 4)` in shared/grandPrix.js:125 (commit c2ff98b)
- What: Purge, clear and gpnotme work only on the current season id. A race date moved into another year before the 60-day purge leaves `gp:list:<old>` and its sealed copies for good, and closes every family's link.
- Why it matters: Breaks "Deleted for real"; done mid-season it also breaks every private link.
- Suggested fix: Refuse a year change while the old list has entries before its purge day, or purge every `gp:list:*` past its own purge date.
- Status: Fixed in 769b6c6

### IP-20261216-11: The printer reset's request folder can be swapped for a link after setup
- Severity: Low
- Where: printer/print-server/printer-repair.js:240-244 (setup ACL) and :148-157, :192-194 (the SYSTEM script) (commit 9d96cb8)
- What: The "is this a link?" check runs once, at setup. Users then have Modify (including delete) on the ProgramData request folder, so any user can later replace it with a junction; the SYSTEM script reads `request.json` from it and writes exception text into a `result.json` users can read.
- Why it matters: A narrow way for a standard user on the laptop to read parts of files only SYSTEM can read. The script itself stays safe in Program Files.
- Suggested fix: In the SYSTEM script refuse a reparse point for the folder and the file, and write only fixed words into `steps`. Give Users create and write only on the folder, no delete.
- Status: Fixed in 6818e94

### IP-20261216-13: Send to a TV: a failed approve leaves the TV's code taken until it runs out
- Severity: Low
- Where: worker/src/tv.js:120-126 `find`, :158-163 (commit d7fb13b)
- What: `taken` is set before the awaits; if minting the session or the display key fails, it stays taken. The TV waits up to 10 minutes and a retyped code counts as a wrong one.
- Suggested fix: try/catch around the approve, `p.taken = false` on failure.
- Status: Fixed in 18f4b43

### IP-20261216-14: Grand Prix: two "This wasn't me" taps at once send the emails twice
- Severity: Low
- Where: worker/src/gpnotme.js:223-235 `handle` (commit 9cc90ce)
- What: `rec.done` is checked before several awaits and the link is marked used after them. The second cancel stops itself, but the emails and the alert go twice.
- Suggested fix: Claim the link id in a memory set before the first await.
- Status: Fixed in ab726f2

### IP-20261216-15: Grand Prix: after sign-ups close, a family with a "given at check-in" racer cannot change anything
- Severity: Low
- Where: worker/src/grandprix.js:378-383 (commit b89a6ad)
- What: A racer with no car number can only be sent as `car: null`, which counts as an added racer, and adding is refused after the close.
- Suggested fix: Send racers by position, or count a kept no-number racer as kept.
- Status: Fixed in a0c3307

### IP-20261216-16: Store writes (off now) would pass the batch's request cap and report unsent posts as "unknown"
- Severity: Low
- Where: worker/src/batch.js:93 `STORE_WRITES_MAX` 15, about :905; worker/src/twotimtwo.js:1211-1216 (commit 3cd300b)
- What: Each store write costs two requests, so the 25 cap is reached after about 8 children; the rest are refused unsent but marked `read-failed`, and a refused post comes back `unknown`.
- Suggested fix: Before each child check that two requests are left and stop unmarked; map `batch-only` to `refused`. Matters only once `STORE_WRITES = "on"`.
- Status: Fixed in b6785f8

### IP-20261216-17: Small leftovers: the TV page's CSP, the privacy page, a calendar read and a stored name
- Severity: Low
- Where: site/lib/securityHeaders.js:182-188 `tvSendPolicy`; site/privacy/index.html; worker/src/batch.js:671; worker/src/gpemails.js `note`
- What: (a) /tv/send/ allows all of `https://www.gstatic.com` for scripts on a page that holds the session; only the Cast sender paths are needed. (b) The privacy page does not say a paired TV keeps a church sign-in and the display key in its own storage. (c) The batch's calendar read uses the plain fetch, not the batch client, so it is not counted or day-gated (only runs Tuesday). (d) The new-family-email box holds the child's full name under the Worker's own key, where CLAUDE.md says it is sealed to the Grand Prix key.
- Suggested fix: Narrow (a) to the sender paths; add one sentence for (b); count (c) in the batch client; drop the name from (d)'s box or correct CLAUDE.md.
- Status: Fixed in 6c02685 and e03be52

### IP-20261216-12: CLAUDE.md's printer section still says the check-in extension is deleted
- Severity: Low
- Where: CLAUDE.md printer "Purpose" and "Online-only server" (after commit b0d1af4)
- What: Two lines said the extension was deleted in 10.0.0 and that `isAllowedOrigin` admits no `chrome-extension://` origin; 12.10.0 brought it back and admits its one origin on POST /print from loopback.
- Why it matters: The next session would trust the wrong picture of who may call the print server.
- Suggested fix: Say it came back in 12.10.0 and name `EXTENSION_ID` / `extensionRoute`.
- Status: Fixed in 97e72b5

### IP-20261223-08: A failed enrichment empties a child's allergies
- Severity: Low
- Where: printer/print-server/server/checkin-print.js:170-175 (older than this week)
- What: The enrichment's catch sets `allergyTokens = []`. If the birthday or handbook group step throws after the allergies were read, the tag prints without them.
- Suggested fix: Read the allergies in their own try, and keep them in the catch.
- Status: Fixed in the commit whose title ends (IP-20261223-08). The allergies are read first and kept whatever fails after them; the reader itself never throws. A second commit does the same for a child with a same-named twin, whose birthday is read once more. Needs a release. The hash is in git log --grep=IP-20261223-08.

### IP-20261223-05: The print server writes children's full names to its console
- Severity: Medium
- Where: printer/print-server/server/checkin-print.js:113, :120, :156, :167, :171, :185, :189, :192; printer/print-server/server/reprint.js:413, :460 (older than this week; line 165 was touched by 088c42b)
- What: Every check-in print logs the child's first and last name, allergies and no-photo state with console.log or console.warn.
- Why it matters: CLAUDE.md "Never break these": a child's name is never in a log. Wherever the app's console output is kept or shown, the names go with it.
- Suggested fix: Log a short fixed reason and the clubber id (or nothing), never the name, as the label-render fallback log already does. A test that no print-server log line holds a test child's name.
- Status: Fixed in the commit whose title ends (IP-20261223-05). No line names a child, a leader, an allergy, a photo answer or the words on a label; a line about one child gives TwoTimTwo's clubber number. An error met while reading a file of names gives the kind of error and the place, not its message, which quotes the file (`print-server/server/log-safe.js`). The Windows app's own log lines were read too and hold no names. A second commit counts every photo answer that is not a plain yes, no or unknown instead of quoting it, and keeps the words of a broken JSON file out of display.log and of two more lines. A third prints the roster's column names only when the first line really is a header (a child named "Namey" or a note with the word name made it look like one), and the test now reads every log call of the server and the app whole, with every spelling of a name. Three tests that read the name or the allergy out of the log now look at what the tag was drawn from. Needs a release. The hash is in git log --grep=IP-20261223-05.

### IP-20261223-02: Some answers that are not a clear yes still allow photos
- Severity: High
- Where: printer/print-server/server/eligibility.js:419-423 `YES_RELEASE`, and its copy shared/photoRelease.js:33-38 (commit 7026adf)
- What: The yes test only looks at how the value starts. "on file - declined", "received - refused", "Yes/No", "yes?" and "Yes, no" all read as a yes in both copies (checked by calling them).
- Why it matters: The owner's rule (2026-12-16) is photos only on a clear yes. A release marked declined, but starting with "on file" or "received", leaves the camera off the child's tag and off the No photos list.
- Suggested fix: In both copies, count a yes only when the yes word is followed by nothing, punctuation or a date; refuse it when the rest holds "?", "/" or a word starting no, not, declin, refus, deni, withh or opt. Add the five values to test-server-helpers.cjs and worker/test/photos.test.js. Needs a release.
- Status: Fixed in the commit whose title ends (IP-20261223-02). In both copies a yes word is a yes only with nothing after it but a date, punctuation or another yes word ("Yes - signed 9/1/2026"); a second commit also lets words stand that take nothing back ("Signed by mom 9/1", "Yes 2026/2027", "Yes, form on file") and stops "yes 1/0"; a third stops a bare date that starts with a 1 ("1/2026", "1 Sept") and "Received by mom"; "declined", "refused" and "withheld" anywhere in the value are a no, which also wins over a yes in the other column. A fourth does the same for a refusal that does not stand first ("mom said no", "yes (dad says no)", "Yes for med, no for photo", "never", "Absolutely not"): beside a plain Yes in the other column these still allowed photos. "Yes, no restrictions" refuses nothing. A fifth drops the list of refusal words, which let "leave him out of photos" and "medical only" through: beside a yes, the other column may only say yes or give no answer (blank, "unknown", "n/a"), and anything else means no photos. Needs a release (the name tags); the No photos page follows with the next Worker deploy. The hash is in git log --grep=IP-20261223-02.

### IP-20261223-07: "Allergic to nothing but peanuts" prints the plain ALLERGY sign, not NUTS
- Severity: Low
- Where: printer/print-server/server/allergies.js `REWRITES_2` (commit ddcec3e)
- What: "anything but" is rewritten like "except"; "nothing but" is not. A sign still prints, but the wrong one.
- Suggested fix: Add "nothing but" beside "anything but", with a row in allergy-notes.cjs.
- Status: Fixed in the commit whose title ends (IP-20261223-07). "Allergic to nothing but peanuts" is now read as "allergic to peanuts", so the peanut sign prints. Needs a release. The hash is in git log --grep=IP-20261223-07.

### IP-20261223-01: The new allergy reader prints no sign for some real allergies written in Notes
- Severity: High
- Where: printer/print-server/server/allergies.js:367 (siblings rewrite), :375 and :431-434 `HAS_PET_RE`; printer/scripts/allergy-notes.cjs:752 (commits ddcec3e, bd228ab; KVBC Awana 12.11.0)
- What: Read from the Notes column, "Mom: no nuts please", "Mom: allergic to peanuts", "Dad: no dairy" and "Siblings all allergic to nuts" give no sign at all, and "has a dog peanut allergy" gives DOGS only (the peanut is lost and a pet allergy is added). The reader before 12.11.0 flagged every one of these. From the Allergies column the first ones still print the plain ALLERGY sign, but the pet one loses the peanut there too.
- Why it matters: A child with a food allergy gets a name tag with no warning, on the next club night (12.11.0 is released). Leaders rely on the sign at snack time.
- Suggested fix: Treat a "Name:" prefix as a speaker, not a heading that ends the note; accept "siblings", "brothers", "sisters" and "both" or "all" in the siblings rewrite; end a pet's phrase at the pet word when an allergen and "allergy" or "allergic" follow. Add these notes to allergy-notes.cjs, and let the owner decide the pinned `['Mom: nut allergy', '']` row (the rules say the flagging reading wins when unsure). Needs a release.
- Status: Fixed in the commit whose title ends (IP-20261223-01). A name before a note ("Mom:", "Grandma -", "Per dad", "Mom says", a first name) is now who says it, never the end of it; brothers, sisters, twins, "both" and "all" with no "his" or "her" are the child too; a pet word ends where the food begins. A second commit of the same title ending does the same for "brother and sister", and for two foods beside a pet ("has a dog, soy and peanut allergy"). A third, after three checkers wrote their own notes, does it for a child who has the allergy as well as a relative ("... and Ella is too"), a grown-up who asks or manages ("Mom has concerns about eggs"), "call Mom if he eats nuts", two children in one note, and a "no" that is about something else. A fourth, after three more, does it for forms with no comma between the questions ("peanut allergy NKDA", "Has allergies. No photos"), "neither can Ella", "so Ella cannot", an allergy she has from her dad or may have, two children of whom one may have the food, and "fine once, not any more"; it also changes three pinned rows such as `['Milk yes, soy yes, nuts no', 'DAIRY SOY']`, where the food after "no" now prints too. The pinned `['Mom: nut allergy', '']` row now prints NUTS, because it can be read both ways. A fifth turns it round, because each round of checkers still found new wordings: a net under the reader (`allergy-net.js`) prints a sign unless the note is plainly quiet ("loves nuts, doctor says no", "eggs ok peanuts severe", "red dye turns him into a monster"). Six table rows that can be read both ways print more than before (marked "before the net" in `allergy-notes.cjs`). It costs about 5 more signs per 100 ordinary notes that name a food or an animal. A sixth mends what a check of the net found: "has alpha gal", "has FPIES", "Mom is allergic to nuts and so is Theo shy at first", "needs dairy free has an inhaler", "Nuts Loves dinosaurs" and "she swells up" now print, and "crazy about cats", "only eats cheese" and "Mom is allergic to bees, Dad is not" no longer do. A seventh, after a blind outside check (172 of 172 real notes got a sign), widens a few groups of words: "puked", "takis make him break out", "throws up if he has juice", "dairy goes right through him" after a relative's allergy, "food restrictions", "hypersensitive", and a bare "penicillin" or "peanuts" after a comma; "n/a no allergies" and "Allergies / Medical: none" are quiet again, and "wants a dog so bad" and "sick as a dog" no longer print. Still silent: an animal after a like ("Loves dinosaurs, cats"), "carries Benadryl", "drinks oat milk", and a snack kept away with no reason ("can't have cookies"). Needs a release. The hash is in git log --grep=IP-20261223-01.

### IP-20261223-14: Small leftovers: the look's redaction and a stale photo comment
- Severity: Low
- Where: worker/src/ttlook.js:24-37 `redact` (eae1528); printer/print-server/server/eligibility.js:395
- What: The one-time look's mail hides only the one child's exact-case names, not parents' or siblings' names in the script pieces it keeps (it went once, to the owner's mailbox). The eligibility comment still says a walk-in "is left to the leader"; since 088c42b a walk-in gets the no-photo camera.
- Suggested fix: Hide names case-insensitively and drop script pieces that hold any roster name; reword the comment (left here: that file decides photos).
- Status: Fixed in two commits: the look's redaction in the commits whose titles end (IP-20261223-14, the look's redaction), the eligibility comment in the one whose title ends (IP-20261223-14): a walk-in gets the no-photo camera, as the code does. The hashes are in git log --grep=IP-20261223-14.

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
- 2026-12-16, afternoon: the owner said to fix them all except 09 (owner's call per feature), with the simple fix for 01 and a release. 14 findings fixed and 08's code part done, on main, one commit per finding (three Opus helpers in their own worktrees; four existing tests had their setup or source anchors adjusted to the new behaviour, each still checking what it was written for: two in gplookup.test.js, one in tv.test.js, two source pins in main-wiring.test.cjs). KVBC Awana 12.10.1 carries 01, 08 and 11. Checks on the combined result: mirrors pass, Worker 1269, lobby 3481, printer 52 suites + guard 40, Journey 298, classroom 86, Grand Prix job 23 all pass; site 442 of 445 (castEditor drag and resize and the Invite a presenter desk test: the same Cast desk tests that fail on main without these changes). Open: 09 (owner's call) and 08's laptop check; IP-20261111-08 (the film) still needs the owner's rebuild.
- 2026-12-23: sixth review, by Opus with four Opus helpers (no Haiku: CI on main was already green and the main session ran the rest). ebd398e..865129f, 184 commits after 19da742 (about 160 without the bots and the 2026-12-16 fixes already reviewed): the CLAUDE.md split into docs/rules, batch mode's one-time look and the inactivate tool, check-in page polish (12.10.4), the new name tags and allergy reader (KVBC Awana 12.11.0), Cast, the store, Grand Prix, the gym wall's break weeks, Journey and classroom polish. 15 findings: 2 High, 4 Medium, 9 Low. Fixed 1 (15: a stale Cast doc line and comment). The Highs are the new allergy reader missing some real allergies in Notes (01) and the photo yes test reading "on file - declined" as yes (02); both are in the released 12.11.0. TwoTimTwo's gate held everywhere; no paid-plan risk. IP-20261216-09 partly done (Hand out shares). Checks: CI green on 865129f; mirrors pass; Worker 1293; Journey schedule build check passes; site 505 of 507 (the castEditor drag and stale-save tests, the same Cast editor tests that fail on main without the fix). Printer tests not run here (left to CI, green).
- 2026-12-30: seventh review, by Opus with four Opus helpers (read only; the main session checked each finding and ran the checks). 865129f..ff08c8a, 437 commits (409 without merges, 4 of them bots; about 45 are the fixes of 2026-12-23): KVBC Awana 13.0.0 (one window, the small card, Cast on the TV, the way back), the Grand Prix sign-up (every racer's sheet, both parents' emails, build day February 27), the joyful moves on every screen, and the allergy, photo and log fixes. 16 findings: 1 High, 6 Medium, 9 Low. Fixed 2 (15, 16: stale lines in the rules), and the two doc lines of IP-20261216-09. The High is a reprint that can lose the allergy sign (01, older than this week). No name was found in a log, no new read of TwoTimTwo outside the batch, no paid-plan risk. IP-20261111-08, IP-20261216-08, the rest of IP-20261216-09 and IP-20261223-16 are still open. Checks: CI green on ff08c8a; mirrors pass; printer 55 of 55 suites here with the doc fixes in place. The other apps' suites were left to CI.
