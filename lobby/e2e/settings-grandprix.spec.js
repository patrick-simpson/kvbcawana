import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import { GP_SEASON_DEFAULT } from '../../shared/grandPrix.js';
import { createGrandPrixKey, newSignupSecrets, sealForLeaders } from '../../shared/grandPrixCrypto.js';

// The settings page's Grand Prix card (History; docs/GRAND-PRIX-SIGNUP.md) on a phone, against a
// stand-in Worker holding SAMPLE sign-ups sealed to a real Grand Prix key: the counts and the
// adults total without the passphrase, then the list opened in the browser with it.
// GP_SHOTS names a folder for a screenshot (deviceScaleFactor 2).

const SYNC = 'https://sync.test';
const SESSION = 'v1.1.1790839331729.oWr6n92IJW5ldPGmtiyjPHAZpca-QGToNlKGXlKI6vc';
const PASS = 'kennebec river';
const SAMPLE = [
  { racers: [{ first: 'Sample', last: 'Racer', league: 'junior', pays: false }, { first: 'Example', last: 'Racer', league: 'senior', pays: false }, { first: 'Pat', last: 'Sample', league: 'adult', pays: true }], parent: { name: 'Pat Sample', phone: '(207) 555-0100', email: 'pat@example.org' }, build: true },
  { racers: [{ first: 'Demo', last: 'Driver', league: 'junior', pays: false }, { first: 'Dana', last: 'Driver', league: 'adult', pays: false }], parent: { name: 'Jo Demo', phone: '(207) 555-0101', email: 'jo@example.org' }, build: false },
  { racers: [{ first: 'Test', last: 'Pilot', league: 'senior', pays: false }], parent: { name: 'Lee Test', phone: '(207) 555-0102', email: 'lee@example.org' }, build: true },
];

test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

test('the Grand Prix card: counts, adults interested, the list opened with the passphrase', async ({ page }) => {
  const history = await createHistoryKey(PASS);
  const ring = await keyRing(await unwrapPrivateKey(history.wrapped, PASS, history.pub), history.pub);
  const key = await createGrandPrixKey(history.pub, ring);
  const signups = [];
  for (const s of SAMPLE) {
    const { id } = newSignupSecrets();
    const next = { junior: 1, senior: 50, adult: 100 };
    const cars = s.racers.map((r) => ({ n: next[r.league]++, league: r.league, fee: r.pays }));
    signups.push({ id, cars, build: s.build, at: '2027-01-12T15:00:00.000Z', changedAt: '2027-01-12T15:00:00.000Z', leaders: await sealForLeaders(key.pub, id, { v: 1, ...s }) });
  }
  const admin = {
    season: GP_SEASON_DEFAULT, open: true, rev: 1, state: { open: true, why: '' }, key: { pub: key.pub, kid: key.kid, sealed: key.sealed },
    mail: { ready: true, from: 'awana@kvbchurch.org' },
    counts: { signups: 3, racers: 6, junior: 2, senior: 2, adult: 2, adults: 1, build: 2, cancelled: 0 }, next: 7,
    purgeAt: '2027-05-20T04:00:00.000Z', signups,
  };
  await page.addInitScript((s) => localStorage.setItem('awanaSyncSession.v1', s), SESSION);
  await page.route(/open-meteo|twotimtwo|kvbchurch\.org/, (route) => route.abort());
  // The race sheet files, as the site serves them at /grandprix/sheet/.
  const SHEET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site/grandprix/sheet');
  await page.route('**/grandprix/sheet/*', (route) => route.fulfill({ body: readFileSync(path.join(SHEET, path.basename(new URL(route.request().url()).pathname))), contentType: route.request().url().endsWith('.js') ? 'text/javascript' : 'font/ttf' }));
  await page.route('**/shared/sync.json', (route) => route.fulfill({ json: { url: SYNC } }));
  await page.routeWebSocket(/sync\.test/, () => {});
  await page.route(`${SYNC}/**`, async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/v1/state') return route.fulfill({ json: { settings: null, slides: null, template: null, journey: null, calendar: null, kid: 'abcd1234' } });
    if (p === '/v1/screens') return route.fulfill({ json: { screens: [], max: 40 } });
    if (p === '/v1/history/nights' || p === '/v1/history/summary') return route.fulfill({ json: [] });
    if (p === '/v1/history/key') return route.fulfill({ json: { pub: history.pub, kid: history.kid, wrapped: history.wrapped, prev: null } });
    if (p === '/v1/grandprix/admin') return route.fulfill({ json: admin });
    // The first family's stack held two of its three racers; the second's came whole; the third's never came.
    if (p === '/v1/grandprix/jobs/status') return route.fulfill({ json: { ready: true, sheets: {}, signups: {
      [signups[0].id]: { print: 'sent', drive: 'saved', cars: [1, 50], printedAt: Date.parse('2027-01-12T15:00:20Z') },
      [signups[1].id]: { print: 'sent', drive: 'saved', cars: [1, 100], printedAt: Date.parse('2027-01-12T15:00:20Z') } } } });
    return route.fulfill({ status: 404, json: { error: 'Not found.' } });
  });

  await page.goto('/settings.html?lowPower=1');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('button', { name: /History/ }).or(dialog.getByRole('tab', { name: 'History' })).first().click();
  const card = dialog.locator('.panel-card', { has: page.getByRole('heading', { name: 'Grand Prix' }) });
  await expect(card.getByText(/^Adults interested: 1\./)).toBeVisible();
  await expect(card.getByText(/^Open\. Sign-ups close Sat, Feb 27 at 4 PM\./)).toBeVisible();
  await card.locator('#gp-pass').fill(PASS);
  await card.getByRole('button', { name: 'Open the names' }).click();
  await expect(card.getByRole('cell', { name: 'Sample Racer' })).toBeVisible({ timeout: 20000 });
  await expect(card.getByRole('cell', { name: 'Test Pilot' })).toBeVisible();
  // Which race sheets never printed: the church hands them out, so a leader has to see one missing.
  await expect(card.locator('.gp-print-list li')).toHaveText(['#1, #50, #100, #100 not printed yet, Saved to Drive ✓', '#1, #100, Printed ✓, Saved to Drive ✓', '#50, Not printed yet']);
  await expect(card.getByText('A racer added or changed later doesn’t print by itself. Tick them below.')).toBeVisible();
  // Race sheets for every racer, made in this browser.
  const dl = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Race sheets (PDF)' }).click();
  const pdf = readFileSync(await (await dl).path());
  const PDFLib = createRequire(import.meta.url)(path.join(SHEET, 'pdf-lib.min.js'));
  expect((await PDFLib.PDFDocument.load(pdf)).getPageCount()).toBe(6);
  if (process.env.GP_SHOTS) {
    mkdirSync(process.env.GP_SHOTS, { recursive: true });
    await card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(process.env.GP_SHOTS, 'leaders-card-pixel7.png') });
    await card.locator('.gp-prints').screenshot({ path: path.join(process.env.GP_SHOTS, 'leaders-prints-pixel7.png') });
  }
});
