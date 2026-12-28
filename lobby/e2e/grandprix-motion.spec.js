import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { GrandPrix } from '../../worker/src/grandprix.js';
import { GpLookup } from '../../worker/src/gplookup.js';
import * as gp from '../../shared/grandPrix.js';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import { createGrandPrixKey } from '../../shared/grandPrixCrypto.js';
import { faqPage, signupPage } from '../../site/grandprix/render.mjs';
import { seasonTokens } from '../../site/grandprix/logic.js';
import { publicPagePolicy } from '../../site/lib/securityHeaders.js';

// The Grand Prix sign-up's race motion (site/grandprix/motion.js, gp.css "race motion", faq.js;
// owner 2026-12-11: "satisfying race style animations between clicks and screen changes"), on
// two phones, with the page's real CSP, against the Worker's own GrandPrix class. Checks that
// each piece starts where it should, ends at rest, keeps the numbers right, and that
// prefers-reduced-motion: reduce runs NONE of it. GP_MOTION_VIDEO=<dir> records a short video
// and a frame strip of: add a racer, tap a chip, sign up, the finish screen. No sound.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const ORIGIN = 'https://gp.test';
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.html': 'text/html' };
const CSP = publicPagePolicy({ origin: ORIGIN });
const tokens = seasonTokens(gp.GP_SEASON_DEFAULT, gp);
const VIDEO = process.env.GP_MOTION_VIDEO || '';

const PHONES = {
  'Pixel 7': { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  'iPhone 14': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

test.use({ launchOptions: { args: ['--mute-audio'] }, timezoneId: 'America/New_York' });

const ROSTER = {
  header: ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Birthdate', 'Club', 'Email', 'Alt Email', 'Parent/Guardian#1', 'Parent/Guardian#2'],
  rows: [
    ['901', '', 'Madison', 'Stonebridge', '4/2/2019', 'Sparks', 'madstone@gmail.com', '', 'Sarah Stonebridge', ''],
    ['902', '', 'Oliver', 'Stonebridge', '6/30/2015', 'T&T', 'madstone@gmail.com', '', 'Sarah Stonebridge', ''],
  ],
};

function memoryStore() {
  const map = new Map();
  return {
    map,
    get: async (k) => structuredClone(map.get(k)),
    put: async (k, v) => { if (typeof k === 'object') for (const [kk, vv] of Object.entries(k)) map.set(kk, structuredClone(vv)); else map.set(k, structuredClone(v)); },
    delete: async (k) => map.delete(k),
    list: async ({ prefix = '' } = {}) => new Map([...map].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])),
  };
}

async function world() {
  const now = Date.parse('2027-01-10T15:00:00Z');
  const storage = memoryStore();
  const mail = { configured: () => true, from: () => 'awana@kvbchurch.org', graph: async () => ({ ok: true, status: 202, body: null }) };
  const g = new GrandPrix({ storage, now: () => now, mail: () => mail });
  const lookup = new GpLookup({ storage, now: () => now, mail: () => mail, grandPrix: () => g, sleep: async () => {} });
  const h = await createHistoryKey('kennebec');
  const ring = await keyRing(await unwrapPrivateKey(h.wrapped, 'kennebec', h.pub), h.pub);
  await storage.put('gp:key', { ...(await createGrandPrixKey(h.pub, ring)), at: new Date(now).toISOString() });
  await lookup.takeRoster(ROSTER, now);
  return { g, lookup, holdSignup: 0 };
}

const file = (rel) => readFileSync(path.join(ROOT, rel));

async function serve(page, w) {
  await page.route((u) => !u.href.startsWith(ORIGIN), (r) => r.abort());
  await page.route(`${ORIGIN}/**`, async (route, req) => {
    const p = new URL(req.url()).pathname;
    const html = (body) => route.fulfill({ status: 200, contentType: 'text/html', headers: { 'content-security-policy': CSP }, body });
    if (p.startsWith('/api/')) {
      const api = p.slice(4);
      const ip = '203.0.113.7';
      const tok = req.headers()['x-gp-token'] || null;
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      let res;
      const m = /^\/v1\/grandprix\/signups\/([^/]+)$/.exec(api);
      const mm = /^\/v1\/grandprix\/signups\/([^/]+)\/mail$/.exec(api);
      if (api === '/v1/grandprix' && req.method() === 'GET') res = Response.json(await w.g.publicView());
      else if (api === '/v1/grandprix/signups' && req.method() === 'POST') {
        if (w.holdSignup) await new Promise((r) => setTimeout(r, w.holdSignup));
        res = await w.g.create(body, ip);
      } else if (api === '/v1/grandprix/lookup' && req.method() === 'POST') { w.n = (w.n || 0) + 1; res = await w.lookup.lookup(body, `203.0.113.${w.n}`); }
      else if (api === '/v1/grandprix/lookup/confirm' && req.method() === 'POST') res = await w.lookup.confirm(body, tok, ip);
      else if (mm && req.method() === 'POST') res = await w.g.mailAfter(mm[1], tok, body, ip);
      else if (m && req.method() === 'GET') res = await w.g.read(m[1], tok, ip);
      else if (m && req.method() === 'PUT') res = await w.g.change(m[1], tok, body, ip);
      else res = Response.json({ error: 'not here' }, { status: 404 });
      return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
    }
    if (p === '/grandprix/') return html(signupPage(file('site/grandprix/index.html').toString('utf8'), tokens));
    if (p === '/grandprix/faq/') return html(faqPage(tokens));
    let src = null;
    if (p.startsWith('/grandprix/shared/')) src = path.join('shared', p.slice('/grandprix/shared/'.length));
    else if (p === '/grandprix/fonts/figtree.woff2') src = 'shared/brand/fonts/figtree-latin-wght-normal.woff2';
    else if (p.startsWith('/grandprix/')) src = path.join('site/grandprix', p.slice('/grandprix/'.length));
    if (!src) return route.fulfill({ status: 404, body: '' });
    try {
      return route.fulfill({ status: 200, contentType: MIME[path.extname(src)] || 'application/octet-stream', headers: { 'content-security-policy': CSP }, body: file(src) });
    } catch { return route.fulfill({ status: 404, body: '' }); }
  });
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    // Every animation that ever starts, by what it moves (CSS name, or the element's id/class).
    window.__anims = [];
    const seen = new WeakSet();
    const note = () => {
      for (const a of document.getAnimations()) {
        if (seen.has(a)) continue;
        seen.add(a);
        const t = a.effect && a.effect.target;
        window.__anims.push(a.animationName || (t ? (t.id || t.className || t.tagName) : '?'));
      }
      requestAnimationFrame(note);
    };
    requestAnimationFrame(note);
  });
}

const anims = (page) => page.evaluate(() => window.__anims.slice());
/** Animations of these names started since the `from`th one. */
const saw = (page, from, names) => expect.poll(async () => (await anims(page)).slice(from)).toEqual(expect.arrayContaining(names));
const running = (page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
const noOverflow = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** The one flow both the motion and the reduced-motion runs take. */
async function flow(page, w, { reduced }) {
  await page.goto(`${ORIGIN}/grandprix/`);
  await expect(page.locator('#form')).toBeVisible();
  // First load: nothing of ours moves (the form is never delayed).
  await page.waitForTimeout(300);
  expect((await anims(page)).filter((n) => /gp-|racer|wipe/.test(String(n)))).toEqual([]);
  await expect(page.locator('.gp-wipe')).toHaveCount(0);

  // A racer typed, then "Add another racer": the card enters its lane.
  await page.fill('#r0-first', 'Zebulon');
  await page.fill('#r0-last', 'Racewell');
  await page.selectOption('#r0-league', 'junior');
  await page.click('#add');
  await expect(page.locator('#r1-first')).toBeFocused();   // input is never held
  if (reduced) expect(await running(page)).toBe(0);
  else await saw(page, 0, ['gp-lane', 'gp-launch']);
  await page.fill('#r1-first', 'Quintessa');
  await page.fill('#r1-last', 'Racewell');
  await page.selectOption('#r1-league', 'senior');
  // Remove: the card leaves to the right as a ghost, the list is right at once.
  await page.getByRole('button', { name: 'Remove racer 2' }).click();
  await expect(page.locator('.racer')).toHaveCount(1);
  if (reduced) await expect(page.locator('.racer-ghost')).toHaveCount(0);
  else {
    // The ghost is hidden from screen readers, holds no ids, and goes.
    expect(await page.evaluate(() => { const g = document.querySelector('.racer-ghost'); return g ? [g.getAttribute('aria-hidden'), g.querySelectorAll('[id]').length] : null; })).toEqual(['true', 0]);
  }
  await expect(page.locator('.racer-ghost')).toHaveCount(0);
  await expect(page.locator('#r1-first')).toHaveCount(0);

  // A brother on file: the chip's card drives into the list.
  await page.fill('#r0-first', 'Madison');
  await page.fill('#r0-last', 'Stonebridge');
  await page.locator('#r0-league').focus();
  await expect(page.locator('.sib-chip')).toHaveCount(1);
  const before = (await anims(page)).length;
  await page.locator('.sib-chip').click();
  await expect(page.locator('.racer--sib')).toHaveCount(1);
  if (reduced) expect(await running(page)).toBe(0);
  else await saw(page, before, [expect.stringContaining('racer--sib')]);
  // The league changed: a pit-board flip.
  const b2 = (await anims(page)).length;
  await page.selectOption('#r0-league', 'senior');
  if (!reduced) await saw(page, b2, ['r0-league']);

  // A mistake: the field bumps.
  const b3 = (await anims(page)).length;
  await page.click('#submit');
  await expect(page.locator('#p-name')).toBeFocused();
  if (reduced) expect(await running(page)).toBe(0);
  else await saw(page, b3, ['p-name-field']);
  await noOverflow(page);

  // Sign up: the mini car laps the button while it waits.
  await page.fill('#p-name', 'Pat Racewell');   // the family's email on file gets the confirmation
  w.holdSignup = 900;
  await page.click('#submit');
  await expect(page.locator('#submit')).toBeDisabled();
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('submit'), '::before').animationName)).toBe(reduced ? 'none' : 'gp-lap');
  await expect(page.locator('#done')).toBeVisible();
  await expect(page.locator('#done')).toBeFocused();
  // The finish: the flag crosses, the numbers roll and end at the right values.
  if (reduced) {
    await expect(page.locator('.gp-wipe, .roll')).toHaveCount(0);
    expect(await running(page)).toBe(0);
    await expect(page.locator('#cars li b')).toHaveText(['#50', '#51']);
    await expect(page.locator('#cars li[data-rolled]')).toHaveCount(0);
  } else {
    await expect(page.locator('.gp-wipe--flag')).toHaveCount(1);
    expect(await page.locator('.gp-wipe').getAttribute('aria-hidden')).toBe('true');
    await expect(page.locator('#cars li b')).toHaveText(['#50', '#51']);   // the real numbers never change
    await expect(page.locator('#cars li').nth(0)).toHaveAttribute('data-rolled', '50');
    await expect(page.locator('#cars li').nth(1)).toHaveAttribute('data-rolled', '51');
    await expect(page.locator('.gp-wipe, .roll, .is-rolling')).toHaveCount(0);
    await expect.poll(() => running(page)).toBe(0);
  }
  await noOverflow(page);

  // The private link's view: a speed-line swipe lands on it.
  const link = await page.locator('#link').inputValue();
  await page.goto('about:blank');
  await page.goto(link);
  await expect(page.locator('#edit-banner')).toBeVisible();
  await expect(page.locator('#form')).toBeVisible();
  if (reduced) expect(await page.locator('.gp-wipe').count()).toBe(0);
  else await saw(page, 0, ['gp-wipe-band']);
  expect(await page.evaluate(() => window.__csp)).toEqual([]);
}

for (const [phone, device] of Object.entries(PHONES)) {
  test.describe(`Grand Prix motion on ${phone}`, () => {
    test.use({ ...device });

    test('screen changes, clicks and the finish numbers move, then rest', async ({ page }) => {
      await serve(page, await worldFor(page));
      await flow(page, worldOf(page), { reduced: false });
    });

    test('prefers-reduced-motion: none of it runs, and everything still works', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await serve(page, await worldFor(page));
      await flow(page, worldOf(page), { reduced: true });
    });
  });
}

// One world per page (serve() holds it).
const WORLDS = new WeakMap();
async function worldFor(page) { if (!WORLDS.has(page)) WORLDS.set(page, await world()); return WORLDS.get(page); }
function worldOf(page) { return WORLDS.get(page); }

test.describe('Grand Prix FAQ motion', () => {
  test.use({ ...PHONES['iPhone 14'] });

  for (const reduced of [false, true]) {
    test(`a question opens with its height and the checkered marker${reduced ? ' (reduced motion: at once)' : ''}`, async ({ page }) => {
      if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
      await serve(page, await worldFor(page));
      await page.goto(`${ORIGIN}/grandprix/faq/`);
      const d = page.locator('details.faq').first();
      await d.locator('summary').click();
      await expect(d).toHaveAttribute('open', '');
      if (reduced) {
        expect(await running(page)).toBe(0);
        expect(await d.locator('summary').evaluate((s) => getComputedStyle(s, '::before').transitionDuration)).toBe('0s');
      } else {
        await saw(page, 0, ['faq-a']);
      }
      await expect.poll(() => d.locator('summary').evaluate((s) => getComputedStyle(s, '::before').opacity)).toBe('1');
      await expect(d.locator('.faq-a')).toBeVisible();
      // Closing: the open attribute goes once the answer has folded away.
      await d.locator('summary').click();
      await expect(d).not.toHaveAttribute('open', '');
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });
  }
});

test.describe('Grand Prix motion at 360 px', () => {
  test.use({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  test('nothing overflows while cards come and go', async ({ page }) => {
    await serve(page, await worldFor(page));
    await page.goto(`${ORIGIN}/grandprix/`);
    for (let i = 1; i < 4; i++) {
      await page.click('#add');
      await page.waitForTimeout(120);
      await noOverflow(page);
    }
    await page.getByRole('button', { name: 'Remove racer 2' }).click();
    for (let i = 0; i < 4; i++) { await noOverflow(page); await page.waitForTimeout(60); }
  });
});

// The owner's clip: GP_MOTION_VIDEO=<dir> records a video and a frame strip.
test.describe('Grand Prix motion clip', () => {
  test.skip(!VIDEO, 'GP_MOTION_VIDEO not set');

  test('add a racer, tap a chip, sign up, the finish', async ({ browser }) => {
    test.setTimeout(90_000);
    mkdirSync(VIDEO, { recursive: true });
    const context = await browser.newContext({ ...PHONES['iPhone 14'], timezoneId: 'America/New_York', recordVideo: { dir: VIDEO, size: { width: 780, height: 1688 } } });
    const page = await context.newPage();
    const w = await worldFor(page);
    await serve(page, w);
    let n = 0;
    const frame = async (name) => page.screenshot({ path: path.join(VIDEO, `${String(++n).padStart(2, '0')}-${name}.png`) });
    const strip = async (name, count, gap) => { for (let i = 0; i < count; i++) { await frame(`${name}-${i}`); await page.waitForTimeout(gap); } };
    await page.goto(`${ORIGIN}/grandprix/`);
    await page.waitForTimeout(800);
    await page.fill('#r0-first', 'Zebulon');
    await page.fill('#r0-last', 'Racewell');
    await page.selectOption('#r0-league', 'junior');
    await page.locator('#add').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.click('#add');
    await strip('add', 4, 90);
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Remove racer 2' }).click();
    await strip('remove', 3, 80);
    await page.waitForTimeout(500);
    await page.fill('#r0-first', 'Madison');
    await page.fill('#r0-last', 'Stonebridge');
    await page.locator('#r0-league').focus();
    await expect(page.locator('.sib-chip')).toHaveCount(1);
    await page.locator('#sibs').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.locator('.sib-chip').click();
    await strip('chip', 4, 110);
    await page.waitForTimeout(500);
    await page.selectOption('#r0-league', 'senior');
    await page.waitForTimeout(500);
    await page.click('#submit');
    await strip('error', 2, 120);
    await page.fill('#p-name', 'Pat Racewell');
    w.holdSignup = 1500;
    await page.locator('#submit').scrollIntoViewIfNeeded();
    await page.click('#submit');
    await strip('busy', 3, 200);
    await expect(page.locator('#done')).toBeVisible();
    await strip('finish', 12, 120);
    await page.waitForTimeout(1200);
    await frame('finish-rest');
    await context.close();   // writes the video
  });
});
