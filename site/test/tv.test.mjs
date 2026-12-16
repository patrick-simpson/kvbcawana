// Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md): the TV page (site/tv/) and the
// phone page (site/tv/send/): their pure parts, their fences, and how the build ships them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TV_COLLECT_EVERY_MS, TV_PAIR_GIVE_UP_MS, TV_PAIR_TTL_MS, TV_SCREENS, isTvCode, isTvPairId, isTvScreen,
} from '../../shared/sendToTv.js';
import { isPlausibleDisplayKey, isValidSession } from '../../shared/sync-protocol.js';
import {
  DISPLAY_KEY, SESSION_KEY, collectResult, formatTvCode, nextStep, pairResult, screenFromHash, screenPath, sendAddress, sessionVerdict,
} from '../tv/logic.js';
import {
  CAST_SENDER_URL, DASHCAST_APP_ID, DASHCAST_NAMESPACE, DIFFERENT_NETWORK_QUESTION, approveWords, churchTvs, dashcastMessage, pickedScreen, screenPhrase, screenWords,
  sentWords, tvListWords, tvStateWords, typedCode,
} from '../tv/send/logic.js';
import { appPagePolicy, tvSendPolicy } from '../lib/securityHeaders.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const SESSION = 'v1.1.2.abcdefghijklmnopqrstuvwxyz012345';
const KEY = `${'A'.repeat(43)}=`;
const PAIR = 'abcdefghijklmnopqrstuv';
const rules = { isValidSession, isPlausibleDisplayKey, isTvScreen };

test('the TV page saves into exactly the slots every screen reads', () => {
  assert.equal(SESSION_KEY, 'awanaSyncSession.v1');
  assert.equal(DISPLAY_KEY, 'awanaDisplayKey.v1');
  assert.match(read('../../lobby/src/lib/syncService.js'), /SYNC_SESSION_STORAGE = 'awanaSyncSession\.v1'/);
  assert.match(read('../../lobby/src/lib/displayKey.js'), /STORAGE_KEY = 'awanaDisplayKey\.v1'/);
});

test('the code reads in two halves; the address names a screen in its fragment only', () => {
  assert.equal(formatTvCode('123456'), '123 456');
  assert.equal(formatTvCode('12345'), '');
  assert.equal(formatTvCode(null), '');
  assert.equal(screenFromHash('#screen=journey', isTvScreen), 'journey');
  assert.equal(screenFromHash('#x=1&screen=projector', isTvScreen), 'projector');
  assert.equal(screenFromHash('#screen=cast', isTvScreen), '');
  assert.equal(screenFromHash('', isTvScreen), '');
  for (const s of TV_SCREENS) assert.equal(screenPath(s.id, TV_SCREENS), s.path);
  assert.equal(screenPath('nope', TV_SCREENS), '');
  assert.equal(sendAddress('https://awana.kvbchurch.org'), 'awana.kvbchurch.org/tv/send');
});

test('a saved session is checked: good, signed out, or the service unreachable', () => {
  assert.equal(sessionVerdict({ ok: true, status: 200 }), 'ok');
  assert.equal(sessionVerdict({ ok: false, status: 401 }), 'signed-out');
  assert.equal(sessionVerdict({ ok: false, status: 0 }), 'unreachable');
});

test('pairing: a code by this TV\'s clock, else a calm wait', () => {
  const o = { isTvCode, isTvPairId, now: 1000, ttlMs: TV_PAIR_TTL_MS };
  assert.deepEqual(pairResult({ ok: true, status: 200, body: { pairId: PAIR, code: '042917', expiresAt: '1999-01-01T00:00:00Z' } }, o),
    { kind: 'code', pairId: PAIR, code: '042917', expiresAt: 1000 + TV_PAIR_TTL_MS });
  assert.equal(pairResult({ ok: true, status: 200, body: { pairId: 'short', code: '042917' } }, o).kind, 'wait');
  assert.match(pairResult({ ok: false, status: 429, body: { reason: 'hourly' } }, o).words, /this hour/);
  assert.match(pairResult({ ok: false, status: 429, body: { reason: 'busy' } }, o).words, /tries again in a minute/);
  assert.match(pairResult({ ok: false, status: 0, body: null }, o).words, /internet/);
});

test('collecting: waiting, expired, the approval once (checked), or try again', () => {
  assert.deepEqual(collectResult({ ok: true, status: 200, body: { waiting: true } }, rules), { kind: 'waiting' });
  assert.deepEqual(collectResult({ ok: false, status: 404, body: { reason: 'expired' } }, rules), { kind: 'expired' });
  assert.deepEqual(collectResult({ ok: false, status: 0, body: null }, rules), { kind: 'retry' });
  assert.deepEqual(collectResult({ ok: true, status: 200, body: { session: SESSION, displayKey: KEY, screen: 'classroom' } }, rules),
    { kind: 'paired', session: SESSION, displayKey: KEY, screen: 'classroom' });
  // A missing display key still pairs (the screen shows no names); a bad session or screen never does.
  assert.equal(collectResult({ ok: true, status: 200, body: { session: SESSION, displayKey: 'x', screen: 'lobby' } }, rules).displayKey, '');
  assert.equal(collectResult({ ok: true, status: 200, body: { session: 'nope', displayKey: KEY, screen: 'lobby' } }, rules).kind, 'retry');
  assert.equal(collectResult({ ok: true, status: 200, body: { session: SESSION, displayKey: KEY, screen: 'cast' } }, rules).kind, 'retry');
});

test('the TV asks for a code, collects every 3 s, a fresh code every 10 min, and stops after 30 min', () => {
  assert.equal(TV_COLLECT_EVERY_MS, 3000);
  const t0 = 1_000_000;
  assert.equal(nextStep({ startedAt: t0, now: t0, giveUpMs: TV_PAIR_GIVE_UP_MS, expiresAt: 0 }), 'pair');
  assert.equal(nextStep({ startedAt: t0, now: t0 + 3000, giveUpMs: TV_PAIR_GIVE_UP_MS, expiresAt: t0 + TV_PAIR_TTL_MS }), 'collect');
  assert.equal(nextStep({ startedAt: t0, now: t0 + TV_PAIR_TTL_MS, giveUpMs: TV_PAIR_GIVE_UP_MS, expiresAt: t0 + TV_PAIR_TTL_MS }), 'pair');
  assert.equal(nextStep({ startedAt: t0, now: t0 + TV_PAIR_GIVE_UP_MS, giveUpMs: TV_PAIR_GIVE_UP_MS, expiresAt: t0 + TV_PAIR_GIVE_UP_MS + 5 }), 'stop');
  // At most this many requests a TV can make before it stops: 3 codes and a collect every 3 s.
  assert.ok(TV_PAIR_GIVE_UP_MS / TV_COLLECT_EVERY_MS + TV_PAIR_GIVE_UP_MS / TV_PAIR_TTL_MS <= 610);
});

test('the TV page: no secret in an address, the session saved before the screen opens, one timer', () => {
  const app = read('../tv/app.js');
  assert.match(app, /store\.set\(SESSION_KEY, r\.session\)/);
  assert.match(app, /store\.set\(DISPLAY_KEY, r\.displayKey\)/);
  assert.match(app, /location\.replace\(path\)/);
  assert.doesNotMatch(app, /setInterval|innerHTML|console\./);
  assert.doesNotMatch(app, /location\.(?:hash|search)\s*=|replace\([^)]*session/);
  const html = read('../tv/index.html');
  assert.match(html, /noindex/);
  assert.match(html, /href="church\/church\.css"/);
  assert.doesNotMatch(html.replace('<script type="module" src="./app.js"></script>', ''), /<script/);
  assert.ok(!/\son[a-z]+=/.test(html.replace(/<style[\s\S]*?<\/style>/g, '')));
  assert.doesNotMatch(html, /@keyframes|animation:|transition:/, 'no motion on a Chromecast');
});

test('the phone page: the screen picked from the address, else the first', () => {
  assert.equal(pickedScreen('?screen=journey', TV_SCREENS), 'journey');
  assert.equal(pickedScreen('?screen=cast', TV_SCREENS), 'lobby');
  assert.equal(pickedScreen('', TV_SCREENS), 'lobby');
  assert.equal(screenWords('projector', TV_SCREENS), 'Projector');
  assert.equal(screenPhrase('lobby', TV_SCREENS), 'the Lobby TV');
  assert.equal(screenPhrase('journey', TV_SCREENS), 'Journey');
});

test('the church TVs: computers with the display role, On now first', () => {
  const body = { screens: [
    { id: 'a', kind: 'computer', name: 'Sound room', online: false },
    { id: 'b', kind: 'computer', name: 'Lobby PC', online: true },
    { id: 'c', kind: 'computer', name: 'Check-in laptop', online: true },
    { id: 'd', kind: 'lobby', name: 'Lobby TV browser', online: true },
    { id: 'e', kind: 'journey', name: 'Journey', online: true },
    { id: 'f', kind: 'computer', name: 'Unknown roles', online: false },
  ] };
  const settings = {
    a: { settings: { settings: { displayRole: true } } },
    b: { settings: { settings: { displayRole: true, printRole: false } } },
    c: { settings: { settings: { displayRole: false, printRole: true } } },
  };
  assert.deepEqual(churchTvs(body, settings), [
    { id: 'b', name: 'Lobby PC', online: true },
    { id: 'a', name: 'Sound room', online: false },
    { id: 'f', name: 'Unknown roles', online: false },
  ]);
  assert.deepEqual(churchTvs(null), []);
  assert.equal(tvStateWords({ online: true }), 'On now');
  assert.equal(tvStateWords({ online: false }), 'Off');
  assert.match(tvListWords(null), /Looking/);
  assert.match(tvListWords([]), /No church TV/);
  assert.equal(tvListWords([{ id: 'a' }]), '');
});

test('a church TV\'s tap', () => {
  const on = { name: 'Lobby PC', online: true };
  assert.equal(sentWords({ ok: true, status: 200, body: {} }, on), 'Sent. The TV switches in a few seconds.');
  assert.match(sentWords({ ok: true, status: 200, body: {} }, { name: 'Sound room', online: false }), /Sound room is off right now\. It switches if it is turned on/);
  assert.match(sentWords({ ok: false, status: 0, body: null }, on), /internet/);
  assert.match(sentWords({ ok: false, status: 429, body: null }, on), /Too many/);
  const app = read('../tv/send/app.js');
  assert.match(app, /\{ action: 'show-screen', data: \{ screen \} \}/);
});

test('the code box: digits only, six, and plain words for every answer', () => {
  assert.deepEqual(typedCode('12'), { digits: '12', shown: '12', ready: false });
  assert.deepEqual(typedCode('123-45 6x7'), { digits: '123456', shown: '123 456', ready: true });
  assert.equal(approveWords({ ok: true, status: 200, body: { ok: true } }, 'the Lobby TV').words,
    'Paired. The TV is opening the Lobby TV. You can close this page.');
  assert.match(approveWords({ ok: false, status: 404, body: { error: 'no-code' } }, 'Lobby TV').words, /did not work or has run out/);
  assert.match(approveWords({ ok: false, status: 429, body: { reason: 'locked', retryAfterSec: 61 } }, 'x').words, /Wait 2 minutes/);
  assert.match(approveWords({ ok: false, status: 429, body: { reason: 'locked', retryAfterSec: 30 } }, 'x').words, /Wait 1 minute,/);
  assert.match(approveWords({ ok: false, status: 0, body: null }, 'x').words, /internet/);
  assert.equal(approveWords({ ok: false, status: 404, body: null }, 'x').ok, false);
});

test('a TV on another network: one plain question, then sent again with confirmNetwork (IP-20261216-05)', () => {
  assert.equal(DIFFERENT_NETWORK_QUESTION, 'This TV is on a different network from your phone. Send the screen to it anyway?');
  const w = approveWords({ ok: false, status: 409, body: { reason: 'different-network' } }, 'the Lobby TV');
  assert.equal(w.ok, false);
  assert.equal(w.ask, true);
  assert.match(w.words, /different network/);
  // Another 409 is no question.
  assert.ok(!approveWords({ ok: false, status: 409, body: { reason: 'other' } }, 'x').ask);
  const app = read('../tv/send/app.js');
  assert.match(app, /w\.ask && window\.confirm\(DIFFERENT_NETWORK_QUESTION\)/);
  assert.match(app, /confirmNetwork: true/);
  assert.equal((app.match(/confirmNetwork/g) || []).length, 1, 'confirmNetwork only on the second send, after the yes');
});

test('a Chromecast: DashCast loads the TV page with the screen and no secret', () => {
  assert.equal(DASHCAST_APP_ID, '84912283');
  assert.equal(DASHCAST_NAMESPACE, 'urn:x-cast:com.madmod.dashcast');
  assert.equal(CAST_SENDER_URL, 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1');
  assert.deepEqual(dashcastMessage('https://awana.kvbchurch.org', 'lobby'),
    { url: 'https://awana.kvbchurch.org/tv/#screen=lobby', force: true, reload: false, reload_time: 0 });
  const app = read('../tv/send/app.js');
  assert.match(app, /dashcastMessage\(location\.origin, screen\)/);
  assert.match(app, /AutoJoinPolicy\.ORIGIN_SCOPED/);
  assert.match(app, /__onGCastApiAvailable/);
});

test('the phone page never shows the session, the display key or a passphrase; signed in like the tools', () => {
  const app = read('../tv/send/app.js');
  const sets = [...app.matchAll(/store\.set\(([^,]+),/g)].map((m) => m[1].trim());
  assert.deepEqual(sets, ['SESSION_KEY']);
  assert.match(app, /SESSION_KEY = 'awanaSyncSession\.v1'/);
  assert.doesNotMatch(app, /innerHTML|displayKey|console\.|setInterval/);
  assert.doesNotMatch(app, /textContent = [^;]*session/i);
  const html = read('../tv/send/index.html');
  assert.match(html, /noindex/);
  assert.match(html, /href="\.\.\/church\/church\.css"/);
  assert.doesNotMatch(html.replace('<script type="module" src="./app.js"></script>', ''), /<script/);
  assert.ok(!/\son[a-z]+=/.test(html.replace(/<style[\s\S]*?<\/style>/g, '')));
});

test('the build ships both pages, their modules and the church kit, each with its own policy', () => {
  const build = read('../build.mjs');
  for (const f of ['tv/index.html', 'tv/send/index.html', 'tv/shared/sendToTv.js', 'tv/shared/sync-protocol.js', 'tv/shared/cloud-crypto.js', 'tv/church/church.css']) {
    assert.ok(build.includes(`'${f}'`), `site/build.mjs checks ${f}`);
  }
  assert.match(build, /'\/tv\/\*',\n {2}' {2}Cache-Control: no-cache',\n {2}' {2}X-Robots-Tag: noindex, nofollow',/);
  assert.match(build, /'\/tv\/',\n {2}`  Content-Security-Policy: \$\{TV_CSP\}`,/);
  assert.match(build, /const TV_CSP = appPagePolicy\(/);
  assert.match(build, /'\/tv\/send\/',\n {2}`  Content-Security-Policy: \$\{TV_SEND_CSP\}`,/);
  const origin = 'https://awana.kvbchurch.org';
  const d = Object.fromEntries(tvSendPolicy({ origin }).split('; ').map((x) => [x.split(' ')[0], x.split(' ').slice(1)]));
  // Only the Cast sender's script paths, never the whole host (IP-20261216-17).
  assert.deepEqual(d['script-src'], ["'self'", 'https://www.gstatic.com/cv/js/sender/', 'https://www.gstatic.com/cast/sdk/libs/', 'https://www.gstatic.com/eureka/clank/']);
  assert.ok(CAST_SENDER_URL.startsWith(d['script-src'][1]), 'the page\'s sender URL is under an allowed path');
  assert.ok(!d['connect-src'].some((x) => x.includes('gstatic')), 'connect-src names no gstatic');
  assert.ok(!d['script-src'].includes("'unsafe-inline'"));
  assert.deepEqual(d['frame-ancestors'], ["'self'"]);
  assert.deepEqual(d['object-src'], ["'none'"]);
  assert.deepEqual(d['frame-src'], ['https://www.gstatic.com']);
  assert.ok(!d['default-src'].includes('https://www.gstatic.com'));
  // gstatic on the phone page only: the TV page's policy never names it.
  assert.doesNotMatch(appPagePolicy({ origin }), /gstatic/);
});
