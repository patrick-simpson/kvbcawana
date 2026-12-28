import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { GP_WRONG_TOKEN_MAX, GrandPrix } from '../../worker/src/grandprix.js';
import { GpLookup } from '../../worker/src/gplookup.js';
import { GpReminder, raceReminderMail, reminderMail } from '../../worker/src/gpreminder.js';
import { openSibling } from '../../shared/gpHousehold.js';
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
// stored holds a name or the email. Served from a made-up https origin with the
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
  return {
    map,
    get: async (k) => structuredClone(map.get(k)),
    // One key, or many in one put as the Durable Object takes them.
    put: async (k, v) => { if (typeof k === 'object') for (const [kk, vv] of Object.entries(k)) map.set(kk, structuredClone(vv)); else map.set(k, structuredClone(v)); },
    delete: async (k) => map.delete(k),
    list: async ({ prefix = '' } = {}) => new Map([...map].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])),
  };
}

// A SAMPLE roster for the sibling suggestions (made-up names; race day 2027-03-20).
const ROSTER = {
  header: ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Birthdate', 'Club', 'Email', 'Alt Email', 'Parent/Guardian#1', 'Parent/Guardian#2'],
  rows: [
    ['901', '', 'Madison', 'Stonebridge', '4/2/2019', 'Sparks', 'madstone@gmail.com', 'dad.stone@example-work.org', 'Sarah Stonebridge', 'Daniel Stonebridge'],
    ['902', '', 'Oliver', 'Stonebridge', '6/30/2015', 'T&T', 'madstone@gmail.com', '', 'Sarah Stonebridge', ''],
    ['903', '', 'Jo', 'Stonebridge', '1/5/2022', 'Cubbies', '', 'dad.stone@example-work.org', '', 'Daniel Stonebridge'],
  ],
};

async function world({ now = Date.parse('2027-01-10T15:00:00Z'), keyed = true, roster = ROSTER } = {}) {
  const storage = memoryStore();
  const sent = [];
  const mail = { configured: () => true, from: () => 'awana@kvbchurch.org', graph: async (_m, _p, body) => { sent.push(body); return { ok: true, status: 202, body: null }; } };
  const g = new GrandPrix({ storage, now: () => now, mail: () => mail });
  const lookup = new GpLookup({ storage, now: () => now, mail: () => mail, grandPrix: () => g, sleep: async () => {} });
  g.reminders = new GpReminder({ storage, now: () => g.now(), mail: () => mail, grandPrix: () => g });   // keeps the family's addresses on file for a change's email
  const h = await createHistoryKey('kennebec');
  const ring = await keyRing(await unwrapPrivateKey(h.wrapped, 'kennebec', h.pub), h.pub);
  let gpRing = null;
  if (keyed) {
    const key = await createGrandPrixKey(h.pub, ring);
    await storage.put('gp:key', { ...key, at: new Date(now).toISOString() });
    gpRing = await openGrandPrixKey(ring, key);
    await lookup.takeRoster(roster, now);
  }
  return { g, lookup, storage, sent, gpRing };
}

const file = (rel) => readFileSync(path.join(ROOT, rel));

async function serve(page, w) {
  await page.route((u) => !u.href.startsWith(ORIGIN), (r) => r.abort());
  await page.route(`${ORIGIN}/**`, async (route, req) => {
    const u = new URL(req.url());
    const p = u.pathname;
    const html = (body) => route.fulfill({ status: 200, contentType: 'text/html', headers: { 'content-security-policy': CSP }, body });
    if (p.startsWith('/api/')) {
      w.calls = (w.calls || 0) + 1;
      if (w.down) return route.abort();   // the service out of reach
      const lost = w.loseAnswer?.(req);   // the church gets it, the phone never hears back
      const api = p.slice(4);
      const ip = '203.0.113.7';
      const tok = req.headers()['x-gp-token'] || null;
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      let res;
      if (api === '/v1/grandprix' && req.method() === 'GET') res = Response.json(await w.g.publicView());
      else if (api === '/v1/grandprix/signups' && req.method() === 'POST') res = await w.g.create(body, ip);
      else if (api === '/v1/grandprix/lookup' && req.method() === 'POST') { w.lookups = (w.lookups || 0) + 1; w.asked = [...(w.asked || []), body]; res = await w.lookup.lookup(body, `203.0.113.${w.lookups}`); }
      else if (api === '/v1/grandprix/lookup/confirm' && req.method() === 'POST') { w.confirmed = body; res = await w.lookup.confirm(body, tok, ip); }
      else {
        const m = /^\/v1\/grandprix\/signups\/([^/]+)$/.exec(api);
        const mm = /^\/v1\/grandprix\/signups\/([^/]+)\/mail$/.exec(api);
        if (api.startsWith('/v1/grandprix/jobs')) {
          // The print job's three calls, only written down (nothing prints): the start, the pieces, the send.
          w.jobs = [...(w.jobs || []), `${req.method()} ${api}`];
          w.jobBodies = [...(w.jobBodies || []), body];
          if (api === '/v1/grandprix/jobs') { w.jobStart = body; res = Response.json({ ok: true, id: 'j'.repeat(16), upload: 'u'.repeat(22), parts: Math.ceil(body.chars / (96 * 1024)) }); }
          else { if (api.endsWith('/send')) w.jobSend = body; res = Response.json({ ok: true }); }
        }
        else if (mm && req.method() === 'POST') { w.mailed = [...(w.mailed || []), body]; res = await w.g.mailAfter(mm[1], tok, body, ip); }
        else if (m && req.method() === 'GET') res = await w.g.read(m[1], tok, ip);
        else if (m && req.method() === 'PUT') res = await w.g.change(m[1], tok, body, ip);
        else if (m && req.method() === 'DELETE') res = await w.g.cancel(m[1], tok, ip);
        else res = Response.json({ error: 'no' }, { status: 404 });
      }
      if (lost) return route.abort();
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
      await expect(page.locator('#deadline')).toHaveText('Sign-ups close Sat, Feb 27 at 4 PM.');
      await expect(page.locator('#done')).toBeHidden();
      // The top is the date and time and the closing line, nothing else to see (owner 2026-12-27);
      // the day's name is for a screen reader.
      await expect(page.locator('.hero-date')).toHaveText('Family race day: Sat, Mar 20 at 2 PM');
      await expect(page.locator('.hero-date .sr-only')).toHaveText('Family race day:');
      await expect(page.locator('.sticker, .countdown, [role="timer"]')).toHaveCount(0);
      await shot(page, `hero-${phone === 'Pixel 7' ? 'pixel7' : 'iphone14'}.png`);
      await expect(page.locator('.hero .script, .hero h1:not(.sr-only)')).toHaveCount(0);
      await page.fill('#r0-first', 'Zebulon');
      await page.fill('#r0-last', 'Racewell');
      // The league is picked, not an age (owner 2026-12-11): four choices, none chosen to start.
      await expect(page.locator('#r0-league option')).toHaveText(['Choose a league', 'Junior league: Puggles, Cubbies, Sparks (ages 2 to 7)', 'Senior league: T&T and Trek (ages 8 to 13)', 'Adult League: Journey students (free)', 'Adult League: adults 19 and up']);   // the $5 is said once, above the button
      await expect(page.locator('#r0-league')).toHaveValue('');
      await page.selectOption('#r0-league', 'junior');
      // Not on file: nothing is shown (no "not found").
      await page.locator('#r0-league').focus();
      await page.waitForTimeout(1000);
      await expect(page.locator('#sibs')).toBeHidden();
      if (phone === 'Pixel 7') await shot(page, 'form-pixel7.png');
      await page.click('#add');
      await expect(page.locator('#r1-first')).toBeFocused();
      await page.fill('#r1-first', 'Quintessa');
      await page.fill('#r1-last', 'Racewell');
      await page.selectOption('#r1-league', 'senior');
      await expect(page.locator('#fee-total')).toBeHidden();
      // The parent races too: the Adult League, and ONE $5 note above the button (owner: "It should say it once").
      await page.click('#add');
      await page.fill('#r2-first', 'Pat');
      await page.fill('#r2-last', 'Racewell');
      await page.selectOption('#r2-league', 'adult');
      await expect(page.locator('#fee-total')).toBeHidden();   // a Journey student races free
      await page.selectOption('#r2-league', 'adult-pay');
      if (phone === 'iPhone 14') {
        await page.locator('.racer').nth(2).scrollIntoViewIfNeeded();
        await shot(page, 'form-racers-iphone14.png');
      }
      await expect(page.locator('#fee-total')).toHaveText('Adults are $5. Pay at the check-in desk on a Wednesday before family race day.');
      // Said once on the whole form.
      expect(await page.locator('#signup').evaluate((n) => (n.innerText.match(/\$5/g) || []).length)).toBe(1);
      // A mistake first: the errors sit beside their fields.
      await page.click('#submit');
      // The adult racer's name is the parent's (owner 2026-12-11: filled in, still changeable with a child racing).
      await expect(page.locator('#p-name')).toHaveValue('Pat Racewell');
      await expect(page.locator('#p-name')).toBeEnabled();
      await expect(page.locator('#p-email-err')).not.toHaveText('');
      await expect(page.locator('#p-email')).toBeFocused();
      await page.fill('#p-email', 'pat.racewell@example.org');
      await page.check('#build');
      await noOverflow(page);
      if (phone === 'iPhone 14') await shot(page, 'form-filled-iphone14.png');
      await expect(page.locator('#submit')).toHaveText('Sign up 3 racers');
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      // One short screen (owner 2026-12-27: "way too much text"): the numbers, one line about the email, the fee, the dates.
      await expect(page.locator('#done-title')).toHaveText('You’re in!');
      await expect(page.locator('.hero-date')).toBeVisible();
      await expect(page.locator('#deadline')).toBeHidden();
      expect((await page.locator('#done').innerText()).split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(110);
      // Numbers by league: Junior from 1, Senior from 50, the Adult League from 100.
      await expect(page.locator('#cars li b')).toHaveText(['#1', '#50', '#100']);
      await expect(page.locator('#done-fee')).toHaveText('Adults are $5. Pay at the check-in desk on a Wednesday before family race day.');
      expect((await page.locator('#next li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))).toEqual([
        'Car kit Pick one up any club night.',
        'Build day Sat, Feb 27, 2 to 4 PM, Fellowship hall',
        'Car check-in Wed, Mar 17 at club, or family race day by 1 PM',
        'Family race day Sat, Mar 20 at 2 PM, Sanctuary',
      ]);
      await expect(page.locator('#done-mail')).toHaveText('We emailed your car numbers and a link to make changes.');
      await expect(page.locator('#linkbox')).toBeHidden();   // the link is in the email
      await noOverflow(page);
      await shot(page, `finish-${phone === 'Pixel 7' ? 'pixel7' : 'iphone14'}.png`);

      // What was stored: no name, no email; the leaders' key opens it.
      const stored = JSON.stringify([...w.storage.map.entries()]);
      for (const secret of ['Zebulon', 'Quintessa', 'Racewell', 'pat.racewell']) expect(stored).not.toContain(secret);
      const list = (await w.storage.get('gp:list:2027')).list;
      expect(list[0]).toMatchObject({ cars: [{ n: 1, league: 'junior', fee: false }, { n: 50, league: 'senior', fee: false }, { n: 100, league: 'adult', fee: true }], build: true });
      const sealed = await w.storage.get(`gp:s:${list[0].id}`);
      const lead = await openAsLeaders(w.gpRing, list[0].id, sealed.leaders);
      expect(lead.racers.map((r) => r.first)).toEqual(['Zebulon', 'Quintessa', 'Pat']);
      expect(lead.parent).toEqual({ name: 'Pat Racewell', email: 'pat.racewell@example.org' });   // no phone (owner 2026-12-11)
      await expect(page.locator('#p-phone')).toHaveCount(0);
      // The email: no child's name in its words, and no PDF: the leaders hand each family its race sheets (owner 2026-12-27).
      expect(w.sent[0].message.body.content).not.toContain('Zebulon');
      expect(w.sent[0].message.body.content).not.toMatch(/race sheet|print|download|attached|PDF/i);
      const pdfs = (m) => m.message.attachments.filter((a) => a.contentType === 'application/pdf').map((a) => a.name);
      expect(pdfs(w.sent[0])).toEqual([]);
      expect(w.sent).toHaveLength(1);
      expect(JSON.stringify([...w.storage.map.entries()])).not.toContain('JVBERi0');   // no PDF kept
      expect(w.sent[0].message.toRecipients[0].emailAddress.address).toBe('pat.racewell@example.org');

      // Kept on this phone by itself (owner 2026-12-11): only the link, no cookie.
      const link = await page.locator('#link').inputValue();
      expect(link).toMatch(/^https:\/\/gp\.test\/grandprix\/#edit=/);
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['awanaGrandPrixLink.v1']);
      expect(await page.evaluate(() => document.cookie)).toBe('');

      await page.goto('about:blank');
      await page.goto(`${ORIGIN}/grandprix/`);
      await expect(page.getByRole('link', { name: 'Change my sign-up' })).toBeVisible();
      await expect(page.locator('.privacy')).toHaveCount(0);
      await expect(page.locator('.foot a')).toHaveText(['FAQs']);
      // Change with the link: rename racer 2, add a fourth.
      await page.goto(link);
      await expect(page.locator('#edit-banner')).toBeVisible();
      await expect(page).toHaveURL(`${ORIGIN}/grandprix/`);   // the secrets left the address bar
      await expect(page.locator('#r1-first')).toHaveValue('Quintessa');
      await expect(page.locator('.racer .car-tag')).toHaveText(['Car #1', 'Car #50', 'Car #100']);
      await expect(page.locator('#r2-league')).toHaveValue('adult-pay');
      await expect(page.locator('#done')).toBeHidden();
      await page.fill('#r1-first', 'Quinn');
      await page.click('#add');
      await page.fill('#r3-first', 'Marigold');
      await page.fill('#r3-last', 'Racewell');
      await page.selectOption('#r3-league', 'junior');
      await page.click('#submit');
      await expect(page.locator('#done-title')).toHaveText('Saved');
      await expect(page.locator('#cars li b')).toHaveText(['#1', '#50', '#100', '#2']);
      expect(w.sent.at(-1).message.subject).toBe('Your Grand Prix sign-up was changed');
      expect(pdfs(w.sent.at(-1))).toEqual([]);
      // The leaders' update job: the names again with the cars they are for (the Worker finds the new car and prints it).
      await expect.poll(() => w.jobSend?.cars).toEqual([1, 50, 100, 2]);
      expect(w.jobStart).toMatchObject({ kind: 'update', pages: 0 });
      expect(w.jobSend.at).toMatch(/^2027-/);   // the very change these names are for
      expect(w.jobSend.sibs).toBeUndefined();
      const after = await w.storage.get(`gp:s:${list[0].id}`);
      expect((await openAsLeaders(w.gpRing, list[0].id, after.leaders)).racers.map((r) => r.first)).toEqual(['Zebulon', 'Quinn', 'Pat', 'Marigold']);

      // Cancel: two taps.
      await page.goto(link);
      await expect(page.locator('#cancel')).toBeVisible();
      await page.click('#cancel');
      await expect(page.locator('#cancel')).toHaveText('Tap again to cancel');
      await page.click('#cancel');
      await expect(page.locator('#cancelled')).toBeVisible();
      await expect(page.locator('#cancelled p')).toHaveText('Your racers are off the list. If you change your mind, you can sign up again.');
      expect(await w.storage.get(`gp:s:${list[0].id}`)).toBeUndefined();
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });
  });
}

test.describe('Grand Prix with the service out of reach', () => {
  test.use({ ...PHONES['Pixel 7'], timezoneId: 'America/New_York' });

  /** One racer signed up, and the family's private link. */
  async function signedUp(page) {
    await page.goto(`${ORIGIN}/grandprix/`);
    await page.fill('#r0-first', 'Zebulon');
    await page.fill('#r0-last', 'Racewell');
    await page.selectOption('#r0-league', 'junior');
    await page.fill('#p-name', 'Pat Racewell');
    await page.fill('#p-email', 'pat.racewell@example.org');
    await page.click('#submit');
    await expect(page.locator('#done')).toBeVisible();
    const link = await page.locator('#link').inputValue();
    // As on another phone: nothing kept here.
    await page.evaluate(() => localStorage.clear());
    await page.goto('about:blank');
    return link;
  }

  test('a change link that cannot open says so, keeps the link for a reload, and Try again opens it', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    const link = await signedUp(page);
    w.down = true;
    await page.goto(link);
    await expect(page.locator('#closed-title')).toHaveText('We can’t open your sign-up right now');
    await expect(page.locator('#form')).toBeHidden();
    await expect(page).toHaveURL(link);   // back in the address bar only while it has not opened
    await noOverflow(page);
    // Still away: a reload is the family's own sign-up again, never a blank form.
    await page.reload();
    await expect(page.locator('#closed-title')).toHaveText('We can’t open your sign-up right now');
    w.down = false;
    await page.reload();
    await expect(page.locator('#r0-first')).toHaveValue('Zebulon');
    await expect(page).toHaveURL(`${ORIGIN}/grandprix/`);
    // And with the button.
    await page.goto('about:blank');
    w.down = true;
    await page.goto(link);
    await page.click('#try-again');
    await expect(page.locator('#try-again')).toBeEnabled();
    w.down = false;
    await page.click('#try-again');
    await expect(page.locator('#r0-first')).toHaveValue('Zebulon');
    await expect(page.locator('#closed')).toBeHidden();
    await expect(page).toHaveURL(`${ORIGIN}/grandprix/`);
    await expect(page.locator('.racer')).toHaveCount(1);
    expect(await page.evaluate(() => window.__csp)).toEqual([]);
  });

  test('a link that is no good is not tried again, and leaves the address bar', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    const link = await signedUp(page);
    // Cancelled since, from another phone.
    const [, id, token] = /#edit=([^.]+)\.([^.]+)\./.exec(link) || [];
    expect((await w.g.cancel(id, token, '203.0.113.7')).status).toBe(200);
    await page.goto(link);
    await expect(page.locator('#signup-lede')).toContainText('That link doesn’t open a sign-up.');
    await expect(page.locator('#try-again')).toBeHidden();
    await expect(page).toHaveURL(`${ORIGIN}/grandprix/`);
  });

  test('too many wrong links from this network: says so, keeps the link for a reload, and does not ask again by itself', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    const link = await signedUp(page);
    const [, id] = /#edit=([^.]+)\./.exec(link) || [];
    for (let i = 0; i < GP_WRONG_TOKEN_MAX; i += 1) await w.g.read(id, 'x'.repeat(43), '203.0.113.7');
    await page.goto(link);
    const lede = page.locator('#signup-lede');
    await expect(lede).toHaveText('Too many tries. Wait ten minutes, then open your link again.');
    await expect(page).toHaveURL(link);
    await page.reload();
    await expect(lede).toHaveText('Too many tries. Wait ten minutes, then open your link again.');
    await expect(page.locator('#form')).toBeHidden();
    const calls = w.calls;
    await page.waitForTimeout(3100);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(200);
    expect(w.calls).toBe(calls);
    // Ten minutes on, a reload opens it, and the link leaves the address bar.
    w.g.wrong.clear();
    await page.reload();
    await expect(page.locator('#r0-first')).toHaveValue('Zebulon');
    await expect(page).toHaveURL(`${ORIGIN}/grandprix/`);
  });

  test('the sign-up form comes up by itself once the phone is back online, and says it is on its way', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    w.down = true;
    await page.goto(`${ORIGIN}/grandprix/`);
    await expect(page.locator('#closed-title')).toHaveText('We can’t reach the sign-up right now');
    const calls = w.calls;
    // Back online straight away: it waits a little between its own tries.
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    expect(w.calls).toBe(calls);
    w.down = false;
    await page.waitForTimeout(3100);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('#form')).toBeVisible();
    await expect(page.locator('.racer')).toHaveCount(1);
    await expect(page.locator('#closed')).toBeHidden();
    // Settled: no more asking.
    const settled = w.calls;
    await page.waitForTimeout(3100);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(200);
    expect(w.calls).toBe(settled);
    expect(readFileSync(path.join(ROOT, 'site/grandprix/index.html'), 'utf8')).toContain('Getting the sign-up form…');
  });
});

test.describe('Grand Prix pages at 360 px', () => {
  test.use({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'America/New_York' });

  test('nothing overflows: the form with 40 racers, the closed page and the FAQ', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/`);
    await page.fill('#r0-first', 'Bartholomew-Alexander');
    await page.fill('#r0-last', 'Featherstonehaugh');
    await page.selectOption('#r0-league', 'senior');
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

  test('every email fits the phone, however many cars', async ({ page }) => {
    const season = gp.GP_SEASON_DEFAULT;
    const cars = [100, 101, 102, 103, 104, null].map((n) => ({ n, league: 'adult', fee: true }));
    for (const m of [gp.gpMail({ season, cars, build: true, link: `${ORIGIN}/grandprix/#edit=x` }), reminderMail({ season, cars }), raceReminderMail({ season, cars })]) {
      // At the phone's own width, as its mail app lays it out (a browser would zoom out to fit).
      await page.setContent(m.html.replace('<html>', '<html><head><meta name="viewport" content="width=device-width"></head>'));
      expect(await page.evaluate(() => window.innerWidth)).toBe(360);
      await noOverflow(page);
    }
  });

  test('racer 1’s Adult: the word sits in the middle and the button keeps its width when tapped', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/`);
    const toggle = page.locator('.adult-toggle');
    await expect(toggle).toBeVisible();
    const box = () => toggle.evaluate((b) => {
      const r = document.createRange();
      r.selectNodeContents(b);
      const [t, c] = [r.getBoundingClientRect(), b.getBoundingClientRect()];
      return { width: c.width, off: Math.abs((t.left - c.left) - (c.right - t.right)) };
    });
    const before = await box();
    expect(before.off).toBeLessThan(1);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).not.toHaveClass(/is-launch/);   // the tap's own squash is over
    expect(await box()).toEqual(before);
  });

  test('closed after the deadline: says so and points at the FAQs', async ({ page }) => {
    const w = await world({ now: Date.parse('2027-02-27T21:00:00Z') });
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/`);
    await expect(page.locator('#closed-title')).toHaveText('Sign-ups are closed');
    await expect(page.locator('#form')).toBeHidden();
    await expect(page.locator('#closed a[href="faq/"]')).toHaveText('FAQs');
    // Said once on the whole page (owner 2026-12-27: too wordy), not above the card and in it again.
    await expect(page.locator('#deadline')).toBeHidden();
    expect((await page.locator('body').innerText()).match(/closed?/gi)).toHaveLength(1);
    await expect(page.locator('#done')).toBeHidden();
    await expect(page.locator('.top-nav a')).toHaveText('FAQs');
    await expect(page.locator('.stored')).toHaveCount(0);
    await noOverflow(page);
  });

  test('after the deadline the phone that signed up still offers "Change my sign-up": a rename and a cancel', async ({ page }) => {
    const w = await world();
    let now = Date.parse('2027-01-10T15:00:00Z');
    w.g.now = () => now;
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/`);
    await page.fill('#r0-first', 'Zebulon');
    await page.fill('#r0-last', 'Racewell');
    await page.selectOption('#r0-league', 'junior');
    await page.fill('#p-name', 'Pat Racewell');
    await page.fill('#p-email', 'pat.racewell@example.org');
    await page.click('#submit');
    await expect(page.locator('#done')).toBeVisible();
    now = Date.parse('2027-03-01T15:00:00Z');
    await page.goto('about:blank');
    await page.goto(`${ORIGIN}/grandprix/`);
    await expect(page.locator('#closed-title')).toHaveText('Sign-ups are closed');
    await expect(page.locator('.stored')).toHaveText('You’re signed up.Change my sign-up');
    await noOverflow(page);
    await shot(page, 'closed-stored-360.png');
    await page.getByRole('link', { name: 'Change my sign-up' }).click();
    await expect(page.locator('#edit-banner')).toBeVisible();
    await shot(page, 'closed-change-360.png');
    await expect(page.locator('#add')).toBeHidden();
    await page.fill('#r0-first', 'Zeb');
    await page.click('#submit');
    await expect(page.locator('#done-title')).toHaveText('Saved');
    await page.click('#change');
    // At 360 px both of the bar's buttons show their whole words, the second tap's too.
    const whole = (sel) => page.locator(sel).evaluate((n) => {
      const r = document.createRange(); r.selectNodeContents(n);
      const words = r.getBoundingClientRect(); const box = n.getBoundingClientRect();
      return words.left >= box.left && words.right <= box.right && box.left >= 0 && box.right <= innerWidth;
    });
    for (const words of ['Cancel my sign-up', 'Tap again to cancel']) {
      await expect(page.locator('#cancel')).toHaveText(words);
      expect(await whole('#cancel'), words).toBe(true);
      expect(await whole('#submit'), words).toBe(true);
      if (words !== 'Cancel my sign-up') await shot(page, 'cancel-tap-360.png');
      await page.click('#cancel');
    }
    await expect(page.locator('#cancelled')).toBeVisible();
    await expect(page.locator('#again')).toBeHidden();   // they cannot now
  });

  test('sign-ups paused: the change view says so, and the cancelled card does not send them back', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    await page.goto(`${ORIGIN}/grandprix/`);
    await page.fill('#r0-first', 'Zebulon');
    await page.fill('#r0-last', 'Racewell');
    await page.selectOption('#r0-league', 'junior');
    await page.fill('#p-name', 'Pat Racewell');
    await page.fill('#p-email', 'pat.racewell@example.org');
    await page.click('#submit');
    await expect(page.locator('#done')).toBeVisible();
    w.g.seasonDoc.data.open = false;
    await page.click('#change');
    await expect(page.locator('#signup-lede')).toHaveText('Sign-ups are paused. You can change names or cancel, but not add a racer.');
    await page.click('#cancel');
    await page.click('#cancel');
    await expect(page.locator('#cancelled')).toBeVisible();
    await expect(page.locator('#again')).toBeHidden();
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
    // Each question once (owner: the jump list made them look listed twice): no jump list.
    await expect(page.locator('nav.jump, .jump a')).toHaveCount(0);
    for (const f of publishedFaq()) await expect(page.getByText(f.q, { exact: true })).toHaveCount(1);
    await expect(page.locator('#privacy')).toHaveCount(0);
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
    await expect(page.locator('#cost')).toContainText('Pay it at the check-in desk any Wednesday night before the race. We can’t take payments on family race day.');
    await expect(page.locator('#awards')).not.toHaveAttribute('open', '');
    // A link to another question on the same page opens it too (hashchange).
    await page.evaluate(() => { location.hash = '#awards'; });
    await expect(page.locator('#awards')).toHaveAttribute('open', '');
    await expect(page.locator('#awards')).toBeInViewport();
    await page.goto('about:blank');
    await page.goto(`${ORIGIN}/grandprix/faq/#kit`);
    await expect(page.locator('#kit')).toHaveAttribute('open', '');
    await expect(page.locator('#kit')).toContainText('Kids’ car kits are free.');
    await page.goto('about:blank');
    await page.goto(`${ORIGIN}/grandprix/faq/#help`);
    await expect(page.locator('#help')).toHaveAttribute('open', '');
    const weights = page.locator('#help a', { hasText: 'Car weights on Amazon' });
    await expect(weights).toHaveAttribute('href', 'https://www.amazon.com/dp/B0CB2YD5Y1');
    await expect(weights).toHaveAttribute('target', '_blank');
    await expect(weights).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(page.locator('#deadline [data-gp="closes"]')).toHaveText('Sat, Feb 27 at 4 PM');
    expect(await page.evaluate(() => window.__csp)).toEqual([]);
  });
});

// A lost answer (a weak signal while the email is on its way): the church has the sign-up, the phone says
// it could not reach the server, and the parent taps again. One sign-up, one set of car numbers.
test.describe('Grand Prix with a lost answer', () => {
  test.use({ ...PHONES['iPhone 14'], timezoneId: 'America/New_York' });

  const fill = async (page) => {
    await page.goto(`${ORIGIN}/grandprix/`);
    await page.fill('#r0-first', 'Zebulon');
    await page.fill('#r0-last', 'Racewell');
    await page.selectOption('#r0-league', 'junior');
    await page.fill('#p-name', 'Pat Racewell');
    await page.fill('#p-email', 'pat.racewell@example.org');
  };
  const loseOnce = (w) => { let n = 1; w.loseAnswer = (req) => req.method() === 'POST' && req.url().endsWith('/signups') && n-- > 0; };

  test('the next tap finds the saved sign-up: no second one, no second email, the leaders\' print job starts', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    await fill(page);
    loseOnce(w);
    await page.click('#submit');
    await expect(page.locator('#form-error')).toContainText('We couldn’t reach the church’s server.');
    await expect(page.locator('#submit')).toBeEnabled();
    await page.click('#submit');
    await expect(page.locator('#done-title')).toHaveText('You’re in!');
    await expect(page.locator('#cars li b')).toHaveText(['#1']);
    await expect(page.locator('#done-mail')).toHaveText('We emailed your car number and a link to make changes.');
    expect((await w.storage.get('gp:list:2027')).list).toHaveLength(1);
    expect(w.sent).toHaveLength(1);
    await expect.poll(() => (w.jobs || []).length).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__csp)).toEqual([]);
  });

  test('the form changed before the next tap: the same sign-up is brought up to date', async ({ page }) => {
    const w = await world();
    await serve(page, w);
    await fill(page);
    loseOnce(w);
    await page.click('#submit');
    await expect(page.locator('#form-error')).toContainText('We couldn’t reach');
    await page.fill('#r0-first', 'Zeb');
    await page.click('#add');
    await page.fill('#r1-first', 'Quintessa');
    await page.fill('#r1-last', 'Racewell');
    await page.selectOption('#r1-league', 'senior');
    await page.click('#submit');
    await expect(page.locator('#done-title')).toHaveText('You’re in!');
    await expect(page.locator('#cars li b')).toHaveText(['#1', '#50']);
    const { list } = await w.storage.get('gp:list:2027');
    expect(list).toHaveLength(1);
    const lead = await openAsLeaders(w.gpRing, list[0].id, (await w.storage.get(`gp:s:${list[0].id}`)).leaders);
    expect(lead.racers.map((r) => r.first)).toEqual(['Zeb', 'Quintessa']);
  });
});

// Brothers and sisters on file (docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md section 7): a whole typed
// name that is on the roster offers the others as masks; a tap adds one as a row that shows only
// the mask and league; the leaders open the full name; the family's email gets the confirmation.
for (const [phone, device] of Object.entries(PHONES)) {
  test.describe(`Grand Prix brothers and sisters on ${phone}`, () => {
    test.use({ ...device, timezoneId: 'America/New_York' });

    test('Sign up tapped too early: the count of fields to fix goes down, and away for a family on file', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      const line = page.locator('#form-error');
      await page.click('#submit');
      await expect(line).toHaveText('Check the 5 highlighted fields.');
      await page.fill('#r0-first', 'Madison');
      await expect(line).toHaveText('Check the 4 highlighted fields.');
      // The family is found: the league is filled in and the email box goes, still marked before.
      await page.fill('#r0-last', 'Stonebridge');
      await expect(page.locator('#sibs')).toBeVisible();
      await expect(page.locator('#p-email-field')).toBeHidden();
      await expect(line).toHaveText('Check the highlighted field.');
      await page.fill('#p-name', 'Sarah Stonebridge');
      await expect(line).toHaveText('');
      await expect(page.locator('#form [aria-invalid="true"]')).toHaveCount(0);
      // What the service says stays while the form is changed, until the next try.
      w.down = true;
      await page.click('#submit');
      await expect(line).not.toHaveText('', { timeout: 20_000 });
      const said = await line.textContent();
      await page.fill('#p-name', 'Sarah Stone');
      await expect(line).toHaveText(said);
    });

    test('a typed name on file offers its siblings as masks; a tap adds them; the family email gets the confirmation', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.fill('#r0-first', 'Maddie');   // a nickname finds Madison
      await page.fill('#r0-last', 'Stonebridge');
      // Never asked while a name is half typed.
      expect(w.lookups || 0).toBeLessThanOrEqual(1);
      await page.selectOption('#r0-league', 'junior');
      await expect(page.locator('#sibs')).toBeVisible();
      await expect(page.locator('#sibs-q')).toHaveText('More of the Stonebridge family?');
      await expect(page.locator('.sib-chip')).toHaveText(['+ J··· Stonebridge, Junior league', '+ O···r Stonebridge, Senior league']);
      // The family's email on file gets it: the contact email is hidden until asked for.
      await expect(page.locator('#p-email-field')).toBeHidden();
      // Said once, in the parent section.
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email dad···@··· and mad···@gmail.com.');
      expect(w.asked.map((a) => `${a.first} ${a.last}`)).toEqual(['Maddie Stonebridge']);
      const tag = phone === 'Pixel 7' ? 'pixel7' : 'iphone14';
      await page.locator('#sibs').scrollIntoViewIfNeeded();
      await shot(page, `chips-${tag}.png`);
      await page.locator('.sib-chip', { hasText: 'O···r' }).click();
      await expect(page.locator('.racer--sib .sib-name')).toHaveText(['O···r Stonebridge']);
      await expect(page.locator('.racer--sib input')).toHaveCount(0);   // the name is never editable
      await expect(page.locator('.racer--sib select')).toHaveValue('senior');   // the league is preselected, and can change
      await expect(page.locator('.sib-chip')).toHaveText(['+ J··· Stonebridge, Junior league']);
      await page.locator('.sib-chip').click();
      await expect(page.locator('#sibs')).toBeHidden();
      await expect(page.locator('.racer--sib')).toHaveCount(2);
      await page.locator('.racer--sib').first().scrollIntoViewIfNeeded();
      await shot(page, `sib-rows-${tag}.png`);
      // Remove one with its own button, add it back.
      await page.getByRole('button', { name: 'Remove J··· Stonebridge' }).click();
      await expect(page.locator('.sib-chip')).toHaveText(['+ J··· Stonebridge, Junior league']);
      await page.locator('.sib-chip').click();
      await page.fill('#p-name', 'Pat Stonebridge');
      // No typed email: the family's email on file gets it.
      await expect(page.locator('#submit')).toHaveText('Sign up 3 racers');
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      await expect(page.locator('#cars li span')).toHaveText(['Maddie, Junior league', 'O···r Stonebridge, Senior league', 'J··· Stonebridge, Junior league']);
      await expect(page.locator('#done-mail')).toHaveText('We emailed dad···@··· and mad···@gmail.com your car numbers and a link to make changes.');
      expect(w.sent.at(-1).message.attachments.filter((a) => a.contentType === 'application/pdf')).toEqual([]);
      expect(w.confirmed.picks).toHaveLength(2);
      // The stack for the church's printer: the cover and a sheet for all three, the two tapped ones by their picks
      // (owner 2026-12-27: "It looks like only one of their sheets generated and printed?").
      await expect.poll(() => w.jobSend, { timeout: 15000 }).toBeTruthy();
      expect(w.jobStart.pages).toBe(4);
      expect(w.jobSend.cars).toHaveLength(3);   // the cars the sheets were drawn for
      expect(w.jobSend.sibs).toEqual(w.confirmed.picks.map((pick, n) => ({ pick, i: n + 1 })));
      expect(w.jobSend.household).toBe(w.confirmed.household);
      expect(w.confirmed.skip).toBeUndefined();
      const mailTo = w.sent.at(-1).message.toRecipients.map((r) => r.emailAddress.address).sort();
      expect(mailTo).toEqual(['dad.stone@example-work.org', 'madstone@gmail.com']);
      // The family's own address: the children by full name (the one email that may carry them).
      expect(w.sent.at(-1).message.body.content).toMatch(/Signed up: Madison Stonebridge, (Oliver Stonebridge, Jo Stonebridge|Jo Stonebridge, Oliver Stonebridge)\./);
      await shot(page, `chips-finish-${tag}.png`);
      // The leaders open the full names; the stored values hold none of them.
      const list = (await w.storage.get('gp:list:2027')).list;
      expect(list[0].cars.map((c) => c.league)).toEqual(['junior', 'senior', 'junior']);
      const lead = await openAsLeaders(w.gpRing, list[0].id, (await w.storage.get(`gp:s:${list[0].id}`)).leaders);
      expect(lead.racers[0].first).toBe('Maddie');
      expect(await openSibling(w.gpRing, lead.racers[1].sib)).toMatchObject({ first: 'Oliver', last: 'Stonebridge' });
      const stored = JSON.stringify([...w.storage.map.entries()].filter(([k]) => k.startsWith('gp:')));
      for (const secret of ['Oliver', 'Madison', 'madstone']) expect(stored).not.toContain(secret);
      // Open the private link: the picked ones come back as their masks.
      // (From a fresh page: the finish screen still has the form's own rows, out of sight.)
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
      const own = await page.locator('#link').inputValue();
      await page.goto('about:blank');
      await page.goto(own);
      await expect(page.locator('#edit-banner')).toBeVisible();
      await expect(page.locator('.racer--sib .sib-name')).toHaveText(['O···r Stonebridge', 'J··· Stonebridge']);
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test('a family on file changes its sign-up without typing an email; the stack is told who was picked', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.fill('#r0-first', 'Madison');
      await page.fill('#r0-last', 'Stonebridge');
      await expect(page.locator('#sibs')).toBeVisible();
      await page.locator('.sib-chip', { hasText: 'O···r' }).click();
      await page.locator('#contacts .contact-chip', { hasText: 'S···h' }).click();
      await page.click('#submit');
      await expect(page.locator('#done-mail')).toHaveText('We emailed dad···@··· and mad···@gmail.com your car numbers and a link to make changes.');
      // No family gets a sheet of its own, so the leaders' stack has to hold the picked ones too: the
      // Worker names them from the pick, and hears which cars the browser drew.
      await expect.poll(() => (w.jobs || []).some((j) => j.endsWith('/send'))).toBe(true);
      const send = w.jobBodies.find((b) => b && b.key);
      expect(send.cars).toHaveLength(2);
      expect(send.sibs).toEqual([{ pick: w.confirmed.picks[0], i: 1 }]);
      expect(send.household).toBe(w.confirmed.household);
      expect(w.jobBodies[0].pages).toBe(3);   // the cover and two racers
      expect(JSON.stringify(w.jobBodies)).not.toMatch(/Madison|Stonebridge|Oliver/);
      const mails = w.sent.length;
      await page.click('#change');
      // No email to type: the page says who gets it, as the sign-up did (owner 2026-12-27: both parents).
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email dad···@··· and mad···@gmail.com.');
      await expect(page.locator('#p-email')).toBeHidden();
      await page.check('#build');
      await page.locator('#p-email-onfile').scrollIntoViewIfNeeded();
      await noOverflow(page);
      await shot(page, `onfile-change-${phone === 'Pixel 7' ? 'pixel7' : 'iphone14'}.png`);
      await page.click('#submit');
      await expect(page.locator('#done-title')).toHaveText('Saved');
      await shot(page, `onfile-saved-${phone === 'Pixel 7' ? 'pixel7' : 'iphone14'}.png`);
      await expect(page.locator('#done-mail')).toHaveText('We emailed dad···@··· and mad···@gmail.com your car numbers and a link to make changes.');
      await expect(page.locator('#linkbox')).toBeHidden();
      await expect(page.locator('#next li b')).toHaveText(['Car kit', 'Build day', 'Car check-in', 'Family race day']);
      const mailedTo = () => w.sent.slice(mails).map((m) => m.message.toRecipients.map((r) => r.emailAddress.address).sort());
      expect(mailedTo()).toEqual([['dad.stone@example-work.org', 'madstone@gmail.com']]);
      expect(w.sent.at(-1).message.subject).toBe('Your Grand Prix sign-up was changed');
      // Another address typed, wrong: said beside the field. Right: it gets one too, on its own.
      await page.click('#change');
      await page.click('#p-email-show');
      await expect(page.locator('#p-email')).toBeFocused();
      await expect(page.locator('#p-email-opt')).toBeVisible();   // "(optional)"
      await page.fill('#p-email', 'nope');
      await page.click('#submit');
      await expect(page.locator('#p-email-err')).toHaveText('That email doesn’t look right.');
      await page.fill('#p-email', 'sarah.new@example.org');
      await page.click('#submit');
      await expect(page.locator('#done-mail')).toHaveText('We emailed you, dad···@··· and mad···@gmail.com your car numbers and a link to make changes.');
      expect(mailedTo().slice(1)).toEqual([['dad.stone@example-work.org', 'madstone@gmail.com'], ['sarah.new@example.org']]);
      // The next change shows the address typed, and it can be taken out again.
      await page.click('#change');
      await expect(page.locator('#p-email')).toHaveValue('sarah.new@example.org');
      await expect(page.locator('#p-email-onfile')).toBeVisible();
      await page.fill('#p-email', '');
      await page.click('#submit');
      await expect(page.locator('#done-title')).toHaveText('Saved');
      await expect(page.locator('#done-mail')).toHaveText('We emailed dad···@··· and mad···@gmail.com your car numbers and a link to make changes.');
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });
  });
}

// The first name and three letters of the last are enough (owner 2026-12-11: "when I typed in
// Olivia Simpkins, without any other data entered in, it should have defaulted her to the senior
// League and suggested her brother. Honestly, after I typed in Olivia sim it should have done that").
const SIMPKINS = {
  header: ROSTER.header,
  rows: [
    ['911', '', 'Olivia', 'Simpkins', '5/5/2016', 'T&T', 'simpkinsfam@gmail.com', '', 'Pat Simpkins', ''],
    ['912', '', 'Noah', 'Simpkins', '5/5/2020', 'Cubbies', 'simpkinsfam@gmail.com', '', 'Pat Simpkins', ''],
  ],
};
for (const [phone, device] of Object.entries(PHONES)) {
  test.describe(`Grand Prix "Olivia Sim" on ${phone}`, () => {
    test.use({ ...device, timezoneId: 'America/New_York' });

    test('"Olivia" + "Sim" completes the last name, picks her league and offers her brother; nothing else typed', async ({ page }) => {
      const w = await world({ roster: SIMPKINS });
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.locator('#r0-first').pressSequentially('Olivia', { delay: 40 });
      await page.locator('#r0-last').pressSequentially('Sim', { delay: 40 });
      await expect(page.locator('#r0-last')).toHaveValue('Simpkins');
      await expect(page.locator('#r0-league')).toHaveValue('senior');
      await expect(page.locator('.sib-chip')).toHaveText(['+ N···h Simpkins, Junior league']);
      expect(w.asked.map((a) => `${a.first} ${a.last}`)).toEqual(['Olivia Sim']);
      const tag = phone === 'Pixel 7' ? 'pixel7' : 'iphone14';
      await shot(page, `olivia-sim-${tag}.png`);
      // Typing on over the completed letters keeps the match while it still fits...
      await page.keyboard.type('p');
      await expect(page.locator('#r0-last')).toHaveValue('Simpkins');
      await expect(page.locator('.sib-chip')).toHaveCount(1);
      // ...and a name that no longer fits drops it, and the league picked for her.
      await page.fill('#r0-last', 'Simms');
      await expect(page.locator('#sibs')).toBeHidden();
      await expect(page.locator('#r0-league')).toHaveValue('');
      // The league stays changeable: a match never overrides a league the parent picked.
      await page.selectOption('#r0-league', 'junior');
      await page.fill('#r0-last', 'Simpkins');
      await expect(page.locator('.sib-chip')).toHaveText(['+ N···h Simpkins, Junior league']);
      await expect(page.locator('#r0-league')).toHaveValue('junior');
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test('two children who fit "Olivia Sim" suggest nothing', async ({ page }) => {
      const w = await world({ roster: { header: SIMPKINS.header, rows: [...SIMPKINS.rows, ['913', '', 'Olivia', 'Simms', '5/5/2017', 'T&T', 'simms@gmail.com', '', '', '']] } });
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.locator('#r0-first').pressSequentially('Olivia', { delay: 40 });
      await page.locator('#r0-last').pressSequentially('Sim', { delay: 40 });
      await expect.poll(() => w.lookups || 0).toBe(1);
      await page.waitForTimeout(800);
      await expect(page.locator('#sibs')).toBeHidden();
      await expect(page.locator('#r0-last')).toHaveValue('Sim');
      await expect(page.locator('#r0-league')).toHaveValue('');
    });
  });
}

// The sticky bar never covers what a parent scrolls to (owner's review 2026-12-11).
for (const [name, device] of [['360x740', { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ...Object.entries(PHONES)]) {
  test.describe(`Grand Prix sticky bar at ${name}`, () => {
    test.use({ ...device, timezoneId: 'America/New_York' });

    test('"Add a racer" and the last controls are tappable, never under the bar; Remove sits in the racer header', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.click('#add');
      await page.selectOption('#r1-league', 'adult-pay');
      const open = async (sel) => {
        const el = page.locator(sel).last();
        await el.scrollIntoViewIfNeeded();
        await page.waitForTimeout(150);
        const ok = await el.evaluate((n) => {
          const r = n.getClientRects()[0];   // a link that wraps: its first line
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return Boolean(hit && (hit === n || n.contains(hit)));
        });
        expect(ok, `${sel} is not covered`).toBe(true);
      };
      for (const sel of ['#add', '#add-parent', '#build']) await open(sel);
      // Remove is on the same line as "Racer 2", at the right.
      const title = await page.locator('.racer').nth(1).locator('.racer-title').boundingBox();
      const remove = await page.locator('.racer').nth(1).locator('.racer-remove').boundingBox();
      expect(Math.abs((remove.y + remove.height / 2) - (title.y + title.height / 2))).toBeLessThan(8);
      expect(remove.x).toBeGreaterThan(title.x + title.width);
    });
  });
}

// A parent to race, and racer 1's Adult switch (owner 2026-12-11).
for (const [phone, device] of Object.entries(PHONES)) {
  test.describe(`Grand Prix grown-ups on ${phone}`, () => {
    test.use({ ...device, timezoneId: 'America/New_York' });

    test('"Add an adult" offers the family\'s parents masked, or someone else; a picked parent is the $5 Adult League', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.fill('#r0-first', 'Madison');
      await page.fill('#r0-last', 'Stonebridge');
      await page.selectOption('#r0-league', 'junior');
      await expect(page.locator('#sibs')).toBeVisible();
      await page.click('#add-parent');
      await expect(page.locator('#parents .sib-chip')).toHaveText(['+ S···h Stonebridge', '+ D···l Stonebridge', 'Someone else']);
      const tag = phone === 'Pixel 7' ? 'pixel7' : 'iphone14';
      await page.locator('#parents').scrollIntoViewIfNeeded();
      await shot(page, `parent-chooser-${tag}.png`);
      await page.locator('#parents .sib-chip', { hasText: 'S···h' }).click();
      const row = page.locator('.racer--sib', { hasText: 'S···h Stonebridge' });
      await expect(row.locator('select')).toHaveValue('adult-pay');
      await expect(page.locator('#fee-total')).toHaveText('Adults are $5. Pay at the check-in desk on a Wednesday before family race day.');
      await expect(row).not.toContainText('@');   // the address is said once, in the parent section
      // Someone else: a typed racer like any other.
      await page.click('#add-parent');
      await expect(page.locator('#parents .sib-chip')).toHaveText(['+ D···l Stonebridge', 'Someone else']);
      await page.locator('#parents .sib-chip', { hasText: 'Someone else' }).click();
      await expect(page.locator('#r2-first')).toBeFocused();
      await page.fill('#r2-first', 'Grandpa');
      await page.fill('#r2-last', 'Stonebridge');
      await page.selectOption('#r2-league', 'adult-pay');
      await expect(page.locator('#fee-total')).toHaveText('2 adults: $10. Pay at the check-in desk on a Wednesday before family race day.');
      // The email on file gets it: the contact email is hidden and optional.
      await expect(page.locator('#p-email-field')).toBeHidden();
      await expect(page.locator('#p-email-onfile')).toBeVisible();
      await page.fill('#p-name', 'Sarah Stonebridge');
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      await expect(page.locator('#cars li span')).toHaveText(['Madison, Junior league', 'S···h Stonebridge, Adult league', 'Grandpa, Adult league']);
      await expect(page.locator('#done-fee')).toHaveText('2 adults: $10. Pay at the check-in desk on a Wednesday before family race day.');
      await expect(page.locator('#cars li b')).toHaveText(['#1', '#100', '#101']);
      await shot(page, `parent-finish-${tag}.png`);
      const list = (await w.storage.get('gp:list:2027')).list;
      expect(list[0].cars).toEqual([{ n: 1, league: 'junior', fee: false }, { n: 100, league: 'adult', fee: true }, { n: 101, league: 'adult', fee: true }]);
      const lead = await openAsLeaders(w.gpRing, list[0].id, (await w.storage.get(`gp:s:${list[0].id}`)).leaders);
      expect(await openSibling(w.gpRing, lead.racers[1].sib)).toEqual({ first: 'Sarah', last: 'Stonebridge', age: null });
      expect(w.sent.at(-1).message.body.content).not.toContain('Signed up:');   // Grandpa was typed: every racer by name or nobody
      const stored = JSON.stringify([...w.storage.map.entries()].filter(([k]) => k.startsWith('gp:')));
      for (const secret of ['Sarah', 'Daniel', 'Grandpa']) expect(stored).not.toContain(secret);
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test('racer 1\'s Adult switch: the $5 Adult League, no dropdown, and no child lookup for that name', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.click('.racer .adult-toggle');
      await expect(page.locator('.racer .adult-toggle')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#r0-league')).toBeHidden();
      await page.fill('#r0-first', 'Madison');
      await page.fill('#r0-last', 'Stonebridge');
      await page.locator('#r0-first').focus();
      await page.waitForTimeout(1200);
      // Asked only among the grown-ups on file (Madison is a child: nothing).
      expect((w.asked || []).every((a) => a.adult === true)).toBe(true);
      await expect(page.locator('#sibs')).toBeHidden();
      await expect(page.locator('#fee-total')).toBeVisible();
      // Off again: the dropdown is back and the name is looked up.
      await page.click('.racer .adult-toggle');
      await expect(page.locator('#r0-league')).toBeVisible();
      await expect(page.locator('#sibs')).toBeVisible();
      // On once more: the suggestions from that name go away.
      await page.click('.racer .adult-toggle');
      await expect(page.locator('#sibs')).toBeHidden();
      // Only racer 1 has the switch.
      await page.click('#add');
      await expect(page.locator('.racer').nth(1).locator('.adult-toggle')).toBeHidden();
    });
  });
}

// The parent or guardian section (owner 2026-12-11): an adult racer's name fills it (never over
// what was typed), only grown-ups racing grays it out, an adult's name on file gets the
// confirmation at their own address (masked on the page), and a matched family's parents are
// one-tap choices with "Someone else" beside them.
for (const [phone, device] of Object.entries(PHONES)) {
  test.describe(`Grand Prix parent section on ${phone}`, () => {
    test.use({ ...device, timezoneId: 'America/New_York' });

    test('an adult racer fills the parent name; only adults grays it out; a kid makes it editable; typing is never filled over', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.click('.racer .adult-toggle');
      await page.fill('#r0-first', 'Pat');
      await page.fill('#r0-last', 'Racerton');
      await expect(page.locator('#p-name')).toHaveValue('Pat Racerton');
      await expect(page.locator('#p-name')).toBeDisabled();
      // A miss among the grown-ups on file shows nothing: the email is still asked for.
      await page.waitForTimeout(1200);
      await expect(page.locator('#p-email-onfile')).toBeHidden();
      await expect(page.locator('#p-email-field')).toBeVisible();
      // A child racing too: the name stays, and can be changed.
      await page.click('#add');
      await page.fill('#r1-first', 'Kiddo');
      await page.fill('#r1-last', 'Racerton');
      await expect(page.locator('#p-name')).toBeEnabled();
      await expect(page.locator('#p-name')).toHaveValue('Pat Racerton');
      // Typed by the parent: never filled over.
      await page.fill('#p-name', 'Robin Racerton');
      await page.fill('#r0-first', 'Patricia');
      await expect(page.locator('#p-name')).toHaveValue('Robin Racerton');
      // The Adults 19 and up league fills it as well, on a fresh form.
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.fill('#r0-first', 'Lee');
      await page.fill('#r0-last', 'Grownup');
      await page.selectOption('#r0-league', 'adult-pay');
      await expect(page.locator('#p-name')).toHaveValue('Lee Grownup');
      await expect(page.locator('#p-name')).toBeDisabled();
    });

    test('an adult whose name is a parent on file: the masked address, the email optional, the confirmation to that address', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.click('.racer .adult-toggle');
      await page.fill('#r0-first', 'Sarah');
      await page.fill('#r0-last', 'Stonebridge');
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email mad···@gmail.com.');
      await expect(page.locator('#p-email-field')).toBeHidden();
      await expect(page.locator('#sibs')).toBeHidden();   // a parent's name never shows the children
      // No family box on screen: "Not my family" is still there, once.
      await expect(page.locator('[data-not-mine]:visible')).toHaveCount(1);
      await expect(page.locator('#not-mine-alone')).toBeVisible();
      expect(w.asked.at(-1)).toMatchObject({ first: 'Sarah', last: 'Stonebridge', adult: true });
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      expect(w.confirmed.household).toBeTruthy();
      const m = w.sent.at(-1).message;
      expect(m.toRecipients).toEqual([{ emailAddress: { address: 'madstone@gmail.com' } }]);
      expect(m.body.content).toContain('Signed up: Sarah Stonebridge.');
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test('a parent racing, typed first, then a child: the child\'s family takes over and both parents get the confirmation', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.click('.racer .adult-toggle');
      await page.fill('#r0-first', 'Sarah');
      await page.fill('#r0-last', 'Stonebridge');
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email mad···@gmail.com.');
      await page.click('#add');
      await page.fill('#r1-first', 'Madison');
      await page.fill('#r1-last', 'Stonebridge');
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email dad···@··· and mad···@gmail.com.');
      await expect(page.locator('#sibs-row .sib-chip')).toHaveCount(2);
      await expect(page.locator('#r1-league')).toHaveValue('junior');
      await expect(page.locator('#p-name')).toHaveValue('Sarah Stonebridge');
      await expect(page.locator('[data-not-mine]:visible')).toHaveCount(1);
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      const m = w.sent.at(-1).message;
      expect(m.toRecipients.map((x) => x.emailAddress.address).sort()).toEqual(['dad.stone@example-work.org', 'madstone@gmail.com']);
      expect(m.body.content).not.toContain('Signed up:');   // Sarah was typed, so not every racer's name is known here
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test('a parent racing with another family\'s child keeps their own email; their own child after that brings both parents', async ({ page }) => {
      const w = await world({ roster: { ...ROSTER, rows: [...ROSTER.rows, ['904', '', 'Rowena', 'Fernwick', '3/3/2018', 'Sparks', 'fern@gmail.com', '', 'Ida Fernwick', '']] } });
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.click('.racer .adult-toggle');
      await page.fill('#r0-first', 'Sarah');
      await page.fill('#r0-last', 'Stonebridge');
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email mad···@gmail.com.');
      await page.click('#add');
      await page.fill('#r1-first', 'Rowena');
      const asked = page.waitForResponse((r) => r.url().endsWith('/v1/grandprix/lookup') && /Rowena/.test(r.request().postData() || ''));
      await page.fill('#r1-last', 'Fernwick');
      await asked;
      await page.selectOption('#r1-league', 'junior');
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email mad···@gmail.com.');
      await page.click('#add');
      await page.fill('#r2-first', 'Madison');
      await page.fill('#r2-last', 'Stonebridge');
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email dad···@··· and mad···@gmail.com.');
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      expect(w.sent.at(-1).message.toRecipients.map((x) => x.emailAddress.address).sort()).toEqual(['dad.stone@example-work.org', 'madstone@gmail.com']);
    });

    test('a matched family\'s parents are one-tap choices for the parent section; Someone else types a name', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.fill('#r0-first', 'Madison');
      await page.fill('#r0-last', 'Stonebridge');
      await page.selectOption('#r0-league', 'junior');
      await expect(page.locator('#contacts .contact-chip')).toHaveText(['S···h Stonebridge', 'D···l Stonebridge', 'Someone else']);
      await page.locator('#contacts .contact-chip', { hasText: 'Someone else' }).click();
      await expect(page.locator('#p-name')).toBeFocused();
      await expect(page.locator('#p-name')).toBeEnabled();
      await page.locator('#contacts .contact-chip', { hasText: 'D···l' }).click();
      // The picked chip says who: no name box under it.
      await expect(page.locator('#p-name')).toHaveValue('D···l Stonebridge');
      await expect(page.locator('#p-name')).toBeHidden();
      await expect(page.locator('#p-email-onfile-words')).toHaveText('We’ll email dad···@··· and mad···@gmail.com.');
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      expect(w.confirmed.contact).toBeTruthy();
      // Both parents on file get it, whoever was picked (owner 2026-12-27).
      const to = w.sent.at(-1).message.toRecipients.map((r) => r.emailAddress.address);
      expect(to).toContain('dad.stone@example-work.org');
      expect(to).toHaveLength(2);
      const list = (await w.storage.get('gp:list:2027')).list;
      const lead = await openAsLeaders(w.gpRing, list[0].id, (await w.storage.get(`gp:s:${list[0].id}`)).leaders);
      expect(lead.parent.name).toBe('D···l Stonebridge');
      expect(await openSibling(w.gpRing, lead.parent.sib)).toEqual({ first: 'Daniel', last: 'Stonebridge', age: null });
      const stored = JSON.stringify([...w.storage.map.entries()].filter(([k]) => k.startsWith('gp:')));
      expect(stored).not.toContain('Daniel');
    });
  });
}

// "Not my family" (owner 2026-12-12): under the family's chips and the parent choices. The
// suggestions and the masked email go with the household token, chip-added racers after one
// question, the typed email is needed again; the same name is not asked again, a changed one is.
for (const [phone, device] of Object.entries(PHONES)) {
  test.describe(`Grand Prix "Not my family" on ${phone}`, () => {
    test.use({ ...device, timezoneId: 'America/New_York' });

    test('drops the suggestions, the household and the chip-added racers after one question; the typed email gets the confirmation', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.fill('#r0-first', 'Madison');
      await page.fill('#r0-last', 'Stonebridge');
      await page.selectOption('#r0-league', 'junior');
      await expect(page.locator('#sibs')).toBeVisible();
      await expect(page.locator('#sibs [data-not-mine]')).toHaveText('Not my family');
      // Once on screen, however many family boxes show (owner 2026-12-27: "too wordy").
      await expect(page.locator('#contacts')).toBeVisible();
      await expect(page.locator('[data-not-mine]:visible')).toHaveCount(1);
      await page.locator('.sib-chip', { hasText: 'O···r' }).click();
      await page.click('#add-parent');
      await page.locator('#parents .sib-chip', { hasText: 'S···h' }).click();
      await expect(page.locator('.racer--sib')).toHaveCount(2);
      await expect(page.locator('#p-email-field')).toBeHidden();
      const tag = phone === 'Pixel 7' ? 'pixel7' : 'iphone14';
      await page.locator('#sibs').scrollIntoViewIfNeeded();
      await shot(page, `not-mine-${tag}.png`);
      // No: everything stays.
      const questions = [];
      page.once('dialog', (d) => { questions.push(d.message()); d.dismiss(); });
      await page.locator('#sibs [data-not-mine]').click();
      await expect.poll(() => questions).toEqual(['Remove the 2 racers added from these suggestions?']);
      await expect(page.locator('.racer--sib')).toHaveCount(2);
      await expect(page.locator('#sibs')).toBeVisible();
      // Yes: the chips, the masked email, the parent choices and the two racers go.
      page.once('dialog', (d) => { questions.push(d.message()); d.accept(); });
      await page.locator('#sibs [data-not-mine]').click();
      await expect(page.locator('.racer--sib')).toHaveCount(0);
      await expect(page.locator('#sibs')).toBeHidden();
      await expect(page.locator('#contacts')).toBeHidden();
      await expect(page.locator('#p-email-onfile')).toBeHidden();
      await expect(page.locator('#p-email-field')).toBeVisible();
      await expect(page.locator('#p-email')).toHaveAttribute('required', '');
      await expect(page.locator('#r0-last')).toBeFocused();
      expect(questions).toHaveLength(2);
      // The same name is not asked again.
      const lookups = w.lookups;
      await page.locator('#r0-first').focus();
      await page.locator('#r0-last').focus();
      await page.waitForTimeout(2600);
      expect(w.lookups).toBe(lookups);
      await expect(page.locator('#sibs')).toBeHidden();
      await page.fill('#p-name', 'Pat Parent');
      await page.fill('#p-email', 'typed.parent@example.org');
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
      await expect(page.locator('#cars li span')).toHaveText(['Madison, Junior league']);
      expect(w.confirmed).toBeUndefined();   // no household token was sent
      expect(w.sent.at(-1).message.toRecipients).toEqual([{ emailAddress: { address: 'typed.parent@example.org' } }]);
      expect(w.sent.at(-1).message.body.content).not.toContain('Signed up:');
      const list = (await w.storage.get('gp:list:2027')).list;
      expect(list[0].cars.map((c) => c.league)).toEqual(['junior']);
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test('no chip-added racers: no question; the parent choices have it too; a changed name is asked about again', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.fill('#r0-first', 'Madison');
      await page.fill('#r0-last', 'Stonebridge');
      await page.selectOption('#r0-league', 'junior');
      await expect(page.locator('#contacts .contact-chip')).toHaveText(['S···h Stonebridge', 'D···l Stonebridge', 'Someone else']);
      await page.locator('#contacts .contact-chip', { hasText: 'D···l' }).click();
      await expect(page.locator('#p-name')).toBeHidden();
      // The brothers and sisters all added: the link moves to the parent choices. One is taken off again.
      await page.locator('.sib-chip', { hasText: 'O···r' }).click();
      await page.locator('.sib-chip', { hasText: 'J···' }).click();
      await expect(page.locator('#sibs')).toBeHidden();
      await expect(page.locator('#contacts [data-not-mine]')).toBeVisible();
      await expect(page.locator('[data-not-mine]:visible')).toHaveCount(1);
      for (const n of ['O···r', 'J···']) await page.getByRole('button', { name: `Remove ${n} Stonebridge` }).click();
      let asked = 0;
      page.on('dialog', (d) => { asked += 1; d.accept(); });
      await page.locator('[data-not-mine]:visible').click();
      await expect(page.locator('#contacts')).toBeHidden();
      await expect(page.locator('#sibs')).toBeHidden();
      await expect(page.locator('#p-name')).toBeEnabled();
      await expect(page.locator('#p-name')).toHaveValue('');   // the family's mask goes too
      await expect(page.locator('#p-email')).toHaveAttribute('required', '');
      expect(asked).toBe(0);
      // A different name: looked up again (Maddie is Madison's nickname), and offered again.
      const before = w.lookups;
      await page.fill('#r0-first', 'Maddie');
      await page.locator('#r0-last').focus();
      await expect(page.locator('#sibs')).toBeVisible({ timeout: 6000 });
      expect(w.lookups).toBe(before + 1);
      expect(w.asked.at(-1)).toMatchObject({ first: 'Maddie', last: 'Stonebridge' });
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });
  });
}

// After signing up (owner 2026-12-27: "way too much text", and "it directs people to print off their
// PDFs that we are going to realistically hand them since it's going to the printer"): one short
// screen, nothing to print, one calendar file, a change right here; the leaders' print job still starts.
for (const [phone, device] of Object.entries(PHONES)) {
  test.describe(`Grand Prix after signing up on ${phone}`, () => {
    test.use({ ...device, timezoneId: 'America/New_York', acceptDownloads: true });

    async function signUp(page) {
      await page.goto(`${ORIGIN}/grandprix/`);
      await page.fill('#r0-first', 'Zebulon');
      await page.fill('#r0-last', 'Racewell');
      await page.selectOption('#r0-league', 'junior');
      await page.fill('#p-name', 'Pat Racewell');
      await page.fill('#p-email', 'pat.racewell@example.org');
      await page.click('#submit');
      await expect(page.locator('#done')).toBeVisible();
    }

    test('three things to tap, nothing to print; the leaders\' print job starts by itself', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await signUp(page);
      await expect(page.locator('#done button:visible, #done a:visible')).toHaveText(['Add to my calendar', 'Change my sign-up', 'Rules and questions']);
      expect(await page.locator('#done').innerText()).not.toMatch(/race sheet|print|download|PDF/i);
      await expect(page.locator('#done-mail')).toHaveText('We emailed your car number and a link to make changes.');
      await expect(page.locator('#next li b')).toHaveText(['Car kit', 'Car check-in', 'Family race day']);   // build day only when ticked
      await expect(page.locator('#done-fee')).toBeHidden();
      for (const el of await page.locator('#done button:visible, #done a:visible').all()) expect(Math.round((await el.boundingBox()).height)).toBeGreaterThanOrEqual(44);
      // The FAQ opens beside this screen: the leaders' sheets may still be on their way from here.
      await expect(page.locator('#done a[href="faq/"]')).toHaveAttribute('target', '_blank');
      // Waited for to its last call.
      await expect.poll(() => (w.jobs || []).some((j) => j.endsWith('/send')), { timeout: 20_000 }).toBe(true);
      expect(w.jobs[0]).toMatch(/^POST \/v1\/grandprix\/jobs/);
      expect(w.mailed).toBeUndefined();   // no second email with sheets
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#calendar')]);
      expect(d.suggestedFilename()).toBe('grand-prix-2027.ics');
      const ics = readFileSync(await d.path(), 'utf8');
      expect((ics.match(/BEGIN:VEVENT/g) || []).length).toBe(2);   // car check-in and family race day
      expect(ics).not.toMatch(/Zebulon|Racewell|#edit=/);
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test('"Change my sign-up" opens it here, the link never in the address bar; "Forget it on this phone" forgets it', async ({ page }) => {
      const w = await world();
      await serve(page, w);
      await signUp(page);
      await page.click('#change');
      await expect(page.locator('#edit-banner h2')).toHaveText('Change your sign-up');
      await expect(page.locator('#done')).toBeHidden();
      await expect(page).toHaveURL(`${ORIGIN}/grandprix/`);
      await expect(page.locator('#r0-first')).toHaveValue('Zebulon');
      await expect(page.locator('.racer')).toHaveCount(1);
      await page.fill('#r0-first', 'Zeb');
      await page.click('#submit');
      await expect(page.locator('#done-title')).toHaveText('Saved');
      await expect(page.locator('#cars li span')).toHaveText(['Zeb, Junior league']);
      await page.click('#change');
      await page.click('#forget-edit');
      await expect.poll(() => page.evaluate(() => Object.keys(localStorage))).toEqual([]);
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test('no email went out: says so and shows the private link to save', async ({ page }) => {
      const w = await world();
      w.g.mail = () => ({ configured: () => false });
      await serve(page, w);
      await signUp(page);
      await expect(page.locator('#done-mail')).toHaveText('We couldn’t send your email. Save this link to make changes.');
      await expect(page.locator('#linkbox')).toBeVisible();
      await expect(page.locator('#link')).toHaveValue(/^https:\/\/gp\.test\/grandprix\/#edit=/);
      await expect(page.locator('#copy')).toBeVisible();
      await noOverflow(page);
      // A sign-up made with an email still needs one to change it.
      await page.click('#change');
      await page.fill('#p-email', '');
      await page.click('#submit');
      await expect(page.locator('#p-email-err')).toHaveText('Type your email.');
    });
  });
}
