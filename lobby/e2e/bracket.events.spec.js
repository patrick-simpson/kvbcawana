import { expect, test } from '@playwright/test';
import { SYNC_BASE, liveChannel } from './liveChannel.js';
import { Scoreboard } from '../../worker/src/scoreboard.js';

// Game brackets end to end (owner 2026-12-02: "live game brackets"; routes.md 10.17): a
// leader's phone (scoreboard.html, the Bracket mode) and the game time projector
// (countdown.html), both on ONE stand-in Worker that is the real Worker module
// (worker/src/scoreboard.js) over memory storage; its doorbell rings reach the projector
// on its live channel, as the Worker's broadcast does. Phone taps -> the tree on the wall.
//
// BRACKET_SHOTS=<dir> saves the review screenshots (phone 390x844, projector 1920x1080).
// Never any sound on this machine: Chromium runs muted.

test.use({ launchOptions: { args: ['--mute-audio'] } });

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.BRACKET_SHOTS || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
/** The champion's winner screen: the film or the flat one. */
const WINNER = '.pj-film, .pj-finale';

function worker() {
  const store = new Map();
  const rings = [];
  const core = new Scoreboard({
    storage: { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, structuredClone(v)); } },
    now: () => Date.now(),
    ring: (payload) => { for (const fn of rings) fn(structuredClone(payload)); },
  });
  const routes = {
    'GET /v1/scoreboard': () => core.state(),
    'POST /v1/scoreboard/club': (b) => core.club(b),
    'POST /v1/scoreboard/point': (b) => core.point(b),
    'POST /v1/scoreboard/end': () => core.end(),
    'POST /v1/scoreboard/bracket': (b) => core.bracketStart(b),
    'POST /v1/scoreboard/bracket/win': (b) => core.bracketWin(b),
    'POST /v1/scoreboard/bracket/undo': (b) => core.bracketUndo(b),
    'POST /v1/scoreboard/bracket/end': (b) => core.bracketEnd(b),
  };
  /** @param {import('@playwright/test').Page} page */
  const attach = async (page) => {
    await page.route(`${SYNC_BASE}/**`, async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (api.down) return route.abort('internetdisconnected');
      const path = new URL(req.url()).pathname.replace('/api', '');
      const handler = routes[`${req.method()} ${path}`];
      if (!handler) return route.fulfill({ status: 503, headers: CORS, contentType: 'application/json', body: '{}' });
      const res = await handler(req.postData() ? JSON.parse(req.postData()) : {});
      // The Worker did it, but the phone never hears back (the gym's Wi-Fi).
      if (path === '/v1/scoreboard/bracket/win' && api.loseAnswers > 0) { api.loseAnswers -= 1; return route.abort('connectionreset'); }
      return route.fulfill({ status: res.status, headers: CORS, contentType: 'application/json', body: await res.text() });
    });
  };
  const board = async () => (await core.state().then((r) => r.json())).board;
  const api = { core, attach, board, onRing: (fn) => rings.push(fn), loseAnswers: 0, down: false };
  return api;
}

/** The projector at 6:17:19 pm on a club night (T&T game time). */
async function projector(browser, w) {
  const page = await (await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1, viewport: { width: 1920, height: 1080 } })).newPage();
  const send = await liveChannel(page);
  await w.attach(page);
  w.onRing((payload) => { send.all('changed', payload).catch(() => {}); });
  await page.goto('/countdown.html?now=2026-11-04T18:17:19');
  return page;
}

async function phone(browser, w) {
  const page = await (await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await page.route('**/shared/sync.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ url: SYNC_BASE }) }));
  await w.attach(page);
  await page.addInitScript(() => { localStorage.setItem('awanaSyncSession.v1', 'v1.1.1790839331729.oWr6n92IJW5ldPGmtiyjPHAZpca-QGToNlKGXlKI6vc'); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/scoreboard.html');
  await expect(page.locator('#board')).toBeVisible();
  return page;
}

/** T&T on the projector, the phone in Bracket mode. */
async function bracketMode(ph, wall) {
  await ph.locator('.sb-club[data-club="tnt"]').click();
  await ph.locator('.sb-club[data-club="tnt"]').click();
  await expect(wall.locator('[data-mode="scoring"]')).toBeVisible();
  await ph.locator('.sb-modes__btn[data-mode="bracket"]').click();
  await expect(ph.locator('#br-setup')).toBeVisible();
}

test.describe('game brackets', () => {
  test('phone taps run a bracket on the wall: start, an undo, semi-finals, the final, the champion, then the plates are back', async ({ browser }) => {
    test.setTimeout(150000);
    const w = worker();
    const wall = await projector(browser, w);
    const ph = await phone(browser, w);
    await expect(ph.locator('#modes')).toBeHidden();
    await bracketMode(ph, wall);

    // Pick the teams (the setup's four, all ticked), start.
    await expect(ph.locator('.sb-br-pick')).toHaveCount(4);
    await expect(ph.locator('.sb-br-pick[aria-pressed="true"]')).toHaveCount(4);
    await ph.locator('.sb-br-pick[data-team="yellow"]').click();
    await expect(ph.locator('#br-start')).toHaveText('Start bracket');
    await ph.locator('.sb-br-pick[data-team="yellow"]').click();
    await shot(ph, 'phone-1-start');
    await wall.waitForTimeout(1500);
    await shot(wall, 'wall-0-plates');
    await ph.locator('#br-start').click();
    await expect(wall.locator('[data-mode="bracket"]')).toBeVisible();
    await expect(wall.locator('.pj-br__match')).toHaveCount(3);
    await expect(ph.locator('#br-round')).toHaveText('SEMI-FINAL');
    await expect(wall.locator('[data-match="r0m0"]')).toHaveAttribute('data-current', '1');
    await wall.waitForTimeout(2000);
    await shot(wall, 'wall-1-start');
    await shot(ph, 'phone-2-semifinal');

    // A winner tap: shown on the phone at once, the line races up on the wall, and Undo takes it back.
    await ph.locator('.sb-br-plate[data-team="blue"]').click();
    await expect(ph.locator('#br-undo')).toBeVisible();
    await expect(ph.locator('#br-undo-words')).toHaveText('Blue wins ·');
    await expect(wall.locator('[data-match="r1m0"] .pj-br__row[data-team="blue"]')).toBeVisible();
    await expect(wall.locator('.pj-br__line[data-line="r0m0"][data-state="won"]')).toHaveCount(1);
    await ph.locator('#br-undo-btn').click();
    await expect(wall.locator('[data-match="r1m0"] .pj-br__row[data-team="blue"]')).toHaveCount(0);
    expect((await w.board()).brackets.tnt.results).toEqual([]);
    await expect(ph.locator('#br-round')).toHaveText('SEMI-FINAL');

    // Blue (really) beats green; the Undo bar goes by itself after 4 s.
    await ph.waitForTimeout(800);
    await ph.locator('.sb-br-plate[data-team="blue"]').click();
    await expect(wall.locator('[data-match="r1m0"] .pj-br__row[data-team="blue"]')).toBeVisible();
    await wall.waitForTimeout(1500);
    await shot(wall, 'wall-2-semifinal');
    await shot(ph, 'phone-3-semifinal-2');
    await expect(ph.locator('#br-undo')).toBeHidden({ timeout: 6000 });
    await expect(wall.locator('[data-match="r0m1"]')).toHaveAttribute('data-current', '1');
    await ph.locator('.sb-br-plate[data-team="red"]').click();
    await expect(ph.locator('#br-round')).toHaveText('FINAL');
    await expect(wall.locator('[data-match="r1m0"]')).toHaveAttribute('data-current', '1');
    await wall.waitForTimeout(1800);
    await shot(wall, 'wall-3-final');
    await shot(ph, 'phone-4-final');
    await expect(ph.locator('#br-undo')).toBeHidden({ timeout: 6000 });

    // The final: the champion film (or the flat winner screen) with RED, then the crowned tree.
    await ph.locator('.sb-br-plate[data-team="red"]').click();
    await expect(wall.locator('[data-bracket]')).toHaveAttribute('data-phase', 'champion');
    await expect(ph.locator('.sb-br-champ')).toHaveText('RED wins the bracket!');
    await shot(ph, 'phone-5-champion');
    await expect(wall.locator(WINNER)).toBeVisible({ timeout: 8000 });
    await expect(wall.locator(WINNER)).toHaveAttribute('aria-label', /RED WINS!/);
    await wall.waitForTimeout(7000);
    await shot(wall, 'wall-4-champion');
    await expect(wall.locator('[data-bracket]')).toHaveAttribute('data-phase', 'crowned', { timeout: 40000 });
    await expect(wall.locator(WINNER)).toHaveCount(0, { timeout: 5000 });
    await wall.waitForTimeout(1200);
    await shot(wall, 'wall-5-crowned');
    expect((await w.board()).brackets.tnt.results).toHaveLength(3);

    // End bracket (two taps): the plates come back, with no second GAME ON!.
    await ph.locator('#br-end').click();
    await expect(ph.locator('#br-end')).toHaveText('Tap again to end');
    await ph.locator('#br-end').click();
    await expect(wall.locator('[data-mode="scoring"]')).toBeVisible();
    await expect(wall.locator('.pj-score__team')).toHaveCount(4);
    await expect(wall.locator('.pj-gameon')).toHaveCount(0);
    expect((await w.board()).brackets.tnt).toBeNull();
    await wall.context().close();
    await ph.context().close();
  });

  test('a second Start asks a second tap; shuffle, third place and a three-team bracket (a bye) work', async ({ browser }) => {
    test.setTimeout(90000);
    const w = worker();
    const wall = await projector(browser, w);
    const ph = await phone(browser, w);
    await bracketMode(ph, wall);
    await ph.locator('.sb-br-pick[data-team="green"]').click();
    await expect(ph.locator('.sb-br-pick[aria-pressed="true"]')).toHaveCount(3);
    await ph.locator('#br-third').check();
    await ph.locator('#br-start').click();
    await expect(wall.locator('.pj-br__row[data-state="bye"]')).toHaveCount(1);
    await expect(wall.locator('[data-match="r0m1"]')).toHaveAttribute('data-current', '1');
    expect((await w.board()).brackets.tnt.third).toBe(false);   // three teams: no third place

    // New bracket: the teams again; Start now says it replaces the running one and needs a second tap.
    await ph.locator('#br-new').click();
    await expect(ph.locator('#br-setup')).toBeVisible();
    await ph.locator('.sb-br-pick[data-team="green"]').click();
    await ph.locator('#br-third').check();
    await ph.locator('#br-shuffle').check();
    await ph.locator('#br-start').click();
    await expect(ph.locator('#br-start')).toHaveText('Tap again to replace it');
    expect((await w.board()).brackets.tnt.id).toBe(1);
    await ph.locator('#br-start').click();
    await expect(ph.locator('#br-run')).toBeVisible();
    const b = (await w.board()).brackets.tnt;
    expect(b).toMatchObject({ id: 2, third: true });
    expect(b.teams.slice().sort()).toEqual(['blue', 'green', 'red', 'yellow']);
    await expect(wall.locator('[data-match="third"]')).toBeVisible();
    await expect(wall.locator('.pj-br__match')).toHaveCount(4);
    await wall.context().close();
    await ph.context().close();
  });

  test('winner taps made with no signal wait and all arrive in order; a lost answer counts once', async ({ browser }) => {
    test.setTimeout(90000);
    const w = worker();
    const wall = await projector(browser, w);
    const ph = await phone(browser, w);
    await bracketMode(ph, wall);
    await ph.locator('#br-start').click();
    await expect(ph.locator('#br-run')).toBeVisible();

    w.down = true;
    await ph.locator('.sb-br-plate[data-team="blue"]').click();
    // The next match is up at once on the phone while the tap waits.
    await expect(ph.locator('.sb-br-plate[data-team="red"]')).toBeVisible();
    await expect(ph.locator('#live')).toHaveText(/1 tap waiting to send/, { timeout: 6000 });
    expect((await w.board()).brackets.tnt.results).toEqual([]);
    await ph.waitForTimeout(800);
    await ph.locator('.sb-br-plate[data-team="red"]').click();
    await expect(ph.locator('#br-round')).toHaveText('FINAL');
    await expect(ph.locator('#live')).toHaveText(/2 taps waiting to send/, { timeout: 6000 });
    await shot(ph, 'phone-6-waiting');

    w.down = false;
    await expect.poll(async () => (await w.board()).brackets.tnt.results.length, { timeout: 20000 }).toBe(2);
    expect((await w.board()).brackets.tnt.results.map((r) => r.team)).toEqual(['blue', 'red']);
    await expect(ph.locator('#live')).not.toHaveText(/waiting/, { timeout: 10000 });
    await expect(wall.locator('[data-match="r1m0"]')).toHaveAttribute('data-current', '1');

    // The Worker counted the final but its answer was lost: sent again, counted once, the champion stands.
    await ph.waitForTimeout(800);
    w.loseAnswers = 1;
    await ph.locator('.sb-br-plate[data-team="red"]').click();
    await expect.poll(async () => (await w.board()).brackets.tnt.results.length, { timeout: 20000 }).toBe(3);
    await ph.waitForTimeout(3500);
    expect((await w.board()).brackets.tnt.results).toHaveLength(3);
    await expect(ph.locator('.sb-br-champ')).toHaveText('RED wins the bracket!');
    await wall.context().close();
    await ph.context().close();
  });

  test('the lobby score bar names the match while a bracket runs', async ({ browser }) => {
    test.setTimeout(60000);
    const w = worker();
    const tv = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
    const send = await liveChannel(tv);
    await w.attach(tv);
    w.onRing((payload) => { send.all('changed', payload).catch(() => {}); });
    await tv.route(/open-meteo/, (r) => r.abort());
    await tv.addInitScript(() => {
      const offset = new Date('2026-11-04T18:17:19-05:00').getTime() - Date.now();
      const Real = Date;
      class Shifted extends Real {
        constructor(...a) { if (a.length) super(...a); else super(Real.now() + offset); }
        static now() { return Real.now() + offset; }
      }
      window.Date = Shifted;
      localStorage.setItem('awanaSetupCardDismissed.v1', '1');
    });
    await tv.goto('/index.html');
    await w.core.club({ club: 'tnt' });
    await w.core.bracketStart({ club: 'tnt', teams: ['blue', 'red', 'yellow', 'green'] });
    await expect(tv.locator('.score-ticker__clock[data-kind="bracket"]')).toBeVisible({ timeout: 20000 });
    await expect(tv.locator('.score-ticker__clock')).toContainText('SEMI-FINAL · BLUE vs GREEN');
    await tv.waitForTimeout(1500);
    await shot(tv, 'lobby-1-bracket');
    await tv.context().close();
  });
});
