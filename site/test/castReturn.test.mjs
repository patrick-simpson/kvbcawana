// Straight back in (owner 2026-12-21: "letting the same phone straight back in, which means it would
// remember the connection until they tap Done, or for 8 hours at most"): the presenter's real page
// against the REAL Worker code (SyncCore over a Map, a clock the tests move), so what is forgotten,
// and who is let in, is the Worker's own answer and not a stand-in's.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './browser.mjs';

const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const CAST = path.join(ROOT, 'site', 'cast');
const KEY = 'awanaCastToken.v1';
const MIN = 60 * 1000;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

let browser = null;
let server = null;
let origin = '';
let why = '';
let SyncCore;
let helpers;
before(async () => {
  if (!chromium) { why = 'Playwright is not installed'; return; }
  try { browser = await chromium.launch({ args: ['--mute-audio'] }); } catch (e) { why = `no Chromium for Playwright (${String(e.message).split('\n')[0]})`; return; }
  // Only with a browser: the job that has none has not installed the Worker's packages either.
  ({ SyncCore } = await import('../../worker/src/sync.js'));
  helpers = await import('../../worker/test/helpers.js');
  server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = rel.startsWith('/shared/') ? path.join(ROOT, rel) : path.join(CAST, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (rel.includes('..')) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(readFileSync(file)); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await browser?.close(); server?.close(); });

/** The church's side (the Worker, the helper's sign-in) and devices that open the page. */
async function church(t) {
  let ahead = 0;
  const now = () => Date.now() + ahead;
  const core = new SyncCore({ storage: helpers.memoryStore(), env: { INITIAL_PASSPHRASE: 'kennebec' }, now, broadcast: () => 1, liveScreens: () => new Set() });
  const session = (await helpers.signInV2(core)).body.session;
  const ask = async (method, p, body, headers = {}) => {
    const res = await core.handle(new Request(`https://sync.test${p}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), '10.0.0.9');
    return { status: res.status, body: await res.json() };
  };
  const helper = (method, p, body) => ask(method, p, body, { Authorization: `Bearer ${session}` });
  const as = (token, method = 'GET', p = '/v1/cast/state', body) => ask(method, p, body, { 'X-Cast-Token': token });
  const contexts = [];
  /** A phone or laptop with its own storage; `open` is a new page (a new tab) on it. */
  const device = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    contexts.push(ctx);
    const seen = { urls: [], logs: [], errors: [], down: false };
    ctx.on('request', (r) => seen.urls.push(r.url()));
    await ctx.route('https://**', (r) => r.fulfill({ status: 404, body: '' }));
    await ctx.route(`${origin}/api/**`, async (route) => {
      if (seen.down) { await route.abort(); return; }
      const req = route.request();
      const u = new URL(req.url());
      const res = await core.handle(new Request(`https://sync.test${u.pathname.replace(/^\/api/, '')}${u.search}`, { method: req.method(), headers: req.headers(), body: req.postDataBuffer() || undefined }), '10.0.0.7');
      await route.fulfill({ status: res.status, contentType: 'application/json', body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    await ctx.addInitScript((base) => { window.castBase = base; window.castTuning = { pollMs: 150 }; }, `${origin}/api`);
    const open = async (hash = '') => {
      const pg = await ctx.newPage();
      pg.on('pageerror', (e) => seen.errors.push(String(e)));
      pg.on('console', (m) => seen.logs.push(m.text()));
      await pg.goto(`${origin}/${hash}`);
      return pg;
    };
    return { ctx, open, seen, close: async () => { for (const p of ctx.pages()) await p.close(); } };
  };
  t.after(async () => { for (const c of contexts) await c.close(); });
  const turnOn = async () => (await helper('POST', '/v1/cast/open', {})).body.code;
  return { core, helper, ask, as, device, turnOn, later: (ms) => { ahead += ms; } };
}

const kept = (pg) => pg.evaluate((k) => localStorage.getItem(k), KEY);
const tokenOn = async (pg) => JSON.parse(await kept(pg)).token;
/** Presenting, and the Worker has answered. */
const presenting = (pg) => pg.waitForFunction(() => !document.getElementById('present').hidden && document.getElementById('tv-main').textContent && document.getElementById('join').hidden);
const joinScreen = (pg) => pg.waitForSelector('#join:not([hidden])');
const note = (pg) => pg.evaluate(() => ({ text: document.getElementById('join-note').textContent, bad: document.getElementById('join-note').classList.contains('bad'), title: document.getElementById('join-title').textContent }));

/** A device that joined with the TV's code, then closed its page. */
async function visited(t) {
  const c = await church(t);
  const code = await c.turnOn();
  const d = await c.device();
  const pg = await d.open(`#code=${code}`);
  await presenting(pg);
  await pg.waitForFunction((k) => localStorage.getItem(k), KEY);
  const token = await tokenOn(pg);
  return { c, code, d, pg, token };
}
const show = (c, token) => c.as(token, 'POST', '/v1/cast/press', { action: 'item', data: { item: { id: 'bplaceholder', kind: 'text', text: 'Welcome' } } });
const need = (t) => { if (!browser) t.skip(why || 'no browser'); return Boolean(browser); };

test('a closed page comes straight back: opened again, or the TV\'s code scanned again', async (t) => {
  if (!need(t)) return;
  const { c, code, d, pg, token } = await visited(t);
  const { until } = JSON.parse(await kept(pg));
  assert.ok(until <= Date.now() + 8 * 60 * MIN && until > Date.now() + 7.9 * 60 * MIN);
  await show(c, token);
  await d.close();
  const again = await d.open();
  await presenting(again);
  await again.waitForSelector('#present[data-view="up"]');
  assert.equal(await tokenOn(again), token, 'the same spot, not a new one');
  await d.close();
  const scanned = await d.open(`#code=${code}`);
  await presenting(scanned);
  assert.equal(await tokenOn(scanned), token);
  assert.equal(await scanned.evaluate(() => location.hash), '');
  // The token itself: in no address, no console line.
  assert.ok(d.seen.urls.every((u) => !u.includes(token)));
  assert.ok(d.seen.logs.every((l) => !l.includes(token)));
  assert.deepEqual(d.seen.errors, []);
});

test('after an hour away it still has its spot when nobody took it', async (t) => {
  if (!need(t)) return;
  const { c, d, token } = await visited(t);
  await d.close();
  c.later(61 * MIN);
  const again = await d.open();
  await presenting(again);
  assert.equal(await tokenOn(again), token);
});

test('someone else presenting is never pushed out by a device that comes back', async (t) => {
  if (!need(t)) return;
  const { c, code, d, token } = await visited(t);
  await d.close();
  c.later(31 * MIN);
  const other = await c.device();
  const theirs = await other.open(`#code=${code}`);
  await presenting(theirs);
  const theirToken = await tokenOn(theirs);
  assert.notEqual(theirToken, token);
  // Opened again, and the code scanned again: neither gets in, and nothing old is left on it.
  const back = await d.open();
  await joinScreen(back);
  assert.equal(await kept(back), null);
  assert.deepEqual(await note(back), { text: '', bad: false, title: 'Present on the TV' });
  await d.close();
  const scanned = await d.open(`#code=${code}`);
  await scanned.waitForFunction(() => /did not connect/.test(document.getElementById('join-note').textContent));
  assert.equal(await kept(scanned), null);
  assert.equal((await c.as(theirToken)).status, 200, 'the other person never noticed');
  assert.equal((await c.as(token, 'POST', '/v1/cast/leave', { takeDown: true })).status, 401, 'the old token cannot clear the TV');
});

test('a new code: the old connection is over, and scanning the new one joins afresh', async (t) => {
  if (!need(t)) return;
  const { c, d, token } = await visited(t);
  await d.close();
  const code2 = await c.turnOn();
  const plain = await d.open();
  await joinScreen(plain);
  assert.equal(await kept(plain), null);
  await d.close();
  // The same with the old one put back by hand, and the new code scanned.
  const p = await d.open();
  await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ token, until: Date.now() + MIN })]);
  await d.close();
  const scanned = await d.open(`#code=${code2}`);
  await scanned.waitForFunction(([k, old]) => { const v = localStorage.getItem(k); return v && !v.includes(old); }, [KEY, token]);
  await presenting(scanned);
  assert.equal((await c.as(await tokenOn(scanned))).status, 200);
  assert.equal((await c.as(token)).status, 401);
});

test('Done and Disconnect forget it at once, even when the Worker cannot be reached', async (t) => {
  if (!need(t)) return;
  for (const how of ['done', 'disconnect', 'no internet']) {
    const { c, d, pg, token } = await visited(t);
    if (how !== 'disconnect') { await show(c, token); await pg.waitForSelector('#present[data-view="up"]'); }
    if (how === 'no internet') d.seen.down = true;
    if (how === 'disconnect') { await pg.click('#btn-menu'); await pg.click('#leave'); } else { await pg.click('#btn-code'); await pg.click('#btn-code'); }
    await joinScreen(pg);
    assert.equal(await kept(pg), null, how);
    d.seen.down = false;
    if (how !== 'no internet') assert.equal((await c.as(token)).status, 401, how);
    await d.close();
    const again = await d.open();
    await joinScreen(again);
    assert.equal(await again.isHidden('#present'), true, how);
  }
});

test('Pass the remote: kept until someone takes it, then forgotten, open or closed', async (t) => {
  if (!need(t)) return;
  for (const closed of [false, true]) {
    const { c, d, pg, token } = await visited(t);
    const pass = (await c.as(token, 'POST', '/v1/cast/pass', {})).body.code;
    assert.equal(await tokenOn(pg), token, 'only offered: still theirs');
    if (closed) await d.close();
    const other = await c.device();
    const theirs = await other.open(`#pass=${pass}`);
    await presenting(theirs);
    const old = closed ? await d.open() : pg;
    await joinScreen(old);
    assert.deepEqual(await note(old), { text: '', bad: false, title: 'You passed the remote' });
    assert.equal(await kept(old), null);
    assert.equal((await c.as(await tokenOn(theirs))).status, 200);
  }
});

test('the helper\'s Disconnect, the code put back and Cast turned off: forgotten, open or closed', async (t) => {
  if (!need(t)) return;
  for (const route of ['kick', 'reset', 'close']) {
    for (const closed of [false, true]) {
      const { c, d, pg, token } = await visited(t);
      if (closed) await d.close();
      assert.equal((await c.helper('POST', `/v1/cast/${route}`, {})).status, 200, route);
      assert.equal((await c.as(token)).status, 401, `${route}: the token is dead before any page asks`);
      const p = closed ? await d.open() : pg;
      await joinScreen(p);
      assert.equal(await kept(p), null, route);
      assert.equal((await note(p)).bad, !closed, 'red only for someone who was in the middle of it');
    }
  }
});

test('eight hours: the Worker refuses it, and the device does not even ask', async (t) => {
  if (!need(t)) return;
  const { c, d, pg, token } = await visited(t);
  // The Worker's clock first: the device still thinks it is good.
  await d.close();
  c.later(8 * 60 * MIN + 1);
  assert.equal((await c.as(token)).status, 401);
  const late = await d.open();
  await joinScreen(late);
  assert.equal(await kept(late), null);
  // The device's own time up: gone before any request carries it.
  await late.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ token, until: Date.now() - 1 })]);
  await d.close();
  d.seen.urls.length = 0;
  const p = await d.open();
  await joinScreen(p);
  assert.equal(await kept(p), null);
  assert.ok(!d.seen.urls.some((u) => u.includes('/api/')));
  assert.equal(pg.isClosed(), true);
});

test('two tabs on one device share the spot, and Done in one lets the other go at once', async (t) => {
  if (!need(t)) return;
  const { c, d, pg, token } = await visited(t);
  const two = await d.open();
  await presenting(two);
  assert.equal(await tokenOn(two), token);
  assert.equal(await pg.isVisible('#present'), true, 'the first tab still presents');
  await show(c, token);
  await two.waitForSelector('#present[data-view="up"]');
  // The first tab hears nothing from the Worker: it must learn of it from the browser itself.
  await pg.route(`${origin}/api/**`, (r) => r.abort());
  await two.click('#btn-code');
  await two.click('#btn-code');
  await joinScreen(pg);
  await joinScreen(two);
  assert.equal(await kept(pg), null);
});

test('an old tab\'s refusal never ends the newer connection another tab made', async (t) => {
  if (!need(t)) return;
  const { c, d, pg, token } = await visited(t);
  const pass = (await c.as(token, 'POST', '/v1/cast/pass', {})).body.code;
  const two = await d.open(`#pass=${pass}`);
  await joinScreen(pg);
  assert.equal((await note(pg)).title, 'You passed the remote');
  await presenting(two);
  const fresh = await tokenOn(two);
  assert.notEqual(fresh, token);
  assert.equal((await c.as(fresh)).status, 200);
});

test('a late refusal of the old connection never ends the one just made in the same tab', async (t) => {
  if (!need(t)) return;
  const { c, code, pg, token } = await visited(t);
  let letGo;
  const wait = new Promise((r) => { letGo = r; });
  let held = 0;
  await pg.route(`${origin}/api/v1/cast/state`, async (route) => {
    if (route.request().headers()['x-cast-token'] !== token) { await route.fallback(); return; }
    held += 1;
    await wait;
    await route.fallback();
  });
  await pg.waitForTimeout(500);
  assert.equal(held, 1, 'one read of the old connection is on its way');
  await c.helper('POST', '/v1/cast/kick', {});
  // Another of its calls is refused first (making a pass), and the visitor types the code again.
  await pg.click('#btn-menu');
  await pg.click('#btn-pass');
  await joinScreen(pg);
  await pg.fill('#code', code);
  await pg.click('#join-btn');
  await presenting(pg);
  const fresh = await tokenOn(pg);
  assert.notEqual(fresh, token);
  letGo();
  await pg.waitForTimeout(600);
  assert.equal(await pg.isVisible('#present'), true);
  assert.equal(await tokenOn(pg), fresh);
});

test('no internet on the way back: the spot is kept, and it connects when the internet returns', async (t) => {
  if (!need(t)) return;
  const { d, token } = await visited(t);
  await d.close();
  d.seen.down = true;
  const p = await d.open();
  await p.waitForSelector('#present:not([hidden])');
  await p.waitForTimeout(500);
  assert.equal(await tokenOn(p), token);
  d.seen.down = false;
  await presenting(p);
});

test('an attacker: an old, a made-up or a doctored token opens nothing; a copied one ends with the real one', async (t) => {
  if (!need(t)) return;
  const { c, code, d, pg, token } = await visited(t);
  // Copied onto another device while the visitor presents: it is the same spot (as it always
  // was: the token is the key), and it ends the moment the visitor taps Done.
  const thief = await c.device();
  const first = await thief.open();
  await first.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ token, until: Date.now() + 8 * 60 * MIN - 1000 })]);
  await thief.close();
  const copy = await thief.open();
  await presenting(copy);
  await show(c, token);
  await pg.waitForSelector('#present[data-view="up"]');
  await pg.click('#btn-code');
  await pg.click('#btn-code');
  await joinScreen(copy);
  assert.equal(await kept(copy), null);
  // The visitor comes back with the code; the dead copy put back by hand gets nowhere.
  await d.close();
  const again = await d.open(`#code=${code}`);
  await presenting(again);
  await again.waitForFunction((k) => localStorage.getItem(k), KEY);
  const fresh = await tokenOn(again);
  await thief.close();
  for (const bad of [token, `t${'0'.repeat(30)}`]) {
    // A far-off "until" is not believed; a near one is refused by the Worker.
    for (const until of [Date.now() + 9e12, Date.now() + MIN]) {
      const seed = await thief.open();
      await seed.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ token: bad, until })]);
      await thief.close();
      const p = await thief.open();
      await joinScreen(p);
      assert.equal(await kept(p), null);
      await thief.close();
    }
    for (const [m, r, body] of [['GET', '/v1/cast/state'], ['POST', '/v1/cast/press', { action: 'back' }], ['POST', '/v1/cast/leave', { takeDown: true }], ['POST', '/v1/cast/pass', {}]]) assert.equal((await c.as(bad, m, r, body)).status, 401, `${m} ${r}`);
  }
  assert.equal((await c.as(fresh)).status, 200, 'the presenter was never disturbed');
  // Nothing of the token is stored at the church's end but its hash, and the TV never hears it.
  assert.ok(!JSON.stringify([...(await c.core.storage.list({ prefix: 'cast:' })).values()]).includes(fresh));
  assert.ok(!JSON.stringify((await c.helper('GET', '/v1/cast/screen')).body).includes(fresh));
});
