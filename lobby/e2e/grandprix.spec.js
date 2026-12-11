import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { GrandPrix } from '../../worker/src/grandprix.js';
import * as gp from '../../shared/grandPrix.js';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import { createGrandPrixKey, openAsLeaders, openGrandPrixKey } from '../../shared/grandPrixCrypto.js';
import { faqPage, signupPage } from '../../site/grandprix/render.mjs';
import { seasonTokens } from '../../site/grandprix/logic.js';
import { publishedFaq, FAQ } from '../../site/grandprix/content.mjs';
import { publicPagePolicy } from '../../site/lib/securityHeaders.js';

// The Grand Prix sign-up (awana.kvbchurch.org/grandprix/; docs/GRAND-PRIX-SIGNUP.md) on two
// phone sizes, against the Worker's OWN GrandPrix class (worker/src/grandprix.js) over a
// memory store: sign up two racers (the brother-or-sister card adds the second), see the car
// numbers, edit with the private link, cancel. The leaders' key opens what was stored; nothing
// stored holds a name, the phone or the email. Served from a made-up https origin with the
// page's real Content-Security-Policy; no violation is allowed. GP_SHOTS names a folder for
// phone screenshots (deviceScaleFactor 2).

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const ORIGIN = 'https://gp.test';
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.html': 'text/html' };
const CSP = publicPagePolicy({ origin: ORIGIN });
const SHOTS = process.env.GP_SHOTS || '';
const tokens = seasonTokens(gp.GP_SEASON_DEFAULT, gp);

const PHONES = {
  'Pixel 7': { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  'iPhone 14': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

function memoryStore() {
  const map = new Map();
  return { map, get: async (k) => structuredClone(map.get(k)), put: async (k, v) => { map.set(k, structuredClone(v)); }, delete: async (k) => map.delete(k) };
}

async function world({ now = Date.parse('2027-01-10T15:00:00Z'), keyed = true } = {}) {
  const storage = memoryStore();
  const sent = [];
  const mail = { configured: () => true, from: () => 'awana@kvbchurch.org', graph: async (_m, _p, body) => { sent.push(body); return { ok: true, status: 202, body: null }; } };
  const g = new GrandPrix({ storage, now: () => now, mail: () => mail });
  const h = await createHistoryKey('kennebec');
  const ring = await keyRing(await unwrapPrivateKey(h.wrapped, 'kennebec', h.pub), h.pub);
  let gpRing = null;
  if (keyed) {
    const key = await createGrandPrixKey(h.pub, ring);
    await storage.put('gp:key', { ...key, at: new Date(now).toISOString() });
    gpRing = await openGrandPrixKey(ring, key);
  }
  return { g, storage, sent, gpRing };
}

const file = (rel) => readFileSync(path.join(ROOT, rel));

async function serve(page, w) {
  await page.route((u) => !u.href.startsWith(ORIGIN), (r) => r.abort());
  await page.route(`${ORIGIN}/**`, async (route, req) => {
    const u = new URL(req.url());
    const p = u.pathname;
    const html = (body) => route.fulfill({ status: 200, contentType: 'text/html', headers: { 'content-security-policy': CSP }, body });
    if (p.startsWith('/api/')) {
      const api = p.slice(4);
      const ip = '203.0.113.7';
      const tok = req.headers()['x-gp-token'] || null;
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      let res;
      if (api === '/v1/grandprix' && req.method() === 'GET') res = Response.json(await w.g.publicView());
      else if (api === '/v1/grandprix/signups' && req.method() === 'POST') res = await w.g.create(body, ip);
      else {
        const m = /^\/v1\/grandprix\/signups\/([^/]+)$/.exec(api);
        if (m && req.method() === 'GET') res = await w.g.read(m[1], tok, ip);
        else if (m && req.method() === 'PUT') res = await w.g.change(m[1], tok, body, ip);
        else if (m && req.method() === 'DELETE') res = await w.g.cancel(m[1], tok, ip);
        else res = Response.json({ error: 'no' }, { status: 404 });
      }
      return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
    }
    if (p === '/grandprix/' || p === '/grandprix/index.html') return html(signupPage(file('site/grandprix/index.html').toString('utf8'), tokens));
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
  });
}

async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(1300);
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: false });
}

const noOverflow = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

for (const [phone, device] of Object.entries(PHONES)) {
  test.describe(`Grand Prix sign-up on ${phone}`, () => {
    test.use({ ...device, timezoneId: 'America/New_York' });

    test('sign up two racers, see car numbers, change with the link, cancel', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await expect(page.locator('#form')).toBeVisible();
      await expect(page.locator('#deadline')).toHaveText('Sign-ups close Sat, Mar 6 at 4 PM, at the end of build day.');
      // "What happens next" waits for a sign-up.
      await expect(page.locator('#dates')).toBeHidden();
      await expect(page.locator('#cd-days')).not.toHaveText('--');
      if (phone === 'Pixel 7') await shot(page, 'hero-pixel7.png');
      await page.fill('#r0-first', 'Zebulon');
      await page.fill('#r0-last', 'Racewell');
      await page.fill('#r0-age', '6');
      await expect(page.locator('.racer').first().locator('.chip')).toHaveText('Junior league · Puggles to Sparks');
      // The brother-or-sister card, one tap: a racer with the last name filled in.
      await expect(page.locator('#nudge')).toBeVisible();
      await expect(page.locator('#nudge-add')).toHaveText('Add another Racewell');
      if (phone === 'Pixel 7') await shot(page, 'form-pixel7.png');
      await page.click('#nudge-add');
      await expect(page.locator('#r1-last')).toHaveValue('Racewell');
      await expect(page.locator('#r1-first')).toBeFocused();
      await page.fill('#r1-first', 'Quintessa');
      await page.fill('#r1-age', '10');
      await expect(page.locator('.racer').nth(1).locator('.chip')).toHaveText('Senior league · T&T and Trek');
      await expect(page.locator('.racer').nth(1).locator('.fee')).toBeHidden();
      // The parent races too: the Adult League, and the $5 note on that racer only.
      await page.click('#add');
      await page.fill('#r2-first', 'Pat');
      await page.fill('#r2-last', 'Racewell');
      await page.fill('#r2-age', '41');
      await expect(page.locator('.racer').nth(2).locator('.chip')).toHaveText('Adult league · Journey and adults');
      if (phone === 'iPhone 14') {
        await page.locator('.racer').nth(2).scrollIntoViewIfNeeded();
        await shot(page, 'form-racers-iphone14.png');
      }
      await expect(page.locator('.racer').nth(2).locator('.fee')).toHaveText('$5, paid at the check-in desk any Wednesday night before the race. We can’t take payments on race day.');
      // A mistake first: the errors sit beside their fields.
      await page.click('#submit');
      await expect(page.locator('#p-name-err')).toHaveText('Type your name.');
      await expect(page.locator('#p-name')).toBeFocused();
      await page.fill('#p-name', 'Pat Racewell');
      await page.fill('#p-phone', '207 555 0142');
      await page.fill('#p-email', 'pat.racewell@example.org');
      await page.check('#build');
      await page.check('#keep');
      await noOverflow(page);
      if (phone === 'iPhone 14') await shot(page, 'form-filled-iphone14.png');
      await expect(page.locator('#submit')).toHaveText('Sign up 3 racers');
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      await expect(page.locator('#cars li b')).toHaveText(['#1', '#2', '#3']);
      await expect(page.locator('#done-fee')).toContainText('any Wednesday night before the race');
      await expect(page.locator('#dates')).toBeVisible();
      await expect(page.locator('#done-mail')).toContainText('We emailed you your car numbers');
      await noOverflow(page);
      await shot(page, `finish-${phone === 'Pixel 7' ? 'pixel7' : 'iphone14'}.png`);

      // What was stored: no name, no phone, no email; the leaders' key opens it.
      const stored = JSON.stringify([...w.storage.map.entries()]);
      for (const secret of ['Zebulon', 'Quintessa', 'Racewell', '0142', 'pat.racewell']) expect(stored).not.toContain(secret);
      const list = (await w.storage.get('gp:list:2027')).list;
      expect(list[0]).toMatchObject({ cars: [{ n: 1, league: 'junior', fee: false }, { n: 2, league: 'senior', fee: false }, { n: 3, league: 'adult', fee: true }], build: true });
      const sealed = await w.storage.get(`gp:s:${list[0].id}`);
      const lead = await openAsLeaders(w.gpRing, list[0].id, sealed.leaders);
      expect(lead.racers.map((r) => r.first)).toEqual(['Zebulon', 'Quintessa', 'Pat']);
      expect(lead.parent).toEqual({ name: 'Pat Racewell', phone: '(207) 555-0142', email: 'pat.racewell@example.org' });
      // The email: no child's name.
      expect(w.sent[0].message.body.content).not.toContain('Zebulon');
      expect(w.sent[0].message.toRecipients[0].emailAddress.address).toBe('pat.racewell@example.org');

      // Kept on this phone: only the link.
      const link = await page.locator('#link').inputValue();
      expect(link).toMatch(/^https:\/\/gp\.test\/grandprix\/#edit=/);
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['awanaGrandPrixLink.v1']);
      expect(await page.evaluate(() => document.cookie)).toBe('');

      // Change with the link: rename racer 2, add a fourth.
      await page.goto(link);
      await expect(page.locator('#edit-banner')).toBeVisible();
      await expect(page).toHaveURL(`${ORIGIN}/grandprix/`);   // the secrets left the address bar
      await expect(page.locator('#r1-first')).toHaveValue('Quintessa');
      await expect(page.locator('.racer .car-tag')).toHaveText(['Car #1', 'Car #2', 'Car #3']);
      await expect(page.locator('#dates')).toBeVisible();
      await page.fill('#r1-first', 'Quinn');
      await page.click('#add');
      await page.fill('#r3-first', 'Marigold');
      await page.fill('#r3-last', 'Racewell');
      await page.fill('#r3-age', '4');
      await page.click('#submit');
      await expect(page.locator('#done-script')).toHaveText('Saved');
      await expect(page.locator('#cars li b')).toHaveText(['#1', '#2', '#3', '#4']);
      const after = await w.storage.get(`gp:s:${list[0].id}`);
      expect((await openAsLeaders(w.gpRing, list[0].id, after.leaders)).racers.map((r) => r.first)).toEqual(['Zebulon', 'Quinn', 'Pat', 'Marigold']);

      // Cancel: two taps.
      await page.goto(link);
      await expect(page.locator('#cancel')).toBeVisible();
      await page.click('#cancel');
      await expect(page.locator('#cancel')).toHaveText('Tap again to cancel the sign-up');
      await page.click('#cancel');
      await expect(page.locator('#cancelled')).toBeVisible();
      expect(await w.storage.get(`gp:s:${list[0].id}`)).toBeUndefined();
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });
  });
}

test.describe('Grand Prix pages at 360 px', () => {
  test.use({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'America/New_York' });

  test('nothing overflows: the form with six racers, the closed page and the FAQ', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/`);
    await page.fill('#r0-first', 'Bartholomew-Alexander');
    await page.fill('#r0-last', 'Featherstonehaugh');
    await page.fill('#r0-age', '12');
    for (let i = 1; i < gp.GP_RACERS_PER_SIGNUP; i++) await page.click('#add');
    await expect(page.locator('#add')).toBeHidden();
    await noOverflow(page);
    for (const el of await page.locator('button:visible, input:visible, select:visible, summary:visible, .top-nav a').all()) {
      const box = await el.boundingBox();
      if (box) expect(Math.round(box.height), await el.evaluate((n) => n.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(26);
    }
    await page.goto(`${ORIGIN}/grandprix/faq/`);
    await noOverflow(page);
    expect(await page.evaluate(() => window.__csp)).toEqual([]);
  });

  test('closed after the deadline: says so and points at the FAQs', async ({ page }) => {
    const w = await world({ now: Date.parse('2027-03-06T21:00:00Z') });
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/`);
    await expect(page.locator('#closed-title')).toHaveText('Sign-ups are closed');
    await expect(page.locator('#form')).toBeHidden();
    await expect(page.locator('#closed a[href="faq/"]')).toHaveText('FAQs');
    await expect(page.locator('#dates')).toBeHidden();
    await expect(page.locator('.top-nav a')).toHaveText('FAQs');
    await noOverflow(page);
  });

  test('not set up yet: "Sign-ups open soon"', async ({ page }) => {
    const w = await world({ keyed: false });
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/`);
    await expect(page.locator('#closed-title')).toHaveText('Sign-ups open soon');
  });
});

test.describe('Grand Prix FAQs', () => {
  test.use({ ...PHONES['iPhone 14'], timezoneId: 'America/New_York' });

  test('every question opens, deep links open theirs, drafts are never published', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/faq/`);
    const ids = publishedFaq().map((f) => f.id);
    await expect(page.locator('details.faq')).toHaveCount(ids.length);
    for (const d of FAQ.filter((f) => f.draft)) await expect(page.locator(`#${d.id}`)).toHaveCount(0);
    await expect(page.locator('.jump a')).toHaveCount(ids.length);
    await shot(page, 'faq-iphone14.png');
    for (const id of ids) {
      const d = page.locator(`#${id}`);
      await d.locator('summary').click();
      await expect(d).toHaveAttribute('open', '');
      await expect(d.locator('.faq-a')).toBeVisible();
    }
    await page.goto('about:blank');
    await page.goto(`${ORIGIN}/grandprix/faq/#cost`);
    await expect(page.locator('#cost')).toHaveAttribute('open', '');
    await expect(page.locator('#cost')).toContainText('Racing is free for Awana-aged clubbers and students, Journey included.');
    await expect(page.locator('#cost')).toContainText('Pay it at the check-in desk any Wednesday night before the race. We can’t take payments on race day.');
    await expect(page.locator('#privacy')).not.toHaveAttribute('open', '');
    await page.goto('about:blank');
    await page.goto(`${ORIGIN}/grandprix/faq/#privacy`);
    await expect(page.locator('#privacy')).toHaveAttribute('open', '');
    await expect(page.locator('#deadline [data-gp="closes"]')).toHaveText('Sat, Mar 6 at 4 PM');
    expect(await page.evaluate(() => window.__csp)).toEqual([]);
  });
});
