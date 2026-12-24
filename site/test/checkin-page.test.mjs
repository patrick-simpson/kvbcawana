// The one check-in page (/checkin, /checkin/ym): built from the print app's phone
// page by site/checkin/checkin-page.mjs, on the desk's online path. Pinned from the
// source: the touch core is in it whole, every module it imports
// is one the build serves, nothing leaves the site, nothing relays to the laptop,
// and no passphrase or medical field is ever kept.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildCheckinPages, CHECKIN_MODULES, PHONE_PAGE } from '../checkin/checkin-page.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => readFileSync(path.join(ROOT, ...p), 'utf8');
const block = (src) => src.slice(src.indexOf('  // touch-core:begin'), src.indexOf('  // touch-core:end'));

describe('the check-in page', () => {
  const { index, ym } = buildCheckinPages();
  const src = readFileSync(PHONE_PAGE, 'utf8');

  it('carries the phone page\'s touch-core block whole (search, households, grouping; its one source since 10.0.0)', () => {
    const touch = block(src);
    assert.ok(touch.length > 1000 && index.includes(touch), 'the built page lost or changed the touch-core block');
    for (const fn of ['function norm(', 'function searchPeople(', 'function groupFamilies(']) assert.ok(index.includes(fn), fn);
  });

  it('imports exactly the modules the build serves beside it, and the transport takes the crypto from its caller', () => {
    const imports = [...index.matchAll(/import\('\/checkin\/([^']+)'\)/g)].map((m) => m[1]).sort();
    assert.deepEqual(imports, Object.keys(CHECKIN_MODULES).sort());
    for (const from of Object.values(CHECKIN_MODULES)) assert.ok(existsSync(from), from);
    assert.match(read('site', 'build.mjs'), /for \(const \[name, from\] of Object\.entries\(CHECKIN_MODULES\)\) cpSync\(from, path\.join\(checkinOut, name\)\)/);
    assert.match(read('site', 'checkin', 'desk-transport.js'), /^(?![\s\S]*\bimport\b[^\n]*from)/);
  });

  it('is on the desk\'s path: the transport for every call, no relay, no laptop PIN', () => {
    assert.ok(!/AWANA_RELAY|\/v1\/relay|\/phone\/|X-Awana-Pin|postJson\(/.test(src), 'nothing of the relayed page is left');
    for (const call of ['desk.signIn(', 'desk.restore()', 'desk.roster()', 'desk.families()', 'desk.tonight()', 'desk.printStatus()',
      'desk.checkIn(', 'desk.undo(', 'desk.checkout(', 'desk.oneOffTag(', 'desk.leaderTag(', 'desk.customLabel(',
      'desk.barfInfo()', 'desk.barfLate(', 'desk.barfRecheck(']) {
      assert.ok(src.includes(call), call);
    }
  });

  it('asks TwoTimTwo-backed routes no faster than the old phone page did (every 12 s), and waits out a busy answer', () => {
    const base = Number((src.match(/var ROSTER_POLL_BASE_MS = (\d+);/) || [])[1]);
    assert.ok(base >= 12000, `the roster is asked every ${base} ms`);
    assert.match(src, /if \(e && e\.code === 'busy'\) \{ setBusy\(e\.retryAfterMs\); scheduleRosterPoll\(\(e\.retryAfterMs \|\| 5000\) \+ 250\); return; \}/);
    assert.match(src, /var FAMILIES_EVERY_MS = 30 \* 60 \* 1000;/);
    // the roster is the one tick's only TwoTimTwo-backed call; nothing else polls on a timer
    assert.equal((src.match(/setInterval\(/g) || []).length, 5, 'only the three countdowns, the waiting Cubbies\' sign tick and the out-of-date check (the passphrase lockout, the roster\'s busy note, a queued job\'s automatic retry, the sign\'s line, the site\'s version stamp: a static file, never TwoTimTwo)');
    // the sign's tick changes words only: it calls nothing
    assert.match(src, /if \(!waitTimer\) waitTimer = setInterval\(function\(\) \{\n\s+var now = document\.querySelector\('#list \.wait-line'\);/);
    // A busy Worker is a countdown and an automatic retry of that one job (owner 2026-10-12), never a hammer.
    assert.match(src, /if \(e && e\.code === 'busy' && !job\.cancelled\) \{ waitJob\(job, e\.retryAfterMs\); return; \}/);
    assert.match(src, /var until = Date\.now\(\) \+ Math\.max\(1000, ms \|\| 5000\);/);
  });

  it('on a day with no club (the roster\'s noClub answer, owner 2026-10-13): the note in the list\'s place, asked again once a minute', () => {
    assert.match(src, /var NO_CLUB_POLL_MS = 60 \* 1000;/);
    // a restored or stale list is never read as "no club"
    assert.match(src, /if \(data && data\.noClub === true && !data\.stale && !data\.restored\) \{[\s\S]{0,200}setNoClub\(data\);[\s\S]{0,120}rosterPollMs = NO_CLUB_POLL_MS;[\s\S]{0,60}scheduleRosterPoll\(\);/);
    // the note replaces "Reading the roster…" and the list; its words are the transport's (site/test/desk-transport.test.mjs)
    assert.match(src, /if \(NO_CLUB\) list\.appendChild\(noClubNote\(\)\);\n\s+else if \(!rosterLoaded\)/);
    assert.match(src, /noClubWords = m\[0\]\.noClubWords;/);
    // no search box, no printer line, no busy or stale note while it shows
    assert.match(src, /#main-screen\.no-club \.search \.box,[^{]*#main-screen\.no-club \.statusline, #main-screen\.no-club \.print-help \{ display: none !important; \}/);
    // a write the Worker refuses no-club asks the roster again at once, so the note replaces the list
    assert.match(src, /job\.onFail\(e\);\n\s+if \(e && e\.code === 'no-club'\) scheduleRosterPoll\(0\);/);
  });

  it('Check out (owner 2026-10-15): a mode, Puggles to T&T, one tap per household held for Undo before anything is sent', () => {
    assert.match(src, /var PICKUP_KITS = \['puggles', 'cubbies', 'sparks', 'tnt'\];/);
    assert.match(src, /var CHECKOUT_UNDO_MS = 10000;/);
    // TwoTimTwo's check-out cannot be taken back: nothing is sent until the Undo time is over
    assert.match(src, /batch\.timer = setTimeout\(function\(\) \{ sendHeld\(batch\); \}, CHECKOUT_UNDO_MS\);/);
    assert.match(src, /go: function\(signal\) \{ return desk\.checkout\(\{ clubberId: k\.clubberId, name: k\.name, club: k\.club \}, \{ signal: signal \}\); \}/);
    // never on the youth page (the Worker checks Trek and Journey out) or a day with no club
    assert.match(src, /\$\('mode-btn'\)\.hidden = SIMPLE;/);
    assert.match(src, /MODE = m === 'out' && !SIMPLE && !NO_CLUB && !TEST_DAY \? 'out' : 'in';/);
    // ...or a test day (owner 2026-10-15): TwoTimTwo's check-out cannot be undone overnight
    // (the button sits in the blue top bar since 2026-10-22, outside #main-screen, so the rule asks through :has)
    assert.match(src, /body:has\(#main-screen\.test-day\) \.mode-btn \{ display: none !important; \}/);
    assert.match(src, /if \(!data\.stale && !data\.restored\) setTestDay\(data\.testDay \|\| null\);/);
    // a held check-out's Undo shows in check-out mode only; check-in mode shows the last check-in's
    assert.match(src, /var b = MODE === 'out' \? HELD\[HELD\.length - 1\] : null, bar = \$\('undo-bar'\);/);
    // leaving the page while a household is held asks first
    assert.match(src, /Object\.keys\(WAITING\)\.length \+ HELD\.length > 0;/);
  });

  it('draws with the brand kit under /checkin/brand/ and nothing from another host', () => {
    assert.match(index, /href="\/checkin\/brand\/fonts\.css"/);
    assert.match(index, /src="\/checkin\/brand\/logos\/kvbc-awana-two-line-white\.svg"/);
    assert.deepEqual([...index.matchAll(/(?:href|src)="(https?:)?\/\/[^"]+"/g)], []);
    assert.ok(!/fonts\.googleapis|@import|@font-face/.test(index));
  });

  it('never stores the passphrase and names no medical field', () => {
    const js = src + read('site', 'checkin', 'desk-transport.js');
    assert.ok(!/localStorage\.setItem\([^)]*pass/i.test(js));
    assert.ok(!/sessionStorage\.setItem\([^)]*pass/i.test(js));
    assert.ok(!/allerg|medical/i.test(js));
  });

  it('/checkin/ym is the same page for Trek and Journey, check-in only', () => {
    assert.match(ym, /<script>window\.AWANA_ONLY_CLUBS = \['trek', 'journey'\]; window\.AWANA_SIMPLE = true;<\/script>\n<script>\n\/\/ ── Search, households, families and tile fit/);
    assert.equal(ym.replace("<script>window.AWANA_ONLY_CLUBS = ['trek', 'journey']; window.AWANA_SIMPLE = true;</script>\n", ''), index);
  });

  it('a built site has the page, its modules and its kit', () => {
    const dist = path.join(ROOT, 'site', 'dist', 'checkin');
    if (!existsSync(dist)) return; // the CI site job builds first; a bare checkout has no dist
    assert.equal(readFileSync(path.join(dist, 'index.html'), 'utf8'), index);
    assert.equal(readFileSync(path.join(dist, 'ym', 'index.html'), 'utf8'), ym);
    for (const [name, from] of Object.entries(CHECKIN_MODULES)) assert.equal(readFileSync(path.join(dist, name), 'utf8'), readFileSync(from, 'utf8'), name);
    assert.ok(existsSync(path.join(dist, 'brand', 'tokens.css')));
  });
  it('retries a check-in on a brief hiccup, never `unsure`, an undo or a check-out; settles a silent one from the roster; keeps unconfirmed check-ins sealed for a reload (owner request 2026-10-17)', () => {
    assert.match(src, /var HICCUP_RETRY_MS = \[2000, 5000, 10000\];/);
    assert.match(src, /var SLOW_CHECK_MS = 30000;/);
    assert.match(src, /var NO_ANSWER_MS = 60000;/);
    assert.match(src, /function hiccupError\(e\) \{ return !!e && \(e\.code === 'unreachable' \|\| e\.code === 'hiccup'\); \}/);
    // Only the check-in job opts in to the automatic resend (the claim makes it safe).
    assert.equal((src.match(/retryOn: true/g) || []).length, 1);
    const checkIns = src.slice(src.indexOf('function checkInMany('), src.indexOf('// ── Check out: a mode of this page'));
    assert.ok(checkIns.includes('retryOn: true') && checkIns.includes('truth: function(rk) { return rk.checkedIn === true; }'));
    // The roster that settles a job is a fresh one, never restored or stale.
    assert.match(src, /function settleFromRoster\(data\) \{\n  if \(!data \|\| data\.stale \|\| data\.restored/);
    // Kept sealed (AES-GCM under a non-extractable key in its own IndexedDB), tonight only, gone on Sign out.
    assert.match(src, /var PENDING_KEY = 'awanaCheckinPending\.v1';/);
    assert.match(src, /localStorage\.setItem\(PENDING_KEY, JSON\.stringify\(\{ night: night, iv: b64\(iv\), ct: b64\(ct\) \}\)\)/);
    assert.match(src, /generateKey\(\{ name: 'AES-GCM', length: 256 \}, false,/);
    assert.match(src.slice(src.indexOf('function signOut('), src.indexOf('function commonError(')), /forgetPending\(\);/);
    // Only check-ins are kept: nothing of the check-out path (held behind its Undo, never sent) is.
    const keepers = [...src.matchAll(/keepPending\(/g)].map((m) => m.index);
    const out = [src.indexOf('// ── Check out: a mode of this page'), src.indexOf('// ── Polling')];
    assert.ok(keepers.length >= 4 && keepers.every((i) => i < out[0] || i > out[1]), 'keepPending is used only by check-ins');
    assert.ok(!/HELD[^\n]*PENDING|PENDING[^\n]*HELD/.test(src));
  });

  // The joyful moves (owner 2026-12-23; docs/rules/joy.md, checkin.md "The count turns over").
  it('the count turns over: joy.js is loaded by itself, and the page is whole without it', () => {
    const needed = src.slice(src.indexOf('modules = Promise.all(['), src.indexOf('return modules;'));
    assert.ok(needed.includes('/checkin/desk-transport.js') && !needed.includes('joy.js'), 'what checks children in never waits for a move');
    assert.match(src, /import\('\/checkin\/joy\.js'\)\.then\([\s\S]{0,700}?\}\)\.catch\(function\(\) \{/);
    // Without it, or before the first count is in, the number is drawn plainly, in the pill's one text node.
    assert.match(src, /if \(!COUNT \|\| !countReady\) showCount\(n\);/);
    assert.match(src, /\$\('count-pill'\)\.textContent = n \+ ' in';/);
    // Off means finished: one answer for reduced motion and ?lowPower=1, and the director asks it.
    assert.match(src, /function calm\(\) \{ return LOW_POWER \|\| /);
    assert.match(src, /createDirector\(\{ still: calm,/);
    assert.match(src, /\.still \*, \.still \*::before, \.still \*::after \{ animation: none !important; transition: none !important; \}/);
  });

  it('a child this page checked in counts at once, and never twice', () => {
    assert.match(src, /function countSince\(k, sentAt\) \{ if \(SERVER_TONIGHT && sentAt === tonightAnswers\) SINCE\[kidKey\(k\)\]/);
    // An answer that was out while a check-in was confirmed is left to the next one; a good one clears the list.
    assert.match(src, /if \(asked !== rosterEpoch\) return;[^\n]*\n\s+SERVER_TONIGHT = t; SINCE = \{\}; tonightAnswers \+= 1;/);
    assert.match(src, /delete SINCE\[entry\.key\];/);
    // It asks the Worker for nothing more: still the one tick's call.
    assert.equal((src.match(/desk\.tonight\(\)/g) || []).length, 1);
  });

  it('a square goes up only for a confirmed check-in, never for a tap, an undo or a check-out', () => {
    const calls = [...src.matchAll(/tossUp\(/g)].length;
    assert.equal(calls, 2, 'its own definition and the one place that is told a check-in is confirmed');
    assert.match(src, /onDone: function\(r\) \{\n\s+keepPending\(key, null\);[\s\S]{0,900}?if \(!r\.already\) tossUp\(k\); renderCount\(\);/);
    // The tick is drawn before it, and it is only ever in the bar's layer, out of the way of a tap.
    assert.match(src, /countHeld = true;\n\s+try \{ paint\(\); \} finally \{ countHeld = false; \}/);
    assert.match(src, /\.square \{ [^}]*z-index: -1;[^}]*pointer-events: none; \}/);
  });

  it('nothing that goes wrong in a move reaches the check-in it belongs to', () => {
    assert.match(src, /function tossUp\(k\) \{ try \{ tossOne\(k\); \} catch \(e\) \{/);
    assert.equal([...src.matchAll(/tossOne\(/g)].length, 2, 'only ever through the guard');
    assert.match(src, /try \{ if \(COUNT\) COUNT\.set\(countReady \? n : null\); \} catch \(e\) \{ showCount\(n\); \}/);
    assert.match(src, /try \{ digitsWere = [^\n]+ \} catch \(e\) \{ digitsWere = null; \}/);
  });

  it('the moves keep nothing about a child: no storage, no console, no address', () => {
    const moves = src.slice(src.indexOf('// ── The count turns over'), src.indexOf('function renderTonight('));
    assert.ok(moves.length > 2000);
    assert.ok(!/localStorage|sessionStorage|indexedDB|console\.|location\b|history\./.test(moves));
    assert.ok(!/store:/.test(moves), 'nothing here plays once a night, so nothing is remembered');
  });
});
