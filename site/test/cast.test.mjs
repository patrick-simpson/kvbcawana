// /cast (site/cast/, owner 2026-11-08; worker/src/routes.md 10.18): the lobby computer's
// AirServer-like screen. A presenter types the TV's code (no passphrase) and puts things
// up; the TV page opens the room and shows them. The words and choices are pure
// (logic.js); the rest is pinned by source: the token stays in this tab, every presenter
// call carries it, the TV closes its room on pagehide (never in configure mode), and the
// pages wear the CHURCH's look, never Awana's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../../shared/classroomRemote.js';
import {
  TOKEN_KEEP_MS, TOKEN_KEY, keptToken, tokenFromKept, captureWords, cleanCode, clock, codeReady, errorWords, filePress, fileProblem, formatCode,
  joinWords, linkToCopy, placeholderId, shareWords, size, textPress, titleFromName, tvWords, videoPress, volumeWords,
  SLIDES_ACCEPT, convertWords, isPresentation, slideView, slidesChoice,
  codeFromHash, facebookPress, resultPress, CAST_HOME, presenterUrl, addressWords, passFromHash, passUrl, passWords,
  containRect, createPointerThrottle, pointIn, notesView, openNotes,
  clockPress, clockWords, createSkew, minSec, timerLeft, timerPress,
  entryWords, lineupEntryFrom, rangeWords, splitPoint,
  scripturePagesWords, scriptureItem,
  CAST_IDLE_OFF_MS, TV_POLL_IDLE_MS, TV_POLL_IN_USE_MS, castInUse, tvPollMs, CAST_SHOW_STALE_MS,
  monitorName, monitorsView,
  CONV_ID_RE, LOCAL_CONVERT_WORDS, LOCAL_FALLBACK_WORDS, convertRingId, localPdfBytes, localPdfName,
} from '../cast/logic.js';
import { createLookup } from '../cast/bible/lookup.js';
import { createDeckCache, deckRing, findSlide, slidePictures, videoKey } from '../cast/screen/slide.js';
import { deckAssets, sanitizeDeck } from '../../shared/castSlides.js';

const SITE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (...p) => readFileSync(path.join(SITE, ...p), 'utf8');
const page = read('cast', 'index.html');
// The presenter's page is app.js (its way in) + controls.js (what it can put up; shared
// with the lobby computer's desk since 2026-11-09): pinned together as one.
const app = `${read('cast', 'app.js')}\n${read('cast', 'controls.js')}`;
const appOwn = read('cast', 'app.js');
const controls = read('cast', 'controls.js');
const screenPage = read('cast', 'screen', 'index.html');
const screen = read('cast', 'screen', 'screen.js');
const css = read('cast', 'church', 'church.css');
const build = read('build.mjs');
const previewJs = read('cast', 'preview.js');

test('the code: digits only, six of them, shown as two groups of three', () => {
  assert.equal(cleanCode('482 913'), '482913');
  assert.equal(cleanCode(' 482-913 extra 7'), '482913');
  assert.equal(cleanCode(42), '');
  assert.ok(codeReady('482913'));
  assert.ok(!codeReady('48291'));
  assert.ok(!codeReady('082913'), 'the Worker never makes a code starting with 0');
  assert.equal(formatCode('482913'), '482 913');
  assert.equal(formatCode('48'), '48');
  assert.equal(formatCode('4829'), '482 9');
});

test('a placeholder id matches the shared rules (the Worker gives the real one)', () => {
  for (let i = 0; i < 20; i += 1) assert.ok(R.isButtonId(placeholderId()));
});

test('a YouTube link becomes an item press the shared rules accept', () => {
  const out = videoPress({ link: 'https://youtu.be/dQw4w9WgXcQ?t=1m30s', title: '  Welcome   video ' }, R);
  assert.ok(out.ok);
  assert.equal(out.press.action, 'item');
  assert.deepEqual({ ...out.press.data.item, id: 'x' }, { id: 'x', kind: 'video', youtube: 'dQw4w9WgXcQ', start: 90, title: 'Welcome video' });
  assert.equal(videoPress({ link: 'https://youtu.be/dQw4w9WgXcQ' }, R).press.data.item.title, 'YouTube video');
  const bad = videoPress({ link: 'https://vimeo.com/123' }, R);
  assert.ok(!bad.ok);
  assert.match(bad.error, /YouTube link/);
});

test('text: heading, up to eight lines, a look; empty or too long says why', () => {
  const out = textPress({ heading: 'Welcome', text: 'Line one\nLine two', look: 'board' }, R);
  assert.ok(out.ok);
  assert.deepEqual({ ...out.press.data.item, id: 'x' }, { id: 'x', kind: 'text', title: 'Welcome', text: 'Line one\nLine two', heading: 'Welcome', look: 'board' });
  assert.equal(textPress({ text: 'Hello' }, R).press.data.item.look, 'page');
  assert.equal(textPress({ text: 'Hello', look: 'neon' }, R).press.data.item.look, 'page');
  assert.match(textPress({ text: '   ' }, R).error, /Type something/);
  assert.match(textPress({ text: '1\n2\n3\n4\n5\n6\n7\n8\n9' }, R).error, /Eight lines/);
  assert.match(textPress({ text: 'x'.repeat(401) }, R).error, /too long/);
});

test('a finished upload becomes a picture or slides press', () => {
  const pic = filePress({ id: 'fabcdefghijkl', type: 'image/png' }, 'Sunrise', R);
  assert.equal(pic.press.data.item.kind, 'image');
  assert.equal(pic.press.data.item.file, 'fabcdefghijkl');
  const doc = filePress({ id: 'fabcdefghijkl', type: 'application/pdf' }, '', R);
  assert.equal(doc.press.data.item.kind, 'pdf');
  assert.equal(doc.press.data.item.title, 'Slides');
  assert.ok(!filePress({ id: 'fabcdefghijkl', type: 'text/html' }, '', R).ok);
  assert.ok(!filePress({ id: 'not-a-file', type: 'image/png' }, '', R).ok);
});

test('which files may be sent, and links to copy', () => {
  assert.equal(fileProblem({ type: 'image/jpeg', size: 1000 }, 'image', R), '');
  assert.match(fileProblem({ type: 'application/pdf', size: 1000 }, 'image', R), /picture/);
  assert.match(fileProblem({ type: 'application/vnd.ms-powerpoint', size: 1000 }, 'pdf', R), /Save As, PDF/);
  assert.match(fileProblem({ type: 'application/pdf', size: 21 * 1024 * 1024 }, 'pdf', R), /20 MB/);
  const g = linkToCopy('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMn/edit?usp=sharing', R);
  assert.deepEqual(g, { ok: true, url: 'https://docs.google.com/presentation/d/1AbCdEfGhIjKlMn/export/pdf', google: true });
  assert.ok(!linkToCopy('http://example.org/a.pdf', R).ok);
  assert.equal(titleFromName('Easter_service.slides.pdf'), 'Easter service.slides');
  assert.equal(size(2048), '2 KB');
  assert.equal(size(3 * 1024 * 1024), '3.0 MB');
  assert.equal(clock(95), '1:35');
});

test('refusals are one plain sentence, the Worker\'s own when it sent one', () => {
  assert.equal(joinWords(403, { error: 'That code is not the one on the TV. Check it and try again.' }), 'That code is not the one on the TV. Check it and try again.');
  assert.equal(joinWords(429, { error: 'Too many wrong codes. Wait a few minutes, then try again.' }), 'Too many wrong codes. Wait a few minutes, then try again.');
  assert.match(joinWords(429, null), /Too many/);
  assert.match(joinWords(0, null), /internet/);
  assert.match(errorWords(500, null), /did not work/);
  assert.match(captureWords({ name: 'NotAllowedError' }), /cancelled/);
  assert.equal(shareWords('connected'), 'Sharing. The TV shows what you see.');
  assert.equal(shareWords('failed', 'The TV did not answer.'), 'The TV did not answer.');
});

test('the volume between the − and + buttons', () => {
  assert.equal(volumeWords({ muted: false, volume: 60 }), 'Volume 60%');
  assert.equal(volumeWords({ muted: true, volume: 60 }), 'Volume 60% · muted');
  assert.equal(volumeWords(null), 'Volume');
  // Both pages carry the level between the two buttons, and write it only when it changes.
  for (const page of [read('cast', 'index.html'), read('cast', 'desk', 'index.html')]) {
    assert.match(page, /data-step="-1"[^>]*>−<\/button>\s*<span class="vol-level" id="vol-level">Volume<\/span>\s*<button[^>]*data-step="1"[^>]*>\+<\/button>/);
  }
});

test('the "On the TV now" line', () => {
  // The house slide (owner 2026-11-11): with nothing up the TV shows the church logo, so the words say that now.
  assert.deepEqual(tvWords({ stage: R.sanitizeStage(null), now: null, screenOnline: true }), { main: 'Nothing yet. The TV is showing the church logo.', sub: '', online: true });
  assert.equal(tvWords({ stage: R.sanitizeStage(null), now: null, screenOnline: true }, { short: true }).main, 'Nothing yet: the house slide');
  assert.match(tvWords({ stage: R.sanitizeStage(null), now: null, screenOnline: false }).main, /not answering/);
  const stage = R.sanitizeStage({ rev: 3, show: { button: { id: 'babcdefgh', kind: 'video', youtube: 'dQw4w9WgXcQ', title: 'Welcome' }, at: 1, page: 1 } });
  const now = R.sanitizeClassroomNow({ view: 'video', button: 'babcdefgh', video: { t: 65, d: 200, paused: true, muted: false, volume: 70 } });
  assert.deepEqual(tvWords({ stage, now, screenOnline: true }), { main: 'On the TV now: a YouTube video: Welcome', sub: '1:05 of 3:20, paused, volume 70%', online: true });
  const pdf = R.sanitizeStage({ show: { button: { id: 'babcdefgh', kind: 'pdf', file: 'fabcdefghijkl', type: 'application/pdf', title: 'Sermon' }, at: 1, page: 2 } });
  assert.equal(tvWords({ stage: pdf, now: R.sanitizeClassroomNow({ view: 'pdf', button: 'babcdefgh', page: 2, pages: 9 }), screenOnline: true }).sub, 'Page 2 of 9');
  const share = R.sanitizeStage({ show: { button: { id: 'babcdefgh', kind: 'screen', title: 'Dan' }, at: 1 } });
  assert.equal(tvWords({ stage: share, now: null, screenOnline: true }).main, 'On the TV now: a shared screen');
  // The desk heads the panel "On the TV now" itself: just what is up.
  assert.equal(tvWords({ stage: share, now: null, screenOnline: true }, { short: true }).main, 'A shared screen');
  assert.equal(tvWords({ stage, now, screenOnline: true }, { short: true }).main, 'A YouTube video: Welcome');
});

// Owner 2026-11-11: "All of those sound fantastic. Let's build them" (Black).
test('Black: one button on the phone and the desk, pure black on the TV, and the words say so', () => {
  const none = R.sanitizeStage({ black: true });
  assert.deepEqual(tvWords({ stage: none, now: null, screenOnline: true }), { main: 'The TV is black.', sub: 'Nothing is up underneath.', online: true });
  assert.match(tvWords({ stage: none, now: null, screenOnline: false }).main, /not answering/);
  const up = R.sanitizeStage({ black: true, show: { button: { id: 'babcdefgh', kind: 'pdf', file: 'fabcdefghijklmnop', type: 'application/pdf', title: 'Sunday' }, at: 1, page: 3 } });
  assert.deepEqual(tvWords({ stage: up, now: null, screenOnline: true }), { main: 'The TV is black.', sub: 'Underneath: slides, Sunday.', online: true });
  assert.deepEqual(tvWords({ stage: up, now: null, screenOnline: true }, { short: true }), { main: 'The TV is black.', sub: 'Underneath: slides, Sunday.', online: true });
  assert.equal(tvWords({ stage: up, now: null, screenOnline: false }).sub, 'Waiting for the TV to pick it up.');
  // The button: on both pages, beside Take it down; its words and pressed state follow the stage.
  // The visitor's phone (owner 2026-12-01): in its small menu, worded "Make the TV dark".
  const deskPage = read('cast', 'desk', 'index.html');
  assert.match(page, /<div class="phone-menu" id="phone-menu" hidden>\s*<button class="mitem" type="button" id="btn-black" aria-pressed="false">Make the TV dark<\/button>\s*<button class="mitem" type="button" id="btn-down" hidden>/);
  assert.match(appOwn, /blackWords: \['Make the TV dark', 'Show the TV again'\],/);
  // The desk: big under the picture, Take it down small beside it (owner 2026-12-01).
  assert.match(deskPage, /<div class="blackcol">\s*<button class="quiet big mi" type="button" title="Black \(B\)" id="btn-black" aria-pressed="false">Black<\/button>\s*<button class="quiet mi" type="button" id="btn-down"[^>]*hidden>Take it down<\/button>/);
  assert.match(controls, /const BLACK_WORDS = conn\.blackWords \|\| \['Black', 'Show again'\];/);
  assert.match(controls, /setText\(\$\('btn-black'\), black \? BLACK_WORDS\[1\] : BLACK_WORDS\[0\]\);/);
  assert.match(controls, /press\('black', \{ on \}, on \? 'The TV is black' : 'Showing again'\);/);
  assert.ok(R.sanitizeClassroomPress('black', { on: true }), 'the press the button sends is one the shared rules take');
  // The TV: a layer of pure black over everything, no words; a playing video is paused.
  assert.match(screenPage, /#black \{ background: #000; z-index: 5; \}/);
  assert.match(screenPage, /<div class="layer" id="black" hidden><\/div>/);
  assert.match(screen, /setBlack\(next\.black === true\);/);
  assert.match(screen, /if \(on && media\) \{ try \{ media\.pause\(\); \}/);
  // The desk's miniature placeholder and LIVE tag follow it.
  assert.match(read('cast', 'desk', 'desk.js'), /black \? 'black' :/);
  assert.match(deskPage, /#tv-mini\[data-kind="black"\] \.g-black/);
});

test('the presenter\'s token is kept on the device for 8 hours at most, and every call carries it', () => {
  assert.equal(TOKEN_KEY, 'awanaCastToken.v1');
  // Owner 2026-12-21: localStorage (sessionStorage only until then), for this ONE thing.
  assert.deepEqual(app.match(/localStorage\.\w+\(\w+/g), ['localStorage.getItem(TOKEN_KEY', 'localStorage.removeItem(TOKEN_KEY', 'localStorage.setItem(TOKEN_KEY']);
  assert.ok(!/sessionStorage\.\w+\(TOKEN_KEY/.test(app));
  // Kept as {token, until}: the Worker's time, never past 8 hours; anything else is nothing.
  const token = `t${'a'.repeat(30)}`;
  const now = 1_800_000_000_000;
  const H = 3600000;
  assert.equal(TOKEN_KEEP_MS, 8 * H);
  assert.deepEqual(JSON.parse(keptToken(token, 2 * H, now)), { token, until: now + 2 * H });
  assert.equal(JSON.parse(keptToken(token, 99 * H, now)).until, now + 8 * H);
  assert.equal(JSON.parse(keptToken(token, undefined, now)).until, now + 8 * H);
  const kept = keptToken(token, 8 * H, now);
  assert.equal(tokenFromKept(kept, now), token);
  assert.equal(tokenFromKept(kept, now + 8 * H - 1), token);
  assert.equal(tokenFromKept(kept, now + 8 * H), '');
  assert.equal(tokenFromKept(kept, now - H), '', 'a clock set back does not stretch it');
  for (const bad of [null, '', token, '{', '{}', 'null', '[]', JSON.stringify({ token }), JSON.stringify({ token, until: 'x' }), JSON.stringify({ token: '<b>', until: now + H })]) assert.equal(tokenFromKept(bad, now), '');
  assert.match(app, /headers\['X-Cast-Token'\] = token/);
  // One request function for every call, and a 401 drops the token.
  assert.equal((app.match(/fetch\(base \+/g) || []).length, 1);
  assert.match(controls, /r\.status === 401 && path !== '\/v1\/cast\/join'\) conn\.refused\(/);
  assert.match(appOwn, /refused: \(words, body, headers\) => disconnected\(words, body, headers\['X-Cast-Token'\] \|\| ''\),/);
  assert.match(appOwn, /path: \(p\) => p,/);
  assert.ok(!/Authorization/.test(app), 'a presenter never sends the church sign-in');
});

test('the desk pauses after 10 untouched minutes; the phone keeps 30 (owner 2026-11-26)', () => {
  assert.match(read('cast', 'desk', 'desk.js'), /tuning: Object\.assign\(\{ idleMs: 10 \* 60 \* 1000 \}, window\.castDeskTuning\)/);
  assert.match(read('cast', 'controls.js'), /idleMs: 30 \* 60 \* 1000/);
});

test('the presenter page polls only while visible, and stops after 30 minutes untouched', () => {
  assert.match(app, /pollMs: 2000/);
  assert.match(app, /idleMs: 30 \* 60 \* 1000/);
  assert.match(controls, /if \(!conn\.live\(\) \|\| document\.hidden\) return;/);
  assert.match(appOwn, /live: \(\) => Boolean\(tokenStore\.get\(\)\),/);
  assert.match(app, /getDisplayMedia\(\{ video: \{ frameRate: 30 \}, audio: true \}\)/);
  assert.match(app, /canShareScreen\(\)/);
});

test('the TV asks to resume its room on load and only soft-closes it on pagehide (KVBC Awana 13)', () => {
  assert.match(screen, /'\/v1\/cast\/open', \{ method: 'POST', body: \{ \.\.\.\(mayResume \? \{ resume: true \} : \{\}\)/);
  // An app before 13 (its bridge has no onClickerOff) leaves the room open when the TV shows something else: never resume with it.
  assert.match(screen, /const mayResume = !host \|\| typeof host\.onClickerOff === 'function';/);
  assert.match(readFileSync(path.join(SITE, '..', 'printer', 'electron-app', 'static', 'display', 'cast-preload.cjs'), 'utf8'), /exposeInMainWorld\('awanaCastHost'/);
  assert.match(screen, /\/v1\/cast\/close`, \{ method: 'POST', keepalive: true[^\n]*body: '\{"soft":true\}'/);
  assert.ok(!/\/v1\/cast\/close`[^\n]*body: '\{\}'/.test(screen), 'pagehide never clears the room at once');
});

test('the TV opens its room, closes it on pagehide, and does neither in configure mode', () => {
  assert.match(screen, /'\/v1\/cast\/open', \{ method: 'POST'/);
  assert.match(screen, /addEventListener\('pagehide'/);
  assert.match(screen, /\/v1\/cast\/close`, \{ method: 'POST', keepalive: true/);
  assert.match(screen, /localStorage\.getItem\(SESSION_KEY\)/);
  assert.match(screen, /Authorization: `Bearer \$\{s\}`/);
  assert.match(screen, /what === 'cast'/);
  assert.match(screen, /youtube-nocookie\.com/);
  assert.match(screen, /pdf\.js\/3\.11\.174\//);
  assert.match(screen, /'\/v1\/cast\/screen\/now'/);
  // Configure mode (KVBC Awana's Settings window): a note, then return before anything opens.
  const start = screen.slice(screen.indexOf('async function start()'));
  const cfg = start.slice(0, start.indexOf('drawCode();'));
  assert.match(cfg, /if \(CONFIGURE\) \{[\s\S]*Cast is on\.[\s\S]*return;\s*\}/);
  assert.ok(!/openRoom|openLive|pagehide/.test(cfg));
  assert.ok(start.indexOf('if (CONFIGURE)') < start.indexOf('openRoom()'));
  assert.ok(start.indexOf('if (CONFIGURE)') < start.indexOf("addEventListener('pagehide'"));
  // ICE servers come ONLY from the Worker (owner 2026-11-08 picked the Cloudflare relay;
  // worker/src/turn.js): no page names a STUN/TURN address or holds a credential itself.
  assert.ok(!/stun:|turns?:/.test(screen + app));
});

test('the church\'s look, never Awana\'s', () => {
  for (const f of ['kvbc-logo.png', 'kvbc-logo-white.png', 'fonts/Jost-Variable.ttf', 'fonts/Almarai-Regular.ttf', 'fonts/Almarai-Bold.ttf', 'fonts/OFL-Jost.txt', 'fonts/OFL-Almarai.txt']) {
    assert.ok(existsSync(path.join(SITE, 'cast', 'church', f)), f);
  }
  assert.match(css, /--green: #344F3D/);
  assert.match(css, /font-family: 'Jost'/);
  for (const src of [page, screenPage, app, screen, css]) {
    assert.ok(!/shared\/brand|brand\/tokens|Paytone|Londrina|fonts\.googleapis|fonts\.gstatic/.test(src));
    assert.ok(!/-gradient\(|blur\(|box-shadow/.test(src), 'flat: no gradients or blur');
  }
  // "Awana" may appear only inside the address awana.kvbchurch.org and internal names.
  const visible = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/awana\.kvbchurch\.org/gi, '');
  assert.ok(!/awana/i.test(visible(page)));
  assert.ok(!/awana/i.test(visible(screenPage)));
  const quoted = (js) => (js.match(/'[^'\n]*'|`[^`\n]*`/g) || []).filter((s) => /\s/.test(s)).join('\n').replace(/awana\.kvbchurch\.org/gi, '').replace(/KVBC Awana/g, '');
  assert.ok(!/awana/i.test(quoted(app)), 'no "Awana" in the presenter page\'s words');
  assert.ok(!/awana/i.test(quoted(screen)), 'no "Awana" on the TV but the app\'s own name');
});

test('the build copies both pages, the church kit and the shared modules (into Cast\'s own site)', () => {
  assert.match(build, /const out = CAST_OUT;/);
  assert.match(build, /\['classroomRemote\.js', 'screenShare\.js'\]/);
  for (const f of ['index.html', 'screen/index.html', 'screen/screen.js', 'shared/screenShare.js', 'church/church.css']) assert.ok(build.includes(`'${f}'`), f);
});

// PowerPoint (owner 2026-11-08: "Support pptx upload and show a preview on the phone
// screen", the exact copy; current + next on the phone).
test('a PowerPoint is turned into slides; a PDF goes as it is; anything else says why', () => {
  assert.equal(isPresentation({ name: 'Easter.PPTX', type: '' }), true);
  assert.equal(isPresentation({ name: 'x', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), true);
  assert.equal(isPresentation({ name: 'old.ppt', type: '' }), true);
  assert.equal(isPresentation({ name: 'a.pdf', type: 'application/pdf' }), false);
  assert.deepEqual(slidesChoice({ name: 'a.pptx', type: '', size: 1000 }, R), { ok: true, kind: 'pptx' });
  assert.deepEqual(slidesChoice({ name: 'a.pdf', type: 'application/pdf', size: 1000 }, R), { ok: true, kind: 'pdf' });
  assert.match(slidesChoice({ name: 'a.pptx', type: '', size: 41 * 1024 * 1024 }, R).error, /40 MB at most/);
  assert.match(slidesChoice({ name: 'a.docx', type: 'application/msword', size: 10 }, R).error, /PDF or a PowerPoint/);
  assert.match(SLIDES_ACCEPT, /\.pptx/);
  assert.match(SLIDES_ACCEPT, /application\/pdf/);
});

test('the PowerPoint\'s progress and failures in plain words', () => {
  assert.match(convertWords('converting', '', 0), /about a minute\.$/);
  assert.match(convertWords('converting', '', 70), /\(1:10\)/);
  assert.match(convertWords('converting', '', 200), /GitHub may be busy/);
  assert.match(convertWords('failed', 'type'), /not a PowerPoint/);
  assert.match(convertWords('failed', 'too-big'), /20 MB/);
  assert.match(convertWords('failed', 'whatever'), /Save it as a PDF/);
  assert.equal(convertWords('done'), '');
});

test('the preview: this slide, the next, none past the last', () => {
  assert.deepEqual(slideView(3, 12), { now: 3, next: 4, label: 'Slide 3 of 12', first: false, last: false });
  assert.deepEqual(slideView(12, 12), { now: 12, next: 0, label: 'Slide 12 of 12', first: false, last: true });
  assert.deepEqual(slideView(40, 12).now, 12);
  assert.deepEqual(slideView(0, 0), { now: 1, next: 2, label: 'Slide 1', first: true, last: false });
});

test('a PowerPoint is scrambled in the browser before it leaves; the preview reads the room\'s file with the token', () => {
  assert.match(app, /crypto\.subtle\.encrypt\(\{ name: 'AES-GCM', iv \}/);
  assert.match(app, /'\/v1\/cast\/convert', \{ method: 'POST', body: \{ bytes: bytes\.length/);
  assert.match(app, /\/v1\/cast\/convert\/\$\{id\}\/start`, \{ method: 'POST', body: \{ key \}/);
  assert.match(controls, /conn\.path\(`\/v1\/cast\/files\/\$\{encodeURIComponent\(id\)\}`\)\}`, \{ headers: conn\.headers\(\)/);
  // A slide in the strip is a press straight to it; Back/Next step.
  assert.match(app, /press\('page', \{ to \}/);
  assert.match(app, /press\('page', \{ step \}/);
  assert.equal(R.sanitizeClassroomPress('page', { to: 5 }).data.to, 5);
  // pdf.js from cdnjs, the TV's version; strip thumbnails drawn only when seen.
  assert.match(previewJs, /cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\/3\.11\.174\//);
  assert.match(screen, /pdf\.js\/3\.11\.174/);
  assert.match(previewJs, /new IntersectionObserver/);
  assert.match(page, /data-slide="now"/);
  assert.match(page, /data-slide="next"/);
  assert.match(page, /data-slide-strip/);
  assert.match(build, /'preview\.js'/);
  assert.match(build, /'controls\.js'/);
});

// Owner 2026-11-08, later: one phone at a time, Display code, the TV's QR (and the
// KVBC_Guest note), YouTube search, Facebook videos, video files.
test('the QR link carries the code in the fragment; the page connects with it and cleans the address', () => {
  assert.equal(codeFromHash('#code=123456'), '123456');
  assert.equal(codeFromHash('#x=1&code=654321'), '654321');
  assert.equal(codeFromHash('#code=012345'), '');
  assert.equal(codeFromHash(''), '');
  assert.match(screen, /`\$\{presenterUrl\(location\.href\)\}#code=\$\{d\}`/);
  assert.match(app, /codeFromHash\(location\.hash\)/);
  assert.match(app, /history\.replaceState\(null, '', location\.pathname \+ location\.search\)/);
  // The QR library is one module, qr.js, shared with the lobby computer's desk.
  assert.match(read('cast', 'qr.js'), /cdnjs\.cloudflare\.com\/ajax\/libs\/qrcode-generator\/1\.4\.4\//);
  assert.match(read('cast', 'qr.js'), /sc\.integrity = QR_LIB_SRI;/);
  assert.match(screen, /import \{ drawQrCode \} from '\.\.\/qr\.js';/);
  assert.match(screenPage, /id="qr"/);
});

test('the TV and the share step say a laptop joins KVBC_Guest first', () => {
  assert.match(screenPage, /Join the <b>KVBC_Guest<\/b> Wi-Fi first \(no password\)/);
  assert.match(screenPage, /<figcaption>Or scan with your phone&rsquo;s camera<\/figcaption>/);
  assert.match(page, /Join the KVBC_Guest Wi-Fi first/);
});

test('Disconnect frees the room; Display code also puts the TV back to its code', () => {
  assert.match(app, /'\/v1\/cast\/leave', \{ method: 'POST', body: takeDown \? \{ takeDown: true \} : \{\} \}/);
  // Owner 2026-11-29 (the interface review): renamed from "Display code" (it clears the TV), and a second tap.
  // Owner 2026-12-01 (the visitor first): it is the page's "Done", asked once.
  assert.match(page, /id="btn-code">Done</);
  assert.match(app, /twoTaps\(\$\('btn-code'\), 'Tap again to finish', \(\) => leave\(true\)\);/);
  // Disconnect asks again only while something is up (it would end a live screen share).
  assert.match(app, /twoTaps\(\$\('leave'\), 'Tap again to disconnect', \(\) => leave\(false\), somethingUp\);/);
  assert.match(app, /const CONFIRM_MS = 4000;/);
});

// Owner 2026-11-15: "Hand the presenter spot to a second person with one tap, where today a
// second person is simply refused."
test('pass the remote: a one-time code and its QR, taken on the join screen; the passer is told calmly', () => {
  assert.equal(passFromHash('#pass=482913'), '482913');
  assert.equal(passFromHash('#x=1&pass=482913'), '482913');
  assert.equal(passFromHash('#pass=082913'), '');
  assert.equal(passFromHash('#code=482913'), '');
  assert.equal(passUrl('https://cast.kvbchurch.org', '482913'), 'https://cast.kvbchurch.org/#pass=482913');
  assert.equal(passUrl('https://cast.kvbchurch.org/', '482913'), 'https://cast.kvbchurch.org/#pass=482913');
  const t = 1_000_000;
  assert.deepEqual(passWords(t + 120000, t).live, true);
  assert.match(passWords(t + 114000, t).words, /^Good for 1:54\./);
  assert.match(passWords(t + 400, t).words, /^Good for 0:01\./);
  assert.equal(passWords(t, t).live, false);
  assert.match(passWords(t - 5, t).words, /ran out/);
  assert.equal(R.CAST_PASS_TTL_MS, 2 * 60 * 1000);
  // The phone page: the button, the card with the code and its QR, a local countdown only.
  assert.match(page, /id="btn-pass"[^>]*>Pass the remote to someone else</);
  assert.match(page, /id="pass-card" hidden/);
  assert.match(page, /id="pass-qr"/);
  assert.match(appOwn, /'\/v1\/cast\/pass', \{ method: 'POST', body: \{\} \}/);
  assert.match(appOwn, /'\/v1\/cast\/pass', \{ method: 'POST', body: \{ cancel: true \} \}/);
  assert.match(appOwn, /drawQrCode\(\$\('pass-qr'\), passUrl\(location\.origin, r\.body\.code\)/);
  assert.match(appOwn, /passTimer = setInterval\(tickPass, 1000\)/);
  // Taken from the link or the code field; a 401 `passed` is said calmly, not in red.
  assert.match(appOwn, /passFromHash\(location\.hash\)/);
  assert.match(appOwn, /body\.reason === 'passed'\) showJoin\('', false, true\)/);
  assert.match(appOwn, /'You passed the remote'/);
  assert.match(controls, /conn\.refused\([^;]*, r\.body, headers\)/);
  // The desk has none of it (its Disconnect the presenter stays).
  assert.doesNotMatch(read('cast', 'desk', 'index.html'), /btn-pass|Pass the remote/);
});

test('YouTube search results, Facebook links and video files become presses the shared rules accept', () => {
  assert.equal(resultPress({ youtube: 'dQw4w9WgXcQ', title: 'Song' }, R).press.data.item.youtube, 'dQw4w9WgXcQ');
  assert.equal(facebookPress({ link: 'https://www.facebook.com/kvbchurch/videos/1234567890/' }, R).press.data.item.kind, 'facebook');
  assert.match(facebookPress({ link: 'https://example.org/v' }, R).error, /Copy link/);
  assert.equal(fileProblem({ type: 'video/mp4', size: 5 }, 'clip', R), '');
  assert.match(fileProblem({ type: 'video/mp4', size: 201 * 1024 * 1024 }, 'clip', R), /200 MB/);
  assert.match(fileProblem({ type: 'image/png', size: 5 }, 'clip', R), /Choose a video/);
  assert.equal(filePress({ id: 'fabcdefghijkl', type: 'video/mp4' }, 'Skit', R).press.data.item.kind, 'clip');
  assert.match(app, /\/v1\/cast\/youtube\?q=\$\{encodeURIComponent\(q\)\}/);
  // The TV: one set of controls for YouTube and clips; each takes itself down at its end.
  // Facebook (security, 2026-11-09): never its SDK on the session-holding TV page, only
  // its plain cross-origin iframe player, sandboxed, from the validated link; it cannot
  // report its end, so it stays up until Back.
  assert.doesNotMatch(screen, /connect\.facebook\.net/);
  assert.doesNotMatch(screen, /\bFB\.|fbAsyncInit/);
  assert.match(screen, /https:\/\/www\.facebook\.com\/plugins\/video\.php\?\$\{q\}/);
  assert.match(screen, /const clean = R\.facebookVideoFrom\(href\);\n  if \(!clean\) return '';/);
  assert.match(screen, /frame\.setAttribute\('sandbox', 'allow-scripts allow-same-origin allow-presentation'\)/);
  assert.match(screen, /v\.addEventListener\('ended', ended\)/);
  assert.match(screen, /R\.CLASSROOM_PLAYABLE_KINDS\.includes\(b\.kind\) && media/);
});

// Owner 2026-11-08, after a real try: "a laptop that was on the network didn't connect.
// We got a black screen. That can't happen. Any way to make this work over the Web?"
// (the Cloudflare relay); "the pin should not show up by default until it's clicked on,
// same with the QR code".
test('both ends ask the Worker for the relay before the offer and the answer', () => {
  assert.match(app, /\/v1\/cast\/ice\?id=\$\{encodeURIComponent\(id\)\}/);
  assert.match(app, /startSharing\(\{\n\s+stream,\n\s+iceServers,/);
  assert.match(screen, /\/v1\/cast\/screen\/ice\?id=\$\{encodeURIComponent\(id\)\}/);
  assert.match(screen, /answerShare\(\{\n      iceServers,/);
});

test('never a black screen: the picture shows only once it arrives, and a share that does not arrive says so and goes back', () => {
  assert.match(screen, /v\.style\.visibility = 'hidden';/);
  assert.match(screen, /if \(!v\.videoWidth\) return;/);
  assert.match(screen, /shareFailed\(entry, 'The presenter\\u2019s screen did not arrive\.'\)/);
  assert.match(screen, /request\('\/v1\/cast\/screen\/back'/);
  assert.match(app, /giveUp\(id, 'Your screen did not reach the TV\./);
  assert.match(app, /CONNECT_WAIT_MS\);/);
});

test('the code and QR stay hidden until a click, the tray or Display code asks', () => {
  assert.match(screenPage, /<section class="layer card code-hidden" id="card">/);
  assert.match(screenPage, /\.card\.code-hidden \.code, \.card\.code-hidden \.qr \{ display: none !important; \}/);
  // The house slide (owner 2026-11-11) replaced the "Click this screen to show the code" card:
  // since 2026-11-29 the house slide is the logo alone (no hint line); every way of asking for the
  // code (a click or key on the TV, the tray, a presenter) is as it was.
  assert.ok(!/Click this screen to show the code/.test(screenPage));
  assert.match(screen, /document\.addEventListener\('pointerdown', \(\) => \{ if \(layer\.hidden\) reveal\(\); \}\);/);
  assert.match(screen, /const asked = Number\(r\.body\.revealAt\) \|\| 0;/);
  assert.match(screen, /REVEAL_MS = 5 \* 60 \* 1000/);
});

// Owner 2026-11-11: "All of those sound fantastic. Let's build them" (the house slide).
test('the house slide: the white church logo alone on black, one optional line from the desk, shown while the code is hidden', () => {
  // The TV: a cream layer with the church's own logo, the line (hidden while empty) and the hint.
  assert.match(screenPage, /<section class="layer house is-away" id="house">/);
  assert.match(screenPage, /\.house \{ background: #000; color: var\(--cream\);/);
  assert.match(screenPage, /<img class="house-logo" src="\.\.\/church\/kvbc-logo-white\.png" alt="Kennebec Valley Baptist Church"/);
  // The logo alone (owner 2026-11-29), plus, while nobody is connected, one quiet line at the
  // foot for a visiting presenter (owner 2026-12-02: "Yes make all the changes").
  assert.match(screenPage, /<p class="house-hint" id="house-hint" hidden>Presenting tonight\? Ask for the code\.<\/p>/);
  assert.match(screen, /\$\('house-hint'\)\.hidden = r\.body\.presenter === true;/);
  assert.match(screenPage, /<p class="house-line" id="house-line" hidden><\/p>/);
  // Up exactly while the code is hidden; never over a calm note or in configure mode.
  // ... and only while nothing is up (the e2e click-through: the logo showed through every fade
  // from one thing to the next): every show or hide of the layer redraws it.
  assert.match(screen, /const on = !CONFIGURE && !calmNote && \$\('card'\)\.classList\.contains\('code-hidden'\) && layer\.hidden;/);
  assert.equal((screen.match(/layer\.hidden = (true|false);\n\s*drawHouse\(\);/g) || []).length, (screen.match(/layer\.hidden = (true|false);/g) || []).length);
  const reveal = screen.slice(screen.indexOf('function reveal()'), screen.indexOf('/* ── The room ── */'));
  assert.equal((reveal.match(/drawHouse\(\);/g) || []).length, 2, 'asking for the code puts the house slide away; hiding it brings it back');
  // The line comes with the TV's one read (no request of its own), cleaned by the shared rule, as text.
  assert.match(screen, /drawHouseLine\(r\.body\.house\);/);
  assert.match(screen, /const \{ line \} = R\.sanitizeHouse\(house\);/);
  assert.ok(!/\/v1\/cast\/desk\/house|\/house'/.test(screen), 'the TV never asks for the house slide by itself');
  assert.ok(!/innerHTML/.test(screen + controls + appOwn));
  // The desk: the one place it is set. More, House slide (with Show now beside it), a field of
  // 60, saved through the desk route.
  const deskPage = read('cast', 'desk', 'index.html');
  const desk = read('cast', 'desk', 'desk.js');
  assert.match(deskPage, /id="more-house"[\s\S]*?<b>House slide<\/b><small>When nothing else is on<\/small>[\s\S]*?id="house-show"[^>]*>Show now</);
  assert.match(desk, /\$\('more-house'\)\.addEventListener\('click', \(\) => openSetting\('p-house', 'House slide'\)\);/);
  assert.match(deskPage, /<label for="house-line">House slide line<\/label>/);
  assert.match(deskPage, /<input type="text" id="house-line" maxlength="60"/);
  assert.equal(R.CAST_HOUSE_LINE_MAX, 60);
  assert.match(desk, /ui\.request\('\/v1\/cast\/house', \{ method: 'PUT', body: \{ line \} \}\)/);
  assert.match(desk, /if \(document\.activeElement !== el\) el\.value = line;/, 'never over what someone is typing');
  assert.ok(!/innerHTML/.test(desk));
  // The phone page has no such field: a guest cannot change the church's slide.
  assert.ok(!/house/i.test(page + appOwn));
});

// Owner 2026-11-11: "All of those sound fantastic. Let's build them" (a countdown and a clock).
test('a countdown: minutes and seconds become a press the shared rules take, or one plain sentence', () => {
  const five = timerPress({ minutes: '5', seconds: '0', title: '  Starting   in ' }, R);
  assert.ok(five.ok);
  assert.equal(five.press.action, 'item');
  assert.deepEqual({ ...five.press.data.item, id: 'x' }, { id: 'x', kind: 'timer', title: 'Starting in', seconds: 300 });
  assert.equal(timerPress({ minutes: '', seconds: '15' }, R).press.data.item.seconds, 15);
  assert.equal(timerPress({ minutes: ' 60 ', seconds: 0 }, R).press.data.item.seconds, 3600);
  assert.equal(timerPress({ minutes: 1, seconds: '30' }, R).press.data.item.title, '');
  assert.match(timerPress({ minutes: '0', seconds: '0' }, R).error, /from 15 seconds to 60 minutes/);
  assert.match(timerPress({ minutes: '60', seconds: '15' }, R).error, /from 15 seconds to 60 minutes/);
  assert.match(timerPress({ minutes: '2', seconds: '20' }, R).error, /steps of 15/);
  assert.match(timerPress({ minutes: 'five', seconds: '0' }, R).error, /as a number/);
  assert.match(timerPress({ minutes: '-5', seconds: '0' }, R).error, /as a number/);
  const c = clockPress(R);
  assert.ok(c.ok);
  assert.deepEqual({ ...c.press.data.item, id: 'x' }, { id: 'x', kind: 'clock', title: '' });
});

test('the time left rounds up and holds at 0; the clock is 12-hour with am and pm, no seconds', () => {
  assert.equal(timerLeft(300000, 800), 300);
  assert.equal(timerLeft(300000, 1000), 299);
  assert.equal(timerLeft(300000, 299999), 1);
  assert.equal(timerLeft(300000, 300000), 0);
  assert.equal(timerLeft(300000, 999999), 0);
  assert.equal(timerLeft(undefined, 5), 0);
  assert.equal(minSec(timerLeft(300000, 800)), '5:00');
  assert.equal(minSec(timerLeft(3600000, 0)), '60:00', 'always m:ss: the full hour is 60:00, never 1:00:00');
  assert.equal(minSec(9), '0:09');
  assert.equal(minSec(-3), '0:00');
  assert.match(screen, /const text = minSec\(left\);/);
  assert.deepEqual(clockWords(new Date(2026, 10, 11, 18, 5, 59)), { time: '6:05', ampm: 'pm', date: 'Wednesday, November 11' });
  assert.deepEqual(clockWords(new Date(2026, 10, 11, 0, 0)), { time: '12:00', ampm: 'am', date: 'Wednesday, November 11' });
  assert.deepEqual(clockWords(new Date(2026, 10, 15, 12, 30)), { time: '12:30', ampm: 'pm', date: 'Sunday, November 15' });
  assert.equal(clockWords(new Date(2026, 0, 1, 9, 7)).time, '9:07');
});

test('the Worker\'s clock: the offset comes from the tightest round trip of the last few', () => {
  const k = createSkew({ max: 3 });
  assert.equal(k.offset(), 0);
  k.add(1000, 1400, 6200); // 400 ms trip: offset 5000
  assert.equal(k.offset(), 5000);
  k.add(2000, 2020, 7060); // 20 ms trip: offset 5050, the tighter one wins
  assert.equal(k.offset(), 5050);
  k.add(3000, 3900, 9000); // a slow one changes nothing
  assert.equal(k.offset(), 5050);
  k.add(4000, 4000, 'x'); k.add(4000, 3000, 9000); k.add(NaN, 1, 2);
  assert.equal(k.offset(), 5050, 'junk is no sample');
  // Old samples age out by count, so a drifting clock is followed.
  k.add(5000, 5100, 10050); k.add(6000, 6100, 11050);
  assert.equal(k.offset(), 5000);
});

test('a countdown and the clock: on the TV, in the words, and as choices on both control pages', () => {
  const timer = R.sanitizeStage({ show: { button: { id: 'babcdefgh', kind: 'timer', seconds: 300, title: 'Starting in', endsAt: 300000 }, at: 1, page: 1 } });
  assert.deepEqual(tvWords({ stage: timer, now: null, screenOnline: true }, { at: 800 }), { main: 'On the TV now: a countdown: Starting in', sub: '5:00 left', online: true });
  assert.equal(tvWords({ stage: timer, now: null, screenOnline: true }, { at: 240500 }).sub, '1:00 left');
  assert.match(tvWords({ stage: timer, now: null, screenOnline: true }, { at: 300000 }).sub, /^Time is up\. It holds at 0:00/);
  assert.equal(tvWords({ stage: timer, now: null, screenOnline: false }, { at: 800 }).sub, 'Waiting for the TV to pick it up.');
  const bare = R.sanitizeStage({ show: { button: { id: 'babcdefgh', kind: 'timer', seconds: 60, endsAt: 60000 }, at: 1, page: 1 } });
  assert.equal(tvWords({ stage: bare, now: null, screenOnline: true }, { short: true, at: 0 }).main, 'A countdown');
  const clockUp = R.sanitizeStage({ show: { button: { id: 'babcdefgh', kind: 'clock' }, at: 1, page: 1 } });
  assert.deepEqual(tvWords({ stage: clockUp, now: null, screenOnline: true }), { main: 'On the TV now: the clock', sub: '', online: true });
  // The TV: the countdown per animation frame on its own clock plus the Worker's offset
  // (serverNow on the read it already makes), holding at 0:00; the clock by the minute. No sound.
  assert.match(screen, /clockSync\.add\(sentAt, Date\.now\(\), r\.body\.serverNow\);\n  skew = clockSync\.offset\(\);/);
  assert.match(screen, /const left = timerLeft\(b\.endsAt, Date\.now\(\) \+ skew\);/);
  assert.match(screen, /timerFrame = left > 0 \? requestAnimationFrame\(tick\) : 0;/);
  assert.match(screen, /clockTimer = setTimeout\(tick, 60000 - \(now\.getTime\(\) % 60000\) \+ 40\);/);
  assert.match(screen, /cancelAnimationFrame\(timerFrame\);/);
  const faces = screen.slice(screen.indexOf('/* ── A countdown and the clock ── */'), screen.indexOf('/* ── A picture ── */'));
  assert.ok(faces.length > 500 && !/request\(|fetch\(|Audio|playTones|innerHTML/.test(faces), 'no Worker call, no sound, text only');
  assert.match(screenPage, /\.face-figures \{[^}]*var\(--heading\);[^}]*font-variant-numeric: tabular-nums;/);
  assert.match(screenPage, /\.face-figures span \{ display: inline-block; width: \.62em; text-align: center; \}/);
  // The control pages: two more choices, the same ids on both, wired once in the shared controls.
  const deskPage = read('cast', 'desk', 'index.html');
  for (const src of [page, deskPage]) {
    for (const id of ['p-timer', 'timer-form', 'timer-picks', 'timer-min', 'timer-sec', 'timer-title', 'p-clock', 'clock-show']) assert.match(src, new RegExp(`id="${id}"`), id);
    assert.deepEqual([...src.matchAll(/data-min="(\d+)"/g)].map((m) => m[1]), ['1', '2', '5', '10', '15']);
    assert.deepEqual([...src.slice(src.indexOf('id="timer-sec"')).matchAll(/<option value="(\d+)">/g)].map((m) => m[1]), ['0', '15', '30', '45']);
    assert.match(src, /id="timer-title" maxlength="60" placeholder="Starting in"/);
  }
  assert.match(controls, /\$\('timer-form'\)\.addEventListener\('submit', sendTimer\);/);
  assert.match(controls, /\$\('clock-show'\)\.addEventListener\('click', sendClock\);/);
  // "On the TV now" ticks locally from the state it already has: a redraw, never a request.
  assert.match(controls, /if \(counting && !timerTick\) timerTick = setInterval\(render, 500\);/);
  assert.match(controls, /if \(!counting && timerTick\) \{ clearInterval\(timerTick\); timerTick = 0; \}/);
  assert.match(controls, /skew\.add\(sentAt, Date\.now\(\), r\.body\.serverNow\);/);
  const render = controls.slice(controls.indexOf('  function render() {'), controls.indexOf('  /* ── Presses ── */'));
  assert.ok(!/request\(|fetch\(|poll\(/.test(render), 'drawing asks the Worker nothing');
  assert.match(read('cast', 'desk', 'desk.js'), /timer: 'A countdown is up', clock: 'The clock is up'/);
});

// Owner 2026-11-11: "Load several things before the event (a video, the slides, a picture)
// and tap through them in order" (the line-up; since KVBC Awana 12 the plan, with sections:
// its helpers and pages are tested in castPlan.test.mjs).
test('an item press becomes a plan entry; a countdown loads without its end', () => {
  const made = lineupEntryFrom(textPress({ text: 'Welcome' }, R), R);
  assert.ok(made.ok);
  assert.equal(made.entry.id, made.entry.item.id);
  assert.equal(made.entry.item.kind, 'text');
  assert.ok(!lineupEntryFrom({ ok: false, error: 'Type something to show first.' }, R).ok);
  assert.equal(lineupEntryFrom({ ok: false, error: 'Type something to show first.' }, R).error, 'Type something to show first.');
  const t = lineupEntryFrom(timerPress({ minutes: '5', seconds: '0' }, R), R);
  assert.deepEqual(Object.keys(t.entry.item).sort(), ['id', 'kind', 'seconds', 'title']);
  assert.deepEqual(entryWords({ kind: 'clock', title: '' }), { kind: 'Clock', title: 'The time and the date' });
});

test('the plan on both control pages: always on the desk\'s rail (no page of its own), on the phone under the TV', () => {
  const deskPage = read('cast', 'desk', 'index.html');
  const rail = deskPage.slice(deskPage.indexOf('<aside class="rail">'), deskPage.indexOf('</aside>', deskPage.indexOf('<aside class="rail">')));
  for (const id of ['plan-list', 'plan-empty', 'plan-next']) assert.match(rail, new RegExp(`id="${id}"`), id);
  assert.doesNotMatch(deskPage, /aria-controls="p-lineup"|aria-controls="p-plan"/);
  assert.match(controls, /if \(dest === 'plan'\) \{\n\s+setText\(\$\('pdf-note'\), ''\);\n\s+slidesSet\(\{ phase: 'tv' \}\);/);
});

// Owner 2026-11-29: "a PowerPoint/PDF deck should work with the line-up the way a video or a
// verse does: split into ranges that can be reordered around other items, and a deck item
// that can be expanded to jump to a slide".
test('slide ranges: the words, the preview\'s view, and where a split may go', () => {
  const deck = (extra = {}) => ({ id: 'bentrytwo2', kind: 'pdf', file: 'fabcdefghijkl', type: 'application/pdf', title: 'Store Night', ...extra });
  assert.equal(rangeWords(deck()), '');
  assert.equal(rangeWords(deck({ to: 5 })), 'slides 1-5');
  assert.equal(rangeWords(deck({ from: 6, to: 9 })), 'slides 6-9');
  assert.equal(rangeWords(deck({ from: 6 })), 'slides 6 on');
  assert.equal(rangeWords(deck({ from: 4, to: 4 })), 'slide 4');
  assert.deepEqual(entryWords(deck({ from: 1, to: 5 })), { kind: 'Slides', title: 'Store Night · slides 1-5' });
  assert.deepEqual(entryWords(deck()), { kind: 'Slides', title: 'Store Night' });
  // The whole deck reads exactly as before; a range stops Back and Next at its ends and counts within it.
  assert.deepEqual(slideView(3, 12, {}), slideView(3, 12));
  const v = slideView(7, 12, { from: 6, to: 9 });
  assert.equal(v.label, 'Slide 7 (2 of 4 in slides 6-9)');
  assert.equal(v.ranged, true);
  assert.deepEqual([slideView(6, 12, { from: 6, to: 9 }).first, slideView(9, 12, { from: 6, to: 9 }).last, slideView(9, 12, { from: 6, to: 9 }).next], [true, true, 0]);
  assert.equal(slideView(2, 12, { from: 6, to: 9 }).now, 6, 'held to the range');
  assert.equal(slideView(9, 8, { from: 6, to: 9 }).now, 8, 'and to the deck');
  assert.equal(slideView(7, 0, { from: 6 }).label, 'Slide 7 (from slide 6)');
  assert.equal(slideView(7, 0, { from: 6 }).last, false);
  assert.equal(slideView(5, 0, { to: 5 }).last, true, 'the end of a range is known before the deck is');
  assert.deepEqual(splitPoint(deck({ to: 5 }), '3'), { ok: true, n: 3 });
  assert.equal(splitPoint(deck({ to: 5 }), 5).ok, false);
  assert.match(splitPoint(deck({ from: 6, to: 9 }), 5).error, /from 6 to 8/);
  assert.equal(splitPoint(deck({ from: 4, to: 4 }), 4).error, 'One slide cannot be split.');
  assert.equal(splitPoint(deck(), 'two').error, 'Type the number of a slide.');
  assert.deepEqual(splitPoint(deck({ from: 6 }), 40), { ok: true, n: 40 });
  assert.equal(splitPoint(deck(), 8, 8).ok, false);
  assert.deepEqual(splitPoint(deck(), 7, 8), { ok: true, n: 7 });
});

test('slide ranges on the pages: the TV, the previews, Split and the open strip', () => {
  const deskPage = read('cast', 'desk', 'index.html');
  const planJs = read('cast', 'plan.js');
  // The TV draws only the range's slides; the Worker opens it at its first.
  assert.match(screen, /R\.slideBounds\(stage && stage\.show \? stage\.show\.button : null, pdf\.pages\)/);
  // The previews keep to the range: the strip, Back/Next and the end words.
  assert.ok(controls.includes('preview.show(shown.file, state.stage.show.page, state.now && state.now.button === shown.id ? state.now.pages || 0 : 0, shown);'));
  assert.match(previewJs, /slideView\(shownPage\(\), pages\(\), range\)/);
  assert.match(previewJs, /'End of these slides' : 'End of the slides'/);
  for (const src of [page, deskPage]) assert.match(src, /class="slide-endword">End of the slides</);
  // ONE copy of pdf.js loading and painting: the plan's strip uses the preview's.
  assert.match(previewJs, /export async function openPdfData/);
  assert.match(previewJs, /export function fillSlideStrip/);
  assert.match(planJs, /import \{ fillSlideStrip, openPdfData \} from '\.\/preview\.js';/);
  for (const js of [controls, planJs]) assert.equal((js.match(/getDocument\(/g) || []).length, 0, 'no second pdf.js loader');
  // The strip's deck comes through this page's own credential (fetchPdf), and a click puts
  // the entry up at that slide: one request, no timer.
  assert.match(planJs, /ctx\.fetchPdf\(file\)\.then\(\(data\) => \(data \? openPdfData\(data\) : null\)\)/);
  assert.match(planJs, /onPick: \(n\) => show\(\{ id: entry\.id, page: n \}/);
  // Split asks in the row, never with a browser prompt; it goes through the one edit.
  assert.doesNotMatch(planJs, /\bprompt\(|\bconfirm\(/);
  assert.match(planJs, /edit\(\(sections\) => planSplit\(sections, entry\.id, point\.n, R, /);
  assert.match(planJs, /button\('split', row, 'Split these slides', 'split'\)/);
  assert.match(planJs, /button\('slides', row, open \? 'Hide slides' : 'Show slides', 'slides'\)/);
  // Both pages style the new pieces; the desk never uses data-key (its key hints) for them.
  for (const src of [page, deskPage]) for (const cls of ['.pl-extra', '.pl-split', '.pl-strip']) assert.ok(src.includes(cls), cls);
  assert.doesNotMatch(planJs, /dataset\.key\b/);
});

// Scripture by reference: the free versions the Cast site serves itself, the ESV through the Worker.
const BIBLE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cast', 'bible');
const localLookup = (esv = async () => ({ ok: false, status: 503, body: { error: 'The ESV is not set up yet. Pick another version for now.' } })) => createLookup({
  base: new URL(`file://${BIBLE_DIR}/`),
  fetchFn: async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(u), 'utf8')) }),
  esv,
});

test('Scripture: a reference in a version becomes one press of pages the shared rules take, labelled with the version', async () => {
  const L = localLookup();
  const one = scriptureItem(await L.look('John 3:16', 'KJV'), R);
  assert.ok(one.ok);
  assert.deepEqual({ ...one.press.data.item, id: 'x' }, {
    id: 'x', kind: 'scripture', title: 'John 3:16 (KJV)', ref: 'John 3:16', version: 'KJV', label: 'John 3:16 (KJV)',
    pages: ['[16] For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.'],
  });
  const rom = scriptureItem(await L.look('Romans 8:28-39', 'KJV'), R);
  assert.ok(rom.ok && rom.press.data.item.pages.length > 1);
  for (const p of rom.press.data.item.pages) assert.ok(p.length <= 650);
  assert.match(rom.press.data.item.pages[0], /^\[28\] And we know/);
  assert.equal(scriptureItem(await L.look('Psalm 23', 'KJV'), R).press.data.item.label, 'Psalm 23 (KJV)');
  // Separate verses and across chapters.
  assert.equal(scriptureItem(await L.look('John 3:16, 18', 'KJV'), R).press.data.item.label, 'John 3:16, 18 (KJV)');
  assert.match(scriptureItem(await L.look('John 3:36-4:1', 'KJV'), R).press.data.item.pages[0], /^\[36\] .* \[4:1\] /);
  // The longest 40 verses the parser allows still fit the shared caps.
  assert.ok(scriptureItem(await L.look('2 Kings 23:1-37', 'KJV'), R).ok);
  assert.ok(scriptureItem(await L.look('Esther 8:9', 'KJV'), R).ok);
  assert.equal(scriptureItem(await L.look('John 99:1', 'KJV'), R).ok, false);
  // The ESV: the Worker's answer, its words; no key = the Worker's words.
  assert.match(scriptureItem(await L.look('John 3:16', 'ESV'), R).error, /ESV is not set up/);
  const esv = localLookup(async (q) => ({ ok: true, status: 200, body: { passages: q.split('; ').map(() => ({ verses: [{ n: 16, t: 'For God so loved the world, that he gave his only Son' }] })) } }));
  const e = scriptureItem(await esv.look('John 3:16', 'ESV'), R);
  assert.equal(e.press.data.item.label, 'John 3:16 (ESV)');
  assert.equal(e.press.data.item.pages[0], '[16] For God so loved the world, that he gave his only Son');
  assert.match(scripturePagesWords(1), /one page/);
  assert.match(scripturePagesWords(3), /^3 pages/);
  const up = R.sanitizeStage({ show: { button: rom.press.data.item, at: 1, page: 2 } });
  assert.deepEqual(tvWords({ stage: up, now: null, screenOnline: true }), { main: 'On the TV now: Scripture: Romans 8:28-39 (KJV)', sub: `Page 2 of ${rom.press.data.item.pages.length}`, online: true });
});

test('Scripture on both control pages and the TV: version, suggestions, live preview, show or add, and step its pages', () => {
  const deskPage = read('cast', 'desk', 'index.html');
  for (const src of [page, deskPage]) {
    for (const id of ['p-sc', 'sc-form', 'sc-ver', 'sc-ref', 'sc-suggest', 'sc-hint', 'sc-find', 'sc-note', 'sc-preview', 'sc-label', 'sc-text', 'sc-count', 'sc-notice', 'ctl-pages', 'pages-text', 'pages-label', 'pages-back', 'pages-next']) assert.match(src, new RegExp(`id="${id}"`), id);
    // Crossway's notice and a link to esv.org beside the ESV text (api.esv.org terms).
    assert.ok(src.includes(R.ESV_NOTICE), 'the ESV notice word for word');
    assert.match(src, /<a href="https:\/\/www\.esv\.org" target="_blank" rel="noopener">esv\.org<\/a>/);
  }
  // The books from this site; the ESV through the Worker with the page's own sign-in.
  assert.match(controls, /base: new URL\('\.\/bible\/', import\.meta\.url\),/);
  assert.match(controls, /esv: \(q\) => request\(`\/v1\/scripture\/esv\?q=\$\{encodeURIComponent\(q\)\}`\),/);
  assert.match(controls, /attachAutocomplete\(\{ input: \$\('sc-ref'\), list: \$\('sc-suggest'\), hint: \$\('sc-hint'\)/);
  // KJV is the default (the shared rules' CAST_SCRIPTURE_VERSION).
  assert.match(controls, /sel\.value = R\.SCRIPTURE_VERSIONS\.some\(\(v\) => v\.id === saved\) \? saved : R\.CAST_SCRIPTURE_VERSION;/);
  assert.match(controls, /\$\('sc-form'\)\.addEventListener\('submit', sendScripture\);/);
  assert.match(controls, /press\('page', \{ step \}/);
  // The TV: the reference in the church's look, Almarai words fitted, a page at a time.
  assert.match(screen, /else if \(b\.kind === 'scripture'\) drawScripture\(b, show\.page\);/);
  assert.match(screen, /next\.show\.button\.kind === 'scripture' && next\.show\.page !== shownPage/);
  assert.match(screen, /R\.scriptureRuns\(b\.pages\[n - 1\]\)/);
  assert.match(screenPage, /\.verse-ref \{[^}]*var\(--heading\)/);
  assert.match(screenPage, /\.verse-words \{[^}]*var\(--body\)/);
  const verse = screen.slice(screen.indexOf('/* ── Scripture: one page at a time'), screen.indexOf('/* ── A countdown and the clock ── */'));
  assert.ok(verse.length > 400 && !/request\(|fetch\(|innerHTML/.test(verse), 'no Worker call, text only');
  // The build carries the code and every free version into the Cast site and the classroom.
  assert.match(build, /copyBible\(path\.join\(out, 'bible'\)\);/);
  assert.match(build, /copyBible\(path\.join\(classroomOut, 'bible'\)\);/);
  // Only the King James text is served (owner 2026-11-29: "let's only use King James and ESV").
  assert.match(build, /const BIBLE_VERSIONS = Object\.freeze\(\['kjv'\]\);/);
});

// Owner 2026-11-08: "Everything this does should have professional animations and
// transitions" (the TV and the presenter page). Motion lives ONLY inside the
// prefers-reduced-motion: no-preference blocks, so "reduce motion" sees the finished page.
// Owner 2026-11-15: "Drag on the phone's preview and a dot follows on the TV."
test('the pointer: a place is two fractions of the slide where it is drawn', () => {
  const box = { left: 10, top: 20, width: 320, height: 180 };
  // A 4:3 slide in a 16:9 box: pillarboxed, centred.
  assert.deepEqual(containRect(box, 4 / 3), { left: 50, top: 20, width: 240, height: 180 });
  // A 16:9 slide in a 4:3 box: letterboxed.
  assert.deepEqual(containRect({ left: 0, top: 0, width: 400, height: 300 }, 16 / 9), { left: 0, top: 37.5, width: 400, height: 225 });
  assert.equal(containRect(box, 0), null);
  assert.equal(containRect({ left: 0, top: 0, width: 0, height: 10 }, 1), null);
  const slide = containRect(box, 4 / 3);
  assert.deepEqual(pointIn(slide, 170, 110), { x: 0.5, y: 0.5 });
  assert.deepEqual(pointIn(slide, 0, 400), { x: 0, y: 1 });
  assert.deepEqual(pointIn(slide, 50 + 240 / 3, 20), { x: 0.3333, y: 0 });
  // Every place the page sends is one the shared rules take as it is.
  for (const p of [pointIn(slide, 170, 110), pointIn(slide, -50, 999)]) assert.deepEqual(R.sanitizePointer({ ...p, on: true }), { ...p, on: true });
});

test('the pointer is sent the newest place only, at most one a gap, never two at once, and the lift always', async () => {
  let t = 0;
  const timers = [];
  const sent = [];
  let answer = null;
  const th = createPointerThrottle({
    gapMs: R.CAST_POINTER_GAP_MS,
    now: () => t,
    later: (fn, ms) => timers.push({ fn, at: t + ms }),
    send: (p) => { sent.push(p); return new Promise((ok) => { answer = ok; }); },
  });
  const settle = () => new Promise((ok) => setTimeout(ok, 0));
  const run = async (to) => { t = to; for (const x of timers.splice(0)) if (x.at <= t) x.fn(); else timers.push(x); await settle(); };
  th.push({ x: 0.1, y: 0.1, on: true });
  await settle();
  assert.equal(sent.length, 1);
  // While that one is on its way, and inside the gap: only the newest waits.
  t = 30; th.push({ x: 0.2, y: 0.2, on: true });
  t = 60; th.push({ x: 0.3, y: 0.3, on: true });
  await run(200);
  assert.equal(sent.length, 1, 'never a second while one is on its way');
  answer(); await settle();
  assert.deepEqual(sent.at(-1), { x: 0.3, y: 0.3, on: true });
  assert.equal(sent.length, 2);
  // The lift inside the gap still goes, after the gap.
  answer(); await settle();
  t = 210; th.push({ x: 0.4, y: 0.4, on: false });
  await settle();
  assert.equal(sent.length, 2);
  await run(400);
  assert.deepEqual(sent.at(-1), { x: 0.4, y: 0.4, on: false });
  assert.equal(R.CAST_POINTER_GAP_MS, 125);
});

test('the pointer on the pages: drag on the big slide (and the desk\'s miniature), the dot on the TV from the ring alone', () => {
  // The phone and the desk: the big slide takes the drag; the desk's live miniature too.
  assert.match(previewJs, /export function attachPointer\(el, \{ rect, send, gapMs \}\)/);
  assert.match(previewJs, /el\.setPointerCapture\(id\)/);
  assert.match(previewJs, /attachPointer\(q\('\.slide-now'\)/);
  assert.match(controls, /request\('\/v1\/cast\/pointer', \{ method: 'POST', body: p/);
  assert.match(controls, /gapMs: R\.CAST_POINTER_GAP_MS/);
  assert.match(controls, /attachPointer\(mini, \{/);
  assert.match(controls, /\(shown\.kind === 'pdf' \|\| shown\.kind === 'slide'\) && !state\.stage\.black/); // a Cast slide too (KVBC Awana 12)
  for (const html of [page, read('cast', 'desk', 'index.html')]) {
    assert.match(html, /\.slide-now \{ touch-action: none; cursor: crosshair; \}/);
    assert.match(html, /class="slide-hint"/);
  }
  // The TV: the ring carries the place; the dot moves without a read, only over its slides.
  assert.match(screen, /const pointer = pointerOf\(e\.data\);\n {4}if \(pointer\) \{ drawPointer\(pointer\); return; \}/);
  assert.match(screen, /raw\.button !== shown\.id/);
  assert.match(screen, /R\.sanitizePointer\(raw\)/);
  assert.match(screenPage, /<div class="pointer" id="pointer" aria-hidden="true"><\/div>/);
  // Flat, never a glow: a ring with no blur.
  assert.match(screenPage, /\.pointer \{[^}]*outline: calc\(\.22 \* var\(--u\)\) solid #F6F2EA;/);
  assert.doesNotMatch(screenPage.match(/\.pointer \{[^}]*\}/)[0], /blur|gradient|filter|shadow/);
  assert.match(page, /\.pointer-dot \{[^}]*outline: 2px solid #F6F2EA;/);
});

// Owner 2026-11-15: "The converter would pull the notes out alongside the slides, and they'd
// show only on the presenter's phone."
test('speaker notes: opened on the phone with the PowerPoint\'s own key, the slide\'s own shown', async () => {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = Buffer.from(raw).toString('base64url');
  const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify({ v: 1, notes: ['Welcome\nthen pray', '', 7] }))));
  const sealed = new Uint8Array(12 + ct.length);
  sealed.set(iv); sealed.set(ct, 12);
  const notes = await openNotes(sealed, key, R);
  assert.deepEqual(notes, ['Welcome\nthen pray', '', '']);
  assert.equal(await openNotes(sealed, Buffer.from(new Uint8Array(32)).toString('base64url'), R), null, 'another key opens nothing');
  assert.deepEqual(notesView(notes, 1), { where: 'Slide 1', text: 'Welcome\nthen pray', empty: false });
  assert.deepEqual(notesView(notes, 2), { where: 'Slide 2', text: 'No notes for this slide.', empty: true });
  assert.equal(notesView(notes, 9).text, 'No notes for this slide.');
  assert.match(notesView('none', 1).text, /No speaker notes were found/);
  assert.match(notesView('loading', 3).text, /Opening your notes/);
  assert.match(notesView('failed', 3).text, /could not be opened/);
  assert.equal(R.CAST_NOTES_MAX_BYTES, 256 * 1024);
});

test('speaker notes live on the phone page only: the key in memory, never the desk or the TV', () => {
  assert.match(page, /<div class="notes" id="slide-notes" data-empty="true" hidden>/);
  assert.match(page, /<span>Your notes<span id="notes-where"><\/span><\/span><span>Not on the TV<\/span>/);
  assert.doesNotMatch(read('cast', 'desk', 'index.html'), /slide-notes/);
  assert.doesNotMatch(screen + screenPage, /notes/i);
  // The key stays where it was made: a Map in memory, never storage.
  assert.match(controls, /notesKeys\.set\(st\.body\.file\.id, st\.body\.notes === true \? key : ''\)/);
  assert.doesNotMatch(controls, /(sessionStorage|localStorage)[^\n]*notes/i);
  assert.match(controls, /\/v1\/cast\/files\/\$\{encodeURIComponent\(id\)\}\/notes/);
  assert.match(previewJs, /if \(onPage && shownFile\) onPage\(shownFile, v\.now\);/);
});

test('every animation is inside the motion-allowed block; one shared motion language', () => {
  const outside = (src) => src.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n {0,2}\}\n/g, '');
  for (const [name, src] of [['presenter', page], ['tv', screenPage], ['church.css', css]]) {
    const style = name === 'church.css' ? src : (src.match(/<style>([\s\S]*?)<\/style>/) || ['', ''])[1];
    assert.ok(!/animation:/.test(outside(style)), `${name}: an animation outside the motion block`);
    assert.ok(!/@keyframes/.test(outside(style)), `${name}: keyframes outside the motion block`);
  }
  assert.match(css, /--ease-out: cubic-bezier\(\.22, 1, \.36, 1\);/);
  assert.match(screenPage, /\.card:not\(\.code-hidden\) \.code > span \{ animation: cast-rise/);
  assert.match(screen, /canvas\.classList\.add\('is-next'\);/);
  assert.match(app, /function closePanel\(panel\)/);
});

// The pages work wherever they are served (owner 2026-11-09: Cast moves to its own
// address, cast.kvbchurch.org, presenter at / and the TV at /screen/; the old
// awana.kvbchurch.org/cast/ copy keeps working meanwhile): every path of their own is
// relative, and the Worker is the page's own origin's /api.
test('the pages name their own files relatively and call their own origin\'s /api', () => {
  for (const [name, src] of [['index.html', page], ['screen/index.html', screenPage], ['app.js', app], ['screen.js', screen], ['preview.js', previewJs], ['church.css', css]]) {
    const own = src.replace(/\/v1\/cast\//g, '');
    assert.ok(!/["'(]\/cast\//.test(own), `${name} names an absolute /cast/ path`);
    assert.ok(!/\/lobby\/shared\/sync\.json/.test(src), `${name} reads the lobby's sync.json`);
  }
  assert.match(app, /from '\.\/shared\/classroomRemote\.js'/);
  assert.match(app, /from '\.\/logic\.js'/);
  assert.match(screen, /from '\.\.\/shared\/screenShare\.js'/);
  assert.match(page, /src="app\.js"/);
  assert.match(screenPage, /src="screen\.js"/);
  assert.match(screenPage, /href="\.\.\/church\/church\.css"/);
  assert.match(css, /url\('fonts\/Jost-Variable\.ttf'\)/);
  for (const src of [app, screen]) assert.match(src, /if \(!base && location\.protocol === 'https:'\) base = `\$\{location\.origin\}\/api`;/);
});

test('the TV sends people to the presenter page beside it: cast.kvbchurch.org once moved', () => {
  assert.equal(CAST_HOME, 'https://cast.kvbchurch.org/');
  assert.equal(presenterUrl('https://cast.kvbchurch.org/screen/'), 'https://cast.kvbchurch.org/');
  assert.equal(presenterUrl('https://cast.kvbchurch.org/screen/?configure=1#x'), 'https://cast.kvbchurch.org/');
  assert.equal(presenterUrl('https://awana.kvbchurch.org/cast/screen/'), 'https://awana.kvbchurch.org/cast/');
  assert.equal(presenterUrl('http://localhost:5173/screen/'), CAST_HOME);
  assert.equal(presenterUrl('file:///x/screen/index.html'), CAST_HOME);
  assert.equal(presenterUrl(undefined), CAST_HOME);
  assert.equal(addressWords('https://cast.kvbchurch.org/'), 'cast.kvbchurch.org');
  assert.equal(addressWords('https://awana.kvbchurch.org/cast/'), 'awana.kvbchurch.org/cast');
  assert.match(screen, /import \{ addressWords, presenterUrl \} from '\.\.\/logic\.js';/);
  assert.match(screenPage, /Go to <b id="card-addr">cast\.kvbchurch\.org<\/b> and enter/);
  assert.match(screen, /addr\.textContent = addressWords\(presenterUrl\(location\.href\)\)/);
  assert.match(screen, /presenters go to \$\{addressWords\(presenterUrl\(location\.href\)\)\} and type it/);
  assert.ok(!/awana\.kvbchurch\.org\/cast/.test(screen + screenPage), 'the TV never names the old address');
});

// Owner 2026-11-09: "The lobby computer's KVBC Awana app must sign the new TV page in BY
// ITSELF" (localStorage does not cross origins). The app's bridge is
// printer/electron-app/static/display/cast-preload.cjs; a plain browser has none.
test('the TV page asks KVBC Awana for its sign-in when its slot is empty, and once more after a 401', () => {
  assert.match(screen, /const host = window\.awanaCastHost;\n  if \(!host \|\| typeof host\.session !== 'function'\) return false;/);
  assert.match(screen, /if \(!SESSION_RE\.test\(s\)\) return false;\n  try \{ localStorage\.setItem\(SESSION_KEY, s\); \}/);
  assert.match(screen, /if \(!session\(\)\) await sessionFromHost\(\);\n  if \(!session\(\)\) \{ signedOut\(\); \}/);
  // A 401 asks once; only a DIFFERENT sign-in starts the page again (never a loop).
  assert.match(screen, /if \(!hostAskedAfter401\) \{\n    hostAskedAfter401 = true;\n    const before = session\(\);\n    if \(await sessionFromHost\(\) && session\(\) !== before\) \{ location\.reload\(\); return; \}\n  \}\n  signedOut\(\);/);
  assert.equal((screen.match(/r\.status === 401\) \{ refused\(\); return; \}/g) || []).length, 2);
  assert.ok(!/r\.status === 401\) \{ signedOut\(\)/.test(screen));
  // Configure mode (the app's Settings window) returns before any of it.
  const start = screen.slice(screen.indexOf('async function start()'));
  assert.ok(start.indexOf('if (CONFIGURE)') < start.indexOf('sessionFromHost()'));
});

// The desk (owner 2026-11-09): KVBC Awana's back-of-house "Cast control" window on the
// lobby computer, cast.kvbchurch.org/desk/. The presenter page's own code (controls.js),
// signed in only through the app's bridge, in the Windows 11 look.
test('the desk reuses the presenter page\'s controls through the desk routes and the computer\'s sign-in', () => {
  const desk = read('cast', 'desk', 'desk.js');
  assert.match(desk, /import \{ \$, createControls, setText \} from '\.\.\/controls\.js';/);
  assert.match(desk, /path: \(p\) => p\.replace\(\/\^\\\/v1\\\/cast\\\/\/, '\/v1\/cast\/desk\/'\),/);
  assert.match(desk, /headers: \(\) => \(session \? \{ Authorization: `Bearer \$\{session\}` \} : \{\}\),/);
  assert.match(desk, /nav: true,/);
  // A mouse clicks: the shared words take their verb from the page.
  assert.match(desk, /verb: 'Click',/);
  const controls = read('cast', 'controls.js');
  assert.match(controls, /const VERB = conn\.verb \|\| 'Tap';/);
  assert.ok(!/\bTap (one|it|anywhere)/.test(controls), 'no hard-coded Tap in the shared controls');
  // Never a presenter token, never storage: the sign-in is the app's, in memory.
  assert.ok(!/X-Cast-Token|sessionStorage|localStorage/.test(desk));
  assert.ok(!/\/v1\/cast\/join|\/v1\/cast\/leave/.test(desk));
  // "Disconnect the presenter" is the tray's own route; a 401 asks the app once more.
  assert.match(desk, /fetch\(`\$\{base\}\/v1\/cast\/kick`, \{ method: 'POST', headers: \{ Authorization: `Bearer \$\{session\}`/);
  assert.match(desk, /if \(!askedAfter401\) \{\n    askedAfter401 = true;/);
  // The code and its QR always (the TV's reveal rule does not apply here).
  assert.ok(!/revealAt|code-hidden|REVEAL/.test(desk));
  assert.match(desk, /drawQrCode\(\$\('desk-qr'\), `\$\{presenterUrl\(location\.href\)\}#code=\$\{code\}`/);
  // No bridge (a plain browser): the calm note, nothing else runs.
  const start = desk.slice(desk.indexOf('async function start()'));
  assert.match(start, /if \(!session\) \{\n    off\('Open this on the lobby computer'/);
  assert.ok(start.indexOf('return;') < start.indexOf('ui.wire()'));
});

test('the desk page: every control the presenter has but the screen share, in the Windows 11 look', () => {
  const deskPage = read('cast', 'desk', 'index.html');
  for (const id of ['yt-search-form', 'yt-q', 'yt-results', 'video-form', 'video-link', 'fb-form', 'fb-link', 'text-form', 'text-body', 'pic-input', 'thumbs', 'clip-input', 'clip-show', 'pdf-input', 'pdf-link', 'pdf-copy', 'pdf-show', 'tv', 'tv-main', 'ctl-video', 'ctl-pdf', 'btn-down', 'press-note', 'desk-code', 'desk-qr', 'desk-addr', 'btn-reveal', 'btn-kick', 'desk-off']) {
    assert.match(deskPage, new RegExp(`id="${id}"`), id);
  }
  assert.ok(!/id="btn-share"|getDisplayMedia/.test(deskPage), 'no screen share: it is the TV\'s own computer');
  assert.match(deskPage, /data-slide="now"/);
  assert.match(deskPage, /data-slide-strip/);
  assert.match(deskPage, /<ul class="choices tiles" aria-label="What to show">/);
  // Fluent 2 / Windows 11: the system font, the neutral page, the accent, 32 px controls,
  // 14 px text, focus rings, high contrast, dark mode. Not the church's kit, not Awana's.
  assert.match(deskPage, /"Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui/);
  // The Mica-like base, the Fluent layer and card fills (were --page/--card/--stroke flat tokens until 2026-11-10),
  // and the Windows accent with its fallbacks (light #005FB8; dark #60CDFF with black text).
  assert.match(deskPage, /--base: #F3F3F3;/);
  assert.match(deskPage, /--base: #202020;/);
  assert.match(deskPage, /--layer: rgba\(255, 255, 255, \.5\); --layer-stroke: rgba\(0, 0, 0, \.058\);/);
  assert.match(deskPage, /--card: rgba\(255, 255, 255, \.7\); --stroke: rgba\(0, 0, 0, \.058\);/);
  assert.match(deskPage, /--card: rgba\(255, 255, 255, \.051\);/);
  assert.match(deskPage, /--accent: #005FB8;/);
  assert.match(deskPage, /--accent: #60CDFF; --on-accent: #000000;/);
  assert.match(deskPage, /@supports \(color: AccentColor\) \{ :root \{ --accent: AccentColor; --on-accent: AccentColorText; \} \}/);
  assert.match(deskPage, /html\.mica, html\.mica body \{ background: transparent; \}/);
  assert.ok(!/box-shadow: 0 [1-9]/.test(deskPage.replace(/--flyout-shadow[^;]*;/g, '')), 'cards are stroke-defined: no drop shadows');
  assert.match(deskPage, /min-height: 32px;/);
  assert.match(deskPage, /font: 400 14px\/20px var\(--font\);/);
  assert.match(deskPage, /:focus-visible \{ outline: 2px solid/);
  assert.match(deskPage, /@media \(forced-colors: active\)/);
  assert.match(deskPage, /@media \(prefers-color-scheme: dark\)/);
  assert.ok(!/church\.css|Jost|Almarai|kvbc-logo|shared\/brand|Paytone|Londrina|fonts\.googleapis|@font-face/.test(deskPage));
  assert.match(deskPage, /<meta name="robots" content="noindex, nofollow">/);
  // Windows 11 pieces: ContentDialogs, a menu flyout, InfoBars, the miniature's placeholder.
  for (const id of ['add-dlg', 'conn-dlg', 'set-dlg', 'keys-tip', 'more-menu', 'tv-mini', 'tv-shot', 'tv-ph', 'tv-live', 'tv-progress', 'btn-copy', 'presence']) assert.match(deskPage, new RegExp(`id="${id}"`), id);
  assert.match(deskPage, /@keyframes pop \{ from \{ opacity: 0; transform: translate\(-50%, -50%\) scale\(1\.05\); \}/);
  assert.match(deskPage, /@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*@keyframes ring/);
  assert.match(deskPage, /#tv-mini\[data-kind="code"\] \.g-code/, 'a placeholder glyph per kind of thing on the TV');
  assert.match(deskPage, /@media \(max-width: 1100px\)/);
  // The layout (owner 2026-12-01, super simple): the TV's live picture big, "Coming up" beside
  // it; the picture gives its height up to what is under it, so the buttons stay in view.
  assert.match(deskPage, /\.cols \{ display: grid; grid-template-columns: minmax\(0, 1fr\) clamp\(340px, 25\.5vw, 488px\);/);
  assert.match(deskPage, /\.stage \.monitor \{ width: min\(100%, calc\(\(100vh - var\(--below, 280px\)\) \* 16 \/ 9\)\); \}/);
  assert.match(deskPage, /#tv\[data-ctx="video"\] \{ --below: 380px; \}/);
  assert.match(deskPage, /@media \(max-width: 1500px\) \{/);
  assert.match(read('cast', 'desk', 'desk.js'), /\$\('tv'\)\.dataset\.up = String\(Boolean\(online && shown\)\);/);
  assert.match(deskPage, /<script type="module" src="desk\.js"><\/script>/);
  assert.ok(!/<script>/.test(deskPage), 'no inline script (the policy allows none it does not fingerprint)');
});

// Owner 2026-12-01: "All of this feels over complicated. Is there a way we can make it super
// simple, but if someone wanted to explore and go into the weeds they could" (the approved
// mock-ups cast-mockups/v12-simple/shots; "Yeah let's do it").
test('the desk, super simple: one screen; Add, Connect a phone and More hold the rest', () => {
  const deskPage = read('cast', 'desk', 'index.html');
  const desk = read('cast', 'desk', 'desk.js');
  // No navigation pane, no drawer, no keycaps on the buttons, no key hints line.
  assert.doesNotMatch(deskPage, /class="pane"|id="drawer"|id="nav-pill"|id="key-hint"|\[data-key\]::after/);
  assert.doesNotMatch(desk, /KEY_HINTS|placePill/);
  // The title bar: Connect a phone and More; the button says "Phone connected" with a dot once one is.
  assert.match(deskPage, /id="btn-connect" aria-haspopup="dialog" aria-controls="conn-dlg" data-on="false">[\s\S]*?<span id="connect-words">Connect a phone or laptop<\/span><\/button>/);
  assert.match(desk, /setText\(\$\('connect-words'\), here \? 'Presenter connected' : 'Connect a phone or laptop'\);/);
  assert.match(deskPage, /#btn-connect\[data-on="true"\] \.pdot \{ display: block; \}/);
  // The three big buttons under the picture: Back, Next (with what is next), Black; Take it down small beside Black.
  const cmds = deskPage.slice(deskPage.indexOf('<div class="cmds">'), deskPage.indexOf('<p class="quietline" id="desk-notes"'));
  assert.deepEqual([...cmds.matchAll(/id="(cmd-back|cmd-next|btn-black|btn-down)"/g)].map((m) => m[1]), ['cmd-back', 'cmd-next', 'btn-black', 'btn-down']);
  assert.match(cmds, /<b id="cmd-next-words">Next<\/b><small id="cmd-next-sub">/);
  assert.match(deskPage, /\.cmds \{ display: grid; grid-template-columns: 1fr 2fr 1fr; gap: 16px; \}/);
  // Speaker notes: one quiet line, only while the slide up has some.
  assert.match(deskPage, /<p class="quietline" id="desk-notes" hidden>/);
  assert.match(desk, /return s && typeof s\.notes === 'string' \? s\.notes\.trim\(\) : '';/);
  // Coming up: Edit (then Done) and Add; Add a section, the list's menu and the hint only in Edit.
  assert.match(deskPage, /<h2 id="plan-h">Coming up<\/h2>/);
  assert.match(deskPage, /id="plan-edit" aria-pressed="false">Edit<\/button>/);
  assert.match(deskPage, /\.plan\[data-edit="false"\] #plan-more, \.plan\[data-edit="false"\] \.pl-count, \.plan\[data-edit="false"\] #plan-ehint, \.plan\[data-edit="false"\] #plan-add-section \{ display: none; \}/);
  // Add: seven tiles (Slides, PowerPoint, Video, Verse, Picture, Countdown, Words), each its own form.
  const tiles = [...deskPage.matchAll(/<button class="tile[^"]*" type="button"(?: id="tile-slides"| aria-expanded="false" aria-controls="(p-[a-z]+)")[^>]*>[\s\S]*?<b>([^<]+)<\/b>/g)].map((m) => [m[1] || '', m[2]]);
  assert.deepEqual(tiles, [['', 'Slides'], ['p-pdf', 'PowerPoint'], ['p-video', 'Video'], ['p-sc', 'Verse'], ['p-pics', 'Picture'], ['p-timers', 'Countdown'], ['p-text', 'Words']]);
  for (const [group, tabs] of [['p-video', ['p-yt', 'p-fb', 'p-clip']], ['p-timers', ['p-timer', 'p-clock']]]) {
    const g = deskPage.slice(deskPage.indexOf(`<section class="panel" id="${group}"`));
    for (const t of tabs) assert.match(g, new RegExp(`role="tab" id="tab-${t}" aria-controls="${t}"`), t);
  }
  // One button: Add (to the end of the list), or with "Show it now" ticked, on the TV.
  assert.match(deskPage, /<label class="tick"><input type="checkbox" id="add-now"> Show it now<\/label>/);
  assert.match(deskPage, /<button class="primary" type="button" id="add-go">Add<\/button>/);
  assert.match(desk, /addToEnd: true,/);
  assert.match(desk, /pickResults: true,/);
  // Enter in a form with "Show it now" off adds it too (never straight on the TV).
  assert.match(desk, /if \(!kind \|\| showNow\(\)\) return;\n  e\.preventDefault\(\);\n  e\.stopPropagation\(\);\n  planButton\(kind\)\.click\(\);/);
  // Add's box closes itself once its thing is on the TV or in the list (Picture stays open: one after another).
  assert.match(desk, /if \(seenShown !== null && shownId && shownId !== seenShown && !\$\('add-dlg'\)\.hidden && openPanel !== 'p-pics'\) closeDrawer\(\);/);
  assert.match(desk, /if \(!\$\('add-dlg'\)\.hidden && openPanel && !showNow\(\) && openPanel !== 'p-pics'\) closeDialogs\(\);/);
  // More: Slideshows, House slide (Show now beside it), Monitors, Keyboard shortcuts.
  const more = deskPage.slice(deskPage.indexOf('id="more-menu"'), deskPage.indexOf('<div class="smoke"'));
  assert.deepEqual([...more.matchAll(/<b>([^<]+)<\/b>/g)].map((m) => m[1]), ['Slideshows', 'House slide', 'Monitors', 'Invite a presenter', 'Clicker mode', 'Keyboard shortcuts'], 'Clicker mode (owner 2026-12-02) shows only with the KVBC Awana bridge');
  // Keys (a clicker sends PageDown / PageUp / B or .): never while typing; Esc only closes things.
  assert.match(desk, /if \(t && \(t\.isContentEditable \|\| \/\^\(INPUT\|TEXTAREA\|SELECT\)\$\/\.test\(t\.tagName\)\)\) return;/);
  assert.match(desk, /e\.key === 'ArrowRight' \|\| e\.key === 'PageDown' \|\| space/);
  assert.match(desk, /e\.key === 'b' \|\| e\.key === 'B' \|\| e\.key === '\.'/);
  assert.match(desk, /!e\.repeat && e\.key === 'Delete'/);
  assert.match(desk, /if \(e\.key === 'Escape'\) \{\n    if \(closeMenus\(\) \|\| \(!\$\('keys-tip'\)\.hidden && toggleTip\(false\)\) \|\| closeDrawer\(\)\) e\.preventDefault\(\);\n    return;/);
  // Ctrl+K opens Add (its tiles).
  assert.match(desk, /\/\/ Ctrl\+K: Add \(its seven tiles\)\.\n  if \(\(e\.ctrlKey \|\| e\.metaKey\) && !e\.altKey && \(e\.key === 'k' \|\| e\.key === 'K'\)\) \{\n    e\.preventDefault\(\);\n    if \(\$\('add-dlg'\)\.hidden\) openAdd\(\);/);
  // On the last slide or page, forward carries on into the plan (owner 2026-11-29), only once Next is disabled.
  assert.match(desk, /if \(dir > 0 && btn\.disabled && !btn\.closest\('\[hidden\]'\)\) return hit\(\$\('plan-next'\)\);/);
  // The keys press the page's own buttons: no request of its own, nothing new in the shared controls.
  const keys = desk.slice(desk.indexOf('function onKey(e)'), desk.indexOf('/** The splits and menus'));
  assert.ok(!/request\(|fetch\(|press\(/.test(keys), 'the keys only click the page\'s buttons');
  assert.ok(!/setInterval/.test(desk));
  assert.ok(!/innerHTML/.test(desk));
});

test('the desk: Mica when the app says so, and a live miniature of the TV that never breaks', () => {
  const desk = read('cast', 'desk', 'desk.js');
  // Mica only on the app's word.
  assert.match(desk, /window\.awanaCastHost\.material === 'mica'\) document\.documentElement\.classList\.add\('mica'\)/);
  // The miniature: the bridge's preview() only when it is a function, only while visible, one at a time,
  // a JPEG/PNG data URL only, decoded before the swap; without it the placeholder shows.
  assert.match(desk, /typeof host\.preview !== 'function'\) \{ showShot\(null\); return; \}/);
  assert.match(desk, /if \(document\.hidden \|\| shotBusy\) return;/);
  assert.match(desk, /SHOT_RE = \/\^data:image\\\/\(jpeg\|png\);base64,/);
  assert.match(desk, /await probe\.decode\(\)/);
  assert.match(desk, /function drawRoom\(body\) \{\n  drawTv\(body\);\n  void refreshShot\(\);/, 'asked with each good state answer: visible and not idle-paused, like the state poll');
  assert.ok(!/setInterval|setTimeout\([^)]*refreshShot/.test(desk), 'no timer of its own for the miniature');
  assert.ok(!/preview\(\)[^;]*fetch|fetch[^;]*preview\(\)/.test(desk), 'the miniature is local: no Worker call');
  const deskPage = read('cast', 'desk', 'index.html');
  assert.match(deskPage, /<img id="tv-shot"[^>]*hidden>/);
  assert.match(deskPage, /\.screen\[data-shot="true"\] \.ph \{ display: none; \}/);
  // The desk's CSP lets the data: picture in (img-src has data: already; nothing else was added for it).
  const build = read('build.mjs');
  assert.match(build, /const CAST_DESK_CSP = tvPagePolicy\(\{\n  origin: CAST_ORIGIN,\n  images: \['https:\/\/i\.ytimg\.com'\],/);
});

// Owner 2026-11-26 (the request budget: Cast left on all week cost about 5,800 requests a day).
test('Cast in use: something up, a presenter, or the code shown within its five minutes', () => {
  const R5 = 5 * 60 * 1000;
  const empty = R.sanitizeStage(null);
  const up = R.sanitizeStage({ show: { button: { id: 'babcdefgh', kind: 'text', text: 'Hi' }, at: 1e9 - 1000, page: 1 } });
  assert.equal(castInUse({ stage: empty, presenter: false, revealAt: 0, now: 1e9, revealMs: R5 }), false);
  assert.equal(castInUse({ stage: up, presenter: false, revealAt: 0, now: 1e9, revealMs: R5 }), true);
  assert.equal(castInUse({ stage: empty, presenter: true, revealAt: 0, now: 1e9, revealMs: R5 }), true);
  assert.equal(castInUse({ stage: empty, presenter: false, revealAt: 1e9 - R5 + 1, now: 1e9, revealMs: R5 }), true);
  assert.equal(castInUse({ stage: empty, presenter: false, revealAt: 1e9 - R5, now: 1e9, revealMs: R5 }), false);
  assert.equal(castInUse({ stage: null, presenter: undefined, revealAt: undefined, now: 1e9, revealMs: R5 }), false);
});

// KVBC Awana 13 (cast-app-2): a slide left up by someone who has gone home is not use.
test('Cast in use: something left up counts only while a presenter or the desk was there in the last 90 minutes', () => {
  assert.equal(CAST_SHOW_STALE_MS, 90 * 60 * 1000);
  const R5 = 5 * 60 * 1000;
  const NOW = 1e12;
  const up = (at) => R.sanitizeStage({ show: { button: { id: 'babcdefgh', kind: 'text', text: 'Hi' }, at, page: 1 } });
  const inUse = (s) => castInUse({ presenter: false, revealAt: 0, now: NOW, revealMs: R5, ...s });
  // Put up just now, or 89 minutes ago: in use.
  assert.equal(inUse({ stage: up(NOW - 1000) }), true);
  assert.equal(inUse({ stage: up(NOW - CAST_SHOW_STALE_MS + 1000) }), true);
  // Put up 3 hours ago and nobody pressed since: not in use, so the hour unused can start.
  assert.equal(inUse({ stage: up(NOW - 3 * 60 * 60 * 1000) }), false);
  assert.equal(inUse({ stage: up(NOW - 3 * 60 * 60 * 1000), touchedAt: 0 }), false);
  // ...unless a presenter or the desk pressed lately (the Worker's touchedAt), or a presenter is connected, or a video plays.
  assert.equal(inUse({ stage: up(NOW - 3 * 60 * 60 * 1000), touchedAt: NOW - 60 * 1000 }), true);
  assert.equal(inUse({ stage: up(NOW - 3 * 60 * 60 * 1000), presenter: true }), true);
  assert.equal(inUse({ stage: up(NOW - 3 * 60 * 60 * 1000), playing: true }), true);
  // A stage with no time at all (an older Worker): as before, up means in use.
  assert.equal(inUse({ stage: { show: { button: { id: 'babcdefgh', kind: 'text' }, page: 1 } } }), true);
  // The screen passes the Worker's touchedAt and what is playing.
  assert.match(screen, /touchedAt: Number\(r\.body\.touchedAt\) \|\| 0, playing/);
});

test('the TV reads every 30 s while in use, every 2 minutes otherwise; an hour unused turns Cast off', () => {
  assert.equal(TV_POLL_IN_USE_MS, 30000);
  assert.equal(TV_POLL_IDLE_MS, 120000);
  assert.ok(TV_POLL_IN_USE_MS < 45000, 'under the Worker\'s 45 s online window');
  assert.equal(tvPollMs({ inUse: true }), 30000);
  assert.equal(tvPollMs({ inUse: false }), 120000);
  assert.equal(tvPollMs({ inUse: false, idleMs: 50 }), 50);
  assert.equal(CAST_IDLE_OFF_MS, 60 * 60 * 1000);
  // The TV page: no fixed 30 s interval any more; the pace comes from tvPollMs.
  assert.doesNotMatch(screen, /setInterval\(\(\) => \{ if \(session\(\) && code\) read\(\); \}, T\.pollMs\)/);
  assert.match(screen, /tvPollMs\(\{ inUse, inUseMs: T\.pollMs, idleMs: T\.idlePollMs \}\)/);
  assert.match(screen, /presenter: r\.body\.presenter === true/);
  // The app's bridge is asked once, only when it has idle(): a plain browser or an older app does nothing.
  assert.match(screen, /typeof host\.idle !== 'function'\) return;/);
  assert.match(screen, /idleAsked = true;/);
  assert.match(screen, /if \(CONFIGURE \|\| closed \|\| idleAsked/);
  // A click or a key on the TV is a use.
  assert.match(screen, /const touched = \(\) => \{ lastInUse = Date\.now\(\); idleAsked = false; \};/);
  assert.match(screen, /addEventListener\('pointerdown', touched\)/);
  assert.match(screen, /addEventListener\('keydown', touched\)/);
});

test('Monitors (owner 2026-11-29, KVBC Awana 11.7.0): the desk picks the TV picture\'s monitor and its own', () => {
  assert.equal(monitorName({ n: 2, label: 'Lobby TV', size: '3840 x 2160' }), '2 · Lobby TV · 3840 x 2160');
  assert.equal(monitorName({ n: 1, label: '  DELL\nP2419H ', size: '1920 x 1080', primary: true }), '1 · DELL P2419H · 1920 x 1080 · Main display');
  assert.equal(monitorName({ n: 3, label: '', size: '1280 x 720' }), '3 · 1280 x 720');

  const list = [
    { n: 1, id: 11, label: 'Booth', size: '1920 x 1080', primary: true, desk: true },
    { n: 2, id: 22, label: 'Lobby TV', size: '3840 x 2160', tv: true },
    { n: 3, id: 33, label: '', size: '1280 x 720' },
  ];
  const v = monitorsView({ monitors: list, tv: 22, desk: 'auto' });
  assert.equal(v.ok, true);
  assert.equal(v.count, 3);
  assert.deepEqual(v.tvOptions.map((o) => [o.value, o.selected]), [['11', false], ['22', true], ['33', false]]);
  // The controls' menu: Automatic (naming where it is now), then every monitor but the TV's.
  assert.deepEqual(v.deskOptions.map((o) => [o.value, o.label, o.selected]), [
    ['auto', 'Automatic (now 1)', true],
    ['11', '1 · Booth · 1920 x 1080 · Main display', false],
    ['33', '3 · 1280 x 720', false],
  ]);
  assert.equal(monitorsView({ monitors: list, tv: 22, desk: 33 }).deskOptions.find((o) => o.selected).value, '33');
  // No TV picked yet: "Not chosen yet" first, selected.
  assert.deepEqual(monitorsView({ monitors: list, tv: null, desk: 'auto' }).tvOptions[0], { value: '', label: 'Not chosen yet', selected: true });
  assert.match(monitorsView({ monitors: [list[0]], tv: 11, desk: 'auto' }).note, /one monitor/);
  // An older app (no bridge answer): the page says to update.
  assert.deepEqual(monitorsView(null), { ok: false, note: 'Choosing monitors here needs the newest KVBC Awana. It updates itself; try again in a few minutes.' });

  const deskPage = read('cast', 'desk', 'index.html');
  const desk = read('cast', 'desk', 'desk.js');
  assert.match(deskPage, /id="more-monitors"[\s\S]*?<b>Monitors<\/b><small>Which screen is the TV<\/small>/);
  assert.match(desk, /if \(panelId === 'p-monitors'\) loadMonitors\(\);/);
  assert.match(deskPage, /<label for="mon-tv">TV picture<\/label><small>Where Cast shows things\. The lobby screen uses this monitor too\.<\/small>/);
  assert.match(deskPage, /<label for="mon-desk">Cast controls<\/label>/);
  assert.match(deskPage, /<button type="button" id="mon-identify">Identify<\/button>/);
  // Only the app's bridge: no Worker request, nothing written as HTML.
  assert.match(desk, /host\.setMonitors\(patch\)/);
  assert.match(desk, /host\.identify\(\)/);
  assert.ok(!/\/v1\/cast\/[a-z/]*monitor/.test(desk), 'monitors never go to the Worker');
  assert.ok(!/innerHTML/.test(desk));
  // The phone page has none of it.
  assert.doesNotMatch(read('cast', 'index.html'), /p-monitors|mon-tv/);
});

test('PowerPoint on the lobby computer (owner 2026-11-29): the desk makes the PDF locally, the cloud is the fallback', () => {
  // The words the desk shows.
  assert.equal(LOCAL_CONVERT_WORDS, 'Making the slides on this computer…');
  assert.equal(LOCAL_FALLBACK_WORDS, 'Trying the cloud instead…');
  // Only { ok: true, pdf: <PDF bytes> } counts; anything else falls back to the cloud.
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
  assert.equal(localPdfBytes({ ok: true, pdf }), pdf);
  for (const bad of [null, undefined, 'x', {}, { ok: false, reason: 'convert' }, { ok: true }, { ok: true, pdf: 'abc' },
    { ok: true, pdf: new Uint8Array([0x50, 0x4b, 3, 4, 0]) }, { ok: true, pdf: new Uint8Array(0) }, { ok: 'true', pdf }]) {
    assert.equal(localPdfBytes(bad), null);
  }
  assert.equal(localPdfName('Sunday deck.pptx'), 'Sunday deck.pdf');
  assert.equal(localPdfName('Old.PPT'), 'Old.pdf');
  assert.equal(localPdfName('talk.odp'), 'talk.pdf');
  assert.equal(localPdfName(''), 'Slides.pdf');

  // controls.js: localConvert is used ONLY when the connection gives it (the desk); the phone
  // (app.js) never does, so its PowerPoint goes to convertPptx exactly as before.
  assert.match(controls, /const made = typeof conn\.localConvert === 'function' \? await convertHere\(file, dest\) : null;\n {6}if \(!made\) \{ await convertPptx\(file, dest\); return; \}\n {6}file = made;\n {4}\} else \{\n {6}slidesStart\('pdf', file, dest\);\n {4}\}/);
  assert.equal((controls.match(/await conn\.localConvert\(/g) || []).length, 1);
  assert.doesNotMatch(appOwn, /localConvert/);
  // convertHere: the words, a throw or a refusal falls back, the PDF becomes a File and goes
  // on as a chosen PDF (upload, preview.remember, pdfReady with the same dest).
  // The progress card shows the desk's own steps (owner 2026-11-29), then the cloud's with the reason.
  assert.match(controls, /slidesStart\('here', file, dest\);\n {4}slidesSet\(\{ phase: 'make' \}\);/);
  assert.match(controls, /try \{ result = await conn\.localConvert\(file\); \} catch \{ result = null; \}/);
  assert.match(controls, /new File\(\[pdf\], localPdfName\(file\.name\), \{ type: 'application\/pdf' \}\)/);
  assert.match(controls, /slidesStart\('cloud', file, dest, LOCAL_FALLBACK_WORDS\);\n {4}return null;/);
  assert.match(controls, /if \(preview\) preview\.remember\(done\.id, file\);\n {4}pdfReady\(done, titleFromName\(file\.name\), dest\);/);

  // The desk passes it only when the app's bridge has convertSlides, with the file's bytes and name.
  const desk = read('cast', 'desk', 'desk.js');
  assert.match(desk, /if \(!host \|\| typeof host\.convertSlides !== 'function'\) return null;/);
  assert.match(desk, /host\.convertSlides\(new Uint8Array\(await file\.arrayBuffer\(\)\), file\.name\)/);
  assert.match(desk, /\.\.\.\(localConvert \? \{ localConvert \} : \{\}\),/);
});

test('PowerPoint on the lobby computer: the TV opens with localSlides only when the app says local, and hands a convert ring to the app', () => {
  // The open body carries localSlides only when slides() answers local: true; any error, no.
  assert.match(screen, /if \(!host \|\| typeof host\.slides !== 'function'\) return false;/);
  assert.match(screen, /return said\?\.local === true;\n {2}\} catch \{ return false; \}/);
  assert.match(screen, /const local = await canMakeSlidesHere\(\);\n {2}const r = await request\('\/v1\/cast\/open', \{ method: 'POST', body: \{ [^\n]*\.\.\.\(local \? \{ localSlides: true \} : \{\}\) \} \}\);/);
  // The ring: the id checked against the Worker's own pattern, then convertRemote, fire and forget.
  const worker = readFileSync(path.join(SITE, '..', 'worker', 'src', 'cast.js'), 'utf8');
  assert.ok(worker.includes(`const CONV_ID_RE = ${CONV_ID_RE};`), 'the TV checks the id with the Worker pattern');
  const ring = (d) => JSON.stringify({ e: 'changed', d });
  assert.equal(convertRingId(ring({ what: 'cast', convert: 'cabcdefgh01234567' })), 'cabcdefgh01234567');
  for (const bad of [ring({ what: 'cast', convert: 'c123' }), ring({ what: 'cast', convert: 'Cabcdefgh01234567' }),
    ring({ what: 'cast', convert: '../cabcdefgh012345' }), ring({ what: 'classroom', convert: 'cabcdefgh01234567' }),
    ring({ what: 'cast', convert: 12 }), ring({ what: 'cast' }), 'pong', 'not json', null]) {
    assert.equal(convertRingId(bad), '');
  }
  assert.match(screen, /const convert = convertRingId\(e\.data\);\n {4}if \(convert\) \{ convertHere\(convert\); return; \}/);
  assert.match(screen, /if \(!CONV_ID_RE\.test\(id\) \|\| !host \|\| typeof host\.convertRemote !== 'function'\) return;/);
  assert.match(screen, /Promise\.resolve\(host\.convertRemote\(id\)\)\.catch\(\(\) => \{\}\)/);
  // Still no innerHTML on the TV page.
  assert.doesNotMatch(screen, /innerHTML/);
});

// Owner 2026-11-29: "give good updates and progress bars when a PowerPoint file is uploaded.
// Users should not be questioning what is going on."
test('slides progress: every step named, a bar that only moves forward, and plain words at each step', async () => {
  const { slidesProgress, SLIDES_EXPECT_S } = await import('../cast/logic.js');
  const ids = (v) => v.steps.map((st) => `${st.id}:${st.state}`).join(' ');
  // A phone's PowerPoint: ready, sent, made (the lobby computer or the cloud), on the TV.
  const a = slidesProgress({ flow: 'cloud', phase: 'prepare' });
  assert.equal(ids(a), 'prepare:active send:todo make:todo tv:todo');
  assert.match(a.line, /Getting the file ready/);
  const b = slidesProgress({ flow: 'cloud', phase: 'send', sent: 0.5 });
  assert.equal(ids(b), 'prepare:done send:active make:todo tv:todo');
  assert.equal(b.steps[1].detail, '50%');
  assert.match(b.line, /50%\. Keep this page open/);
  const lobby = slidesProgress({ flow: 'cloud', phase: 'make', where: 'lobby', seconds: 6 });
  assert.equal(lobby.steps[2].label, 'Making the slides on the lobby computer');
  assert.match(lobby.steps[2].detail, /usually about 15 seconds · 0:06 so far/);
  const cloud = slidesProgress({ flow: 'cloud', phase: 'make', where: 'cloud', seconds: 20 });
  assert.equal(cloud.steps[2].label, 'Making the slides in the cloud');
  assert.match(cloud.steps[2].detail, /usually about a minute/);
  // The bar only moves forward, and never reaches 100 before it is done.
  const pcts = [
    slidesProgress({ flow: 'cloud', phase: 'prepare' }).percent,
    slidesProgress({ flow: 'cloud', phase: 'send', sent: 0 }).percent,
    slidesProgress({ flow: 'cloud', phase: 'send', sent: 1 }).percent,
    slidesProgress({ flow: 'cloud', phase: 'make', where: 'cloud', seconds: 0 }).percent,
    slidesProgress({ flow: 'cloud', phase: 'make', where: 'cloud', seconds: 30 }).percent,
    slidesProgress({ flow: 'cloud', phase: 'make', where: 'cloud', seconds: 600 }).percent,
    slidesProgress({ flow: 'cloud', phase: 'tv' }).percent,
    slidesProgress({ flow: 'cloud', phase: 'done' }).percent,
  ];
  for (let i = 1; i < pcts.length; i += 1) assert.ok(pcts[i] >= pcts[i - 1], `the bar went back: ${pcts}`);
  assert.ok(pcts[5] < 100 && pcts.at(-1) === 100);
  // Taking long: says so, and what happens next.
  assert.match(slidesProgress({ flow: 'cloud', phase: 'make', where: 'cloud', seconds: SLIDES_EXPECT_S.cloud * 3 }).line, /Still working \(3:00\)/);
  assert.match(slidesProgress({ flow: 'cloud', phase: 'make', where: 'lobby', seconds: 60 }).line, /switch to the cloud by itself/);
  // The desk's own PowerPoint: made here first, then sent.
  const here = slidesProgress({ flow: 'here', phase: 'make', seconds: 2 });
  assert.equal(ids(here), 'prepare:done make:active send:todo tv:todo');
  assert.equal(here.steps[1].label, 'Making the slides with PowerPoint on this computer');
  // A PDF: sent, then on the TV; the plan says so.
  assert.equal(ids(slidesProgress({ flow: 'pdf', phase: 'send', sent: 0.2 })), 'send:active tv:todo');
  assert.equal(slidesProgress({ flow: 'pdf', phase: 'tv', dest: 'plan' }).steps[1].label, 'Adding them to the plan');
  // Done and failed: the words say it, in colour.
  const done = slidesProgress({ flow: 'cloud', phase: 'done' });
  assert.equal(done.tone, 'ok');
  assert.match(done.line, /on the TV/);
  const bad = slidesProgress({ flow: 'cloud', phase: 'failed', failedAt: 'send', error: 'The upload stopped (the internet?). Try again.' });
  assert.equal(bad.tone, 'bad');
  assert.equal(ids(bad), 'prepare:done send:failed make:todo tv:todo');
  assert.equal(bad.line, 'The upload stopped (the internet?). Try again.');
  // The desk falling back says why, above the cloud's own words.
  assert.match(slidesProgress({ flow: 'cloud', phase: 'prepare', notice: 'Trying the cloud instead…' }).line, /^Trying the cloud instead… Getting/);
});

test('slides progress on both control pages: one card under the picker, redrawn locally, no request of its own', () => {
  for (const src of [page, read('cast', 'desk', 'index.html')]) {
    assert.match(src, /<div class="slides-progress" id="pdf-progress" hidden><\/div>\s*<p class="sp-line" id="pdf-progress-line" role="status"><\/p>\s*<p class="note" id="pdf-note" role="status"><\/p>/);
    assert.match(src, /\.sp-bar i \{/);
  }
  const draw = controls.slice(controls.indexOf('  function drawSlides() {'), controls.indexOf('  /* ── A PowerPoint: scrambled here'));
  assert.ok(draw.length > 500 && !/request\(|fetch\(|innerHTML/.test(draw), 'drawing asks the Worker nothing and writes no HTML');
  assert.match(draw, /if \(making && !slidesTick\) slidesTick = setInterval\(drawSlides, 1000\);/);
  assert.match(controls, /onSent\(\(n \+ 1\) \/ parts\);/);
  assert.match(controls, /slidesSet\(\{ sent: \(n \+ 1\) \/ parts \}\);/);
  assert.match(controls, /if \(st\.body\.where === 'lobby' \|\| st\.body\.where === 'cloud'\) slidesSet\(\{ where: st\.body\.where/);
});

/* ── Cast slides on the TV (KVBC Awana 12; docs/CAST-SLIDES-FORMAT.md section 5) ──
   The browser half (the real TV page drawing the sample deck, the ring redraw, deleted
   decks) is site/test/castSlidesTv.test.mjs. */

const slideJs = read('cast', 'screen', 'slide.js');
const deskJs = read('cast', 'desk', 'desk.js');

test('Cast slides on the TV: the words on the phone and the desk say "a slide" and its title', () => {
  const stage = R.sanitizeStage({ show: { button: { id: 'bslide00001', kind: 'slide', deck: 'dstorenight2026', slide: 'stonight0000001', title: 'Store opens at 7:15' }, at: 1, page: 1 } });
  assert.deepEqual(tvWords({ stage, now: null, screenOnline: true }, { short: true }), { main: 'A slide: Store opens at 7:15', sub: '', online: true });
  assert.equal(tvWords({ stage, now: null, screenOnline: true }).main, 'On the TV now: a slide, Store opens at 7:15');
  // The TV could not find it (deleted): it says so, and that the house slide is up.
  const gone = { view: 'slide', button: 'bslide00001', deck: 'dstorenight2026', slide: 'stonight0000001', gone: true };
  assert.match(tvWords({ stage, now: gone, screenOnline: true }).sub, /could not find this slide.*church logo/);
  assert.equal(tvWords({ stage, now: { ...gone, button: 'bother00001' }, screenOnline: true }).sub, '', 'only the report of this item');
  assert.equal(tvWords({ stage, now: gone, screenOnline: false }).sub, 'Waiting for the TV to pick it up.');
  // Black over a slide.
  assert.equal(tvWords({ stage: { ...stage, black: true }, now: null, screenOnline: true }).sub, 'Underneath: a slide, Store opens at 7:15.');
  // In the line-up's words too.
  assert.deepEqual(entryWords(stage.show.button), { kind: 'Slide', title: 'Store opens at 7:15' });
});

test('Cast slides on the TV: a stage item `slide` is drawn by the one renderer, fitted, never a picture', () => {
  assert.match(screen, /import \{ fitStage, renderSlide, settleSlide, updateLive \} from '\.\.\/slides\/render\.js';/);
  assert.match(screen, /if \(show && show\.button\.kind === 'slide'\) prepared = await prepareSlide\(show\.button\);/);
  assert.match(screen, /else if \(b\.kind === 'slide' && !\(await showSlide\(show, prepared\)\)\) return;/);
  assert.match(screen, /mode: 'tv',/);
  assert.match(screen, /return \{ stage: renderSlide\(slide, opts\), reads, pending \};/);
  assert.match(screen, /fitStage\(built\.stage, host\);/);
  assert.match(screen, /if \(slideUp && slideUp\.stage && slideUp\.host\) fitStage\(slideUp\.stage, slideUp\.host\);/, 'refitted when the window changes');
  assert.match(screenPage, /<link rel="stylesheet" href="\.\.\/slides\/slides\.css">/);
  assert.match(screenPage, /\.slide-host \{ position: absolute; inset: 0; overflow: hidden; background: #000; \}/);
  assert.match(screenPage, /#show \.cs-stage \{ cursor: none; \}/);
  // The deck through the TV's own route (its session), the pictures through the asset route as blob: URLs.
  assert.match(slideJs, /^\/\/ No imports:/m);
  assert.ok(!/^import /m.test(slideJs));
  assert.match(screen, /getDeck: \(id\) => request\(`\/v1\/cast\/screen\/slides\/\$\{encodeURIComponent\(id\)\}`/);
  assert.match(screen, /request\(`\/v1\/cast\/screen\/slides\/assets\/\$\{encodeURIComponent\(id\)\}`, \{ raw: true/);
  assert.match(slideJs, /entry\.url = createUrl\(blob\);/);
  // The build copies the TV's slide module beside it.
  assert.match(build, /for \(const f of \['index\.html', 'screen\.js', 'slide\.js'\]\) cpSync\(path\.join\(src, 'screen', f\), path\.join\(out, 'screen', f\)\);/);
  assert.ok(build.includes("'screen/slide.js'"));
  assert.ok(!/innerHTML/.test(screen + slideJs));
});

test('Cast slides on the TV: kept by deck id + rev; a save rings a redraw in place, a delete the house slide', () => {
  // The ring itself: the deck, its rev, deleted or not; nothing else is a deck ring.
  const ring = (d) => JSON.stringify({ e: 'changed', d });
  assert.deepEqual(deckRing(ring({ what: 'cast', deck: 'dstorenight2026', rev: 8 })), { deck: 'dstorenight2026', rev: 8, deleted: false });
  assert.deepEqual(deckRing(ring({ what: 'cast', deck: 'dstorenight2026', rev: 0, deleted: true })), { deck: 'dstorenight2026', rev: 0, deleted: true });
  for (const bad of [ring({ what: 'cast' }), ring({ what: 'cast', deck: 'nope' }), ring({ what: 'classroom', deck: 'dstorenight2026', rev: 1 }), 'pong', '{', null]) assert.equal(deckRing(bad), null);
  // On the page: a deck ring is handled before any stage read, and reads nothing for a deck not up.
  assert.match(screen, /const deck = deckRing\(e\.data\);\n {4}if \(deck\) \{ onDeckRing\(deck\); return; \}/);
  assert.match(screen, /if \(kept && kept\.rev >= rev && !\(upHere && \(slideUp\?\.gone \|\| slideUp\?\.failed\)\)\) return;\n  if \(upHere\) queueSlideRefresh\(\);\n  else decks\.forget\(deck\);/);
  assert.doesNotMatch(screen, /upHere && \(slideUp\.gone/, 'slideUp can be null while the stage shows the slide (CAST-BUG-01)');
  // Deleted: forgotten, and a slide of it that is up gives way to the house slide (no read).
  assert.match(screen, /if \(deleted\) \{\n {4}decks\.forget\(deck\);/);
  assert.match(screen, /if \(!slide\) \{ if \(!up\.gone\) slideGone\(up\); return; \}/);
  assert.match(screen, /function slideGone\(up\) \{[\s\S]*?layer\.hidden = true;\n  drawHouse\(\);\n  \$\('card'\)\.classList\.remove\('is-away'\);\n  hideCode\(\);/);
  // Redrawn in place: built out of sight, pictures loaded and words fitted, then swapped by patchStage.
  assert.match(screen, /holder\.className = 'slide-holder';/);
  assert.match(screen, /await picturesReady\(built\.stage, built\.reads, 2500\);\n  await settleSlide\(built\.stage\);/);
  assert.match(screen, /if \(patchStage\(up\.stage, built\.stage, keep\)\) \{/);
  assert.match(screenPage, /\.slide-holder \{[^}]*visibility: hidden;/);
  // After a drop of the live channel every kept deck is read again when wanted.
  assert.match(screen, /if \(liveOpens > 1\) \{ decks\.forgetAll\(\); if \(slideUp\) queueSlideRefresh\(\); \}/);
});

test('Cast slides on the TV: the deck cache keeps by rev, never goes back, and revokes a gone deck\'s pictures', async () => {
  const sample = JSON.parse(read('cast', 'slides', 'sample-deck.json'));
  let served = sample;
  let gets = 0;
  const revoked = [];
  const cache = createDeckCache({
    getDeck: async (id) => { gets += 1; return served && id === served.id ? { status: 200, body: { deck: served } } : { status: 404, body: null }; },
    getAsset: async (id) => ({ id }),
    createUrl: (b) => `blob:${b.id}`,
    revokeUrl: (u) => revoked.push(u),
    sanitizeDeck,
    deckAssets,
  });
  assert.equal((await cache.load('dstorenight2026')).deck.rev, sample.rev);
  await cache.load('dstorenight2026');
  assert.equal(gets, 1, 'from memory the second time');
  served = { ...sample, rev: sample.rev + 1 };
  assert.equal((await cache.load('dstorenight2026', true)).deck.rev, sample.rev + 1);
  // An older answer arriving late never replaces the newer deck.
  served = { ...sample, rev: sample.rev - 1 };
  assert.equal((await cache.load('dstorenight2026', true)).deck.rev, sample.rev + 1);
  assert.equal(await cache.assetUrl('alogowhite0001'), 'blob:alogowhite0001');
  assert.equal(await cache.assetUrl('alogowhite0001'), 'blob:alogowhite0001');
  // Gone: 404 forgets the deck and revokes its pictures (unless what is up still shows them).
  served = null;
  cache.pin(['alogoink000001']);
  await cache.assetUrl('alogoink000001');
  assert.deepEqual(await cache.load('dstorenight2026', true), { gone: true });
  assert.deepEqual(revoked, ['blob:alogowhite0001']);
  cache.pin([]);
  assert.deepEqual(revoked, ['blob:alogowhite0001', 'blob:alogoink000001']);
  assert.deepEqual(cache.held(), { decks: [], assets: [] });
  // No answer is not gone.
  const flaky = createDeckCache({ getDeck: async () => ({ status: 0, body: null }), getAsset: async () => null, sanitizeDeck, deckAssets });
  assert.deepEqual(await flaky.load('dstorenight2026'), { failed: true });
  await assert.rejects(flaky.assetUrl('alogowhite0001'));
  // The slide's own parts.
  const deck = sanitizeDeck(sample);
  assert.equal(findSlide(deck, 'sverse00000001').id, 'sverse00000001');
  assert.equal(findSlide(deck, 'snothere000001'), null);
  assert.deepEqual(slidePictures(findSlide(deck, 'sshares0000001')), ['astoretable001']);
  const v = findSlide(deck, 'svideo00000001').items.find((i) => i.kind === 'video');
  assert.equal(videoKey({ ...v, x: 1, y: 2, w: 300, h: 200 }), videoKey(v), 'a video moved is the same video');
  assert.notEqual(videoKey({ ...v, start: 42 }), videoKey(v));
});

test('Cast slides on the TV: videos play through the TV\'s players per their settings; onEnd next moves the plan on', () => {
  assert.match(screen, /media: \{\n {6}mount: \(box, item\) => \{/);
  assert.match(screen, /if \(player && player\.key === videoKey\(item\)\) \{ box\.dataset\.keep = item\.id; return; \}/, 'an unchanged video keeps its player through a redraw');
  assert.match(screen, /const YT = await ytApi\(\);\n  if \(player\.dead \|\| !player\.box\.contains\(host\)\) return;/);
  assert.match(screen, /if \(item\.end\) vars\.end = Math\.ceil\(item\.end\);/);
  assert.match(screen, /if \(item\.muted\) e\.target\.mute\(\); else \{ e\.target\.unMute\(\); e\.target\.setVolume\(item\.volume \?\? 100\); \}/);
  assert.match(screen, /if \(item\.loop\) \{ try \{ yt\.seekTo\(start, true\); yt\.playVideo\(\); \}/);
  assert.match(screen, /v\.addEventListener\('timeupdate', \(\) => \{ if \(item\.end && v\.currentTime >= item\.end && !v\.paused\) atEnd\(\); \}\);/);
  // onEnd 'next' (KVBC Awana 12): held like 'stay', then the plan's next entry through the TV's
  // own route with the slide's button (taken only while it is still up), once per player; never Back.
  const ended = screen.match(/function slideVideoEnded\(player, item\) \{[\s\S]*?\n\}/)[0];
  assert.ok(!/screen\/back/.test(ended));
  assert.ok(ended.includes("if (item.onEnd !== 'next' || player.dead || player.ended || !slideUp) return;\n  player.ended = true;\n  request('/v1/cast/screen/next', { method: 'POST', body: { button: slideUp.item.id } })"));
  // Black pauses them; Show again plays the ones that were playing.
  assert.match(screen, /blackSlideVideos\(on\);/);
  // The TV's CSP: YouTube's still (i.ytimg.com) as a picture; blob: pictures and media were already there.
  assert.match(build, /const CAST_TV_CSP = tvPagePolicy\(\{\n  origin: CAST_ORIGIN,\n  facebook: true,\n  images: \['https:\/\/i\.ytimg\.com'\],/);
});

test('Cast slides on the TV: countdowns from when it went up and clocks, on the Worker\'s clock', () => {
  assert.match(screen, /if \(it\.kind === 'countdown'\) live\[it\.id\] = \{ endsAt: up\.at \+ it\.seconds \* 1000 \};\n  return \{ now: \(\) => Date\.now\(\), skew, live \};/);
  assert.match(screen, /const next = updateLive\(up\.stage, up\.slide, slideLive\(up\)\);/);
  assert.match(screen, /scripturePage: up\.page,/);
});

test('Cast slides on the TV: the report, the pointer over the slide box, and the previews', () => {
  assert.match(screen, /if \(b && b\.kind === 'slide'\) \{\n {4}out\.deck = b\.deck;\n {4}out\.slide = b\.slide;\n {4}if \(slideUp && slideUp\.gone\) out\.gone = true;\n {4}else if \(slideUp && slideUp\.stage && slideUp\.rev\) out\.rev = slideUp\.rev;/);
  assert.match(screen, /shown && shown\.kind === 'slide' \? \(slideUp && slideUp\.stage && !slideUp\.gone \? slideUp\.stage : null\)/);
  // The phone (and the desk's twin route): the slide drawn by the renderer in 'thumb' mode, the
  // deck read with the page's credential and again on a newer rev, no Back / Next for one slide.
  assert.match(controls, /else if \(kind === 'slide'\) \{ preview\.showSlide\(shown, state\.now && state\.now\.button === shown\.id \? state\.now\.rev \|\| 0 : 0, state\.stage\.show\.build \|\| 0\);/);
  assert.match(controls, /conn\.path\(`\/v1\/cast\/slides\/\$\{encodeURIComponent\(id\)\}`\)/);
  assert.match(controls, /conn\.path\(`\/v1\/cast\/slides\/assets\/\$\{encodeURIComponent\(id\)\}`\)/);
  assert.match(controls, /return Boolean\(shown && \(shown\.kind === 'pdf' \|\| shown\.kind === 'slide'\) && !state\.stage\.black\);/);
  assert.match(previewJs, /renderSlide\(slide, \{ mode: 'thumb', assetUrl: \(id\) => pictureUrl\(id, videoIds\), autoFit: false, build: want\.build \}\)/);
  assert.match(previewJs, /const parts = \[q\('\.slide-row'\), strip, nowCanvas\]\.filter\(Boolean\);/);
  assert.match(previewJs, /if \(videoIds\.has\(id\) \|\| !fetchAsset\) return Promise\.reject/, 'a preview never downloads a video file');
  // The desk: the slides glyph in its own words, and → / ← walk the plan.
  assert.match(deskJs, /slide: 'slides' \};/);
  assert.match(deskJs, /'A slide is up'/);
  assert.ok(deskJs.includes("const PLAN_STEPPED = ['slide', "), 'a slide: → and ← walk the plan');
});

test('the desk names the period key in American words', () => {
  const desk = read('cast', 'desk', 'desk.js');
  assert.match(desk, /B and the period \(Black\)/);
  assert.doesNotMatch(desk, /full stop/);
});
