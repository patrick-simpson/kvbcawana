// The downstairs classroom page in real Chromium: the clock picks the right
// view, the cards fit at 720p, 1080p and 4K, and a welcome comes only from
// the page's own lobby frame. Uses the Chromium the cloud sessions have
// (PLAYWRIGHT_CHROMIUM, else /opt/pw-browsers/chromium); skipped, and says so,
// without it. The page's own lobby frame is a stand-in (served at /lobby/)
// that posts whatever the test hands it up to the page.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, '..', 'public');
const SCHEDULE = path.join(HERE, '..', '..', 'shared', 'schedule.json');
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM || '/opt/pw-browsers/chromium';
let chromium = null;
try { ({ chromium } = await import('playwright-core')); } catch { /* skipped below */ }
const SKIP = !chromium || !existsSync(CHROMIUM) ? 'no Chromium here (set PLAYWRIGHT_CHROMIUM)' : false;
if (SKIP) console.log(`# classroom page tests skipped: ${SKIP}`);

const LOBBY_STAND_IN = `<!doctype html><script>
  addEventListener('message', (e) => { if (e.data && e.data.post) parent.postMessage(e.data.post, location.origin); });
</script>`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };

let server;
let base;
let browser;

before(async () => {
  if (SKIP) return;
  server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/lobby/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(LOBBY_STAND_IN); return; }
    if (url.pathname === '/lobby/shared/schedule.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(readFileSync(SCHEDULE)); return; }
    const rel = url.pathname.replace(/^\/classroom\//, '');
    const file = path.join(PUBLIC, rel === '' ? 'index.html' : rel);
    if (!url.pathname.startsWith('/classroom/') || !file.startsWith(PUBLIC) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/classroom/`;
  browser = await chromium.launch({ executablePath: CHROMIUM });
});
after(async () => { await browser?.close(); server?.close(); });

async function open(query, size = { width: 1920, height: 1080 }) {
  const page = await browser.newPage({ viewport: size });
  await page.goto(`${base}${query}`);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

describe('the clock', { skip: SKIP }, () => {
  // Wednesday 2026-10-14 (a club night by the default rule; no calendar feed served), Eastern daylight time.
  const cases = [
    ['2026-10-14T21:59:00Z', 'off'], ['2026-10-14T22:01:00Z', 'cubbies'], ['2026-10-14T22:31:00Z', 'cubbies'], ['2026-10-14T22:59:00Z', 'black'],
    ['2026-10-14T23:04:00Z', 'sparks'], ['2026-10-14T23:29:00Z', 'black'], ['2026-10-14T23:33:00Z', 'lobby'], ['2026-10-15T00:01:00Z', 'off'],
    ['2026-10-13T22:40:00Z', 'off'], // a Tuesday
  ];
  for (const [now, want] of cases) {
    it(`${now} shows ${want}`, async () => {
      const page = await open(`?now=${now}`);
      await page.waitForFunction((w) => document.documentElement.dataset.phase === w, want, { timeout: 5000 });
      if (want === 'lobby') assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('lobby')).visibility), 'visible');
      else assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('lobby')).visibility), 'hidden');
      await page.close();
    });
  }
});

describe('the cards fit', { skip: SKIP }, () => {
  for (const size of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }, { width: 3840, height: 2160 }, { width: 1024, height: 768 }]) {
    for (const card of ['cubbies', 'sparks']) {
      it(`${card} at ${size.width}x${size.height}: mark, title and chip on screen and apart (Cubbies: no mark)`, async () => {
        const page = await open(`?preview=${card}`, size);
        // The preview card must be up before anything on it is measured (else an unshown mark reads as hidden).
        await page.waitForSelector(`#${card}:not([hidden])`, { state: 'visible' });
        const boxes = await page.evaluate((c) => {
          const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
          const root = document.getElementById(c);
          return {
            markShown: getComputedStyle(root.querySelector('.cr-mark')).display !== 'none' && root.querySelector('.cr-mark').getClientRects().length > 0,
            mark: box(root.querySelector('.cr-mark')),
            title: c === 'sparks' ? box(root.querySelector('.cr-headline span')) : null,
            chip: box(root.querySelector('.cr-chip')),
          };
        }, card);
        const inside = (b) => b.l >= 0 && b.t >= 0 && b.r <= size.width + 0.5 && b.b <= size.height + 0.5;
        const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
        const { markShown, ...placed } = boxes;
        // Owner 2026-10-22: the Cubbies mark does not show downstairs; the Sparks one does.
        assert.equal(markShown, card === 'sparks', card === 'sparks' ? 'the Sparks mark shows' : 'the Cubbies mark is hidden');
        if (!markShown) delete placed.mark;
        for (const [name, b] of Object.entries(placed)) if (b) assert.ok(inside(b), `${name} on screen: ${JSON.stringify(b)}`);
        if (markShown) assert.ok(apart(boxes.mark, boxes.chip), 'the mark clears the chip');
        if (boxes.title) assert.ok(apart(boxes.title, boxes.chip), 'the title clears the chip');
        await page.close();
      });
    }
  }
});

describe('the opening ceremony', { skip: SKIP }, () => {
  // Owner 2026-10-19: "ALL screens should show the games projector display.
  // Classroom ... included." The embedded lobby shows the projector itself and
  // says so; this page raises its frame over the black for it.
  const word = (up) => ({ type: 'awana-display:ceremony-mirror', up });
  const lobbyShown = (page) => page.evaluate(() => getComputedStyle(document.getElementById('lobby')).visibility === 'visible');
  it('the lobby frame comes up over the black while its mirror is up, and goes when it ends', async () => {
    const page = await open('?now=2026-10-14T22:01:00Z'); // Wednesday 6:01 pm Eastern: the Cubbies card since 2026-10-22
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'cubbies');
    // Not from the frame: ignored.
    await page.evaluate((m) => window.postMessage(m, location.origin), word(true));
    await page.waitForTimeout(1200);
    assert.equal(await lobbyShown(page), false);
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), word(true));
    await page.waitForTimeout(300);
    assert.equal(await lobbyShown(page), false, 'waits for the lobby\'s own mirror to arrive first');
    await page.waitForFunction(() => document.documentElement.classList.contains('cr-mirror'), null, { timeout: 3000 });
    assert.equal(await lobbyShown(page), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('lobby')).zIndex), '20');
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), word(false));
    await page.waitForFunction(() => !document.documentElement.classList.contains('cr-mirror') && !document.documentElement.classList.contains('cr-mirror-leaving'), null, { timeout: 3000 });
    assert.equal(await lobbyShown(page), false);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.phase), 'cubbies');
    await page.close();
  });
});

describe('welcomes', { skip: SKIP }, () => {
  const checkin = (id, firstName, club) => ({ type: 'awana-display:checkin', id, firstName, club });
  it('come from the lobby frame only, for the card\'s club only', async () => {
    const page = await open('?now=2026-10-14T22:40:00Z');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'cubbies');
    // A message the page posts to itself (not from its frame) is ignored.
    await page.evaluate((m) => window.postMessage(m, location.origin), checkin('x', 'Mallory', 'Cubbies'));
    await page.waitForTimeout(150);
    assert.equal(await page.isHidden('#welcome-cubbies'), true);
    assert.equal(await page.isHidden('#welcome-sparks'), true);
    // Another club's child: nothing.
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), checkin('s', 'Sam', 'Sparks'));
    await page.waitForTimeout(150);
    assert.equal(await page.isHidden('#welcome-cubbies'), true);
    assert.equal(await page.isHidden('#welcome-sparks'), true);
    // The card's club: a welcome, and arrivals share it.
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), checkin('a', 'Ava', 'Cubbies'));
    await page.waitForSelector('#welcome-cubbies:not([hidden])');
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), checkin('b', 'Ben', 'Cubbies'));
    await page.waitForFunction(() => document.querySelector('#welcome-cubbies .cr-welcome-names').textContent === 'Ava & Ben!');
    // Names never reach storage.
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    assert.doesNotMatch(stored, /Ava|Ben/);
    await page.close();
  });

  it('in the black gap both neighbours are welcomed on the black, one card each', async () => {
    const page = await open('?now=2026-10-14T22:59:00Z');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'black');
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    for (const m of [checkin('a', 'Ava', 'Cubbies'), checkin('m', 'Micah', 'Sparks'), checkin('t', 'Tom', 'T&T')]) {
      await frame.evaluate((x) => window.postMessage({ post: x }, location.origin), m);
    }
    await page.waitForSelector('#welcome-cubbies:not([hidden])');
    await page.waitForSelector('#welcome-sparks:not([hidden])');
    assert.equal(await page.textContent('#welcome-cubbies .cr-welcome-names'), 'Ava!');
    assert.equal(await page.textContent('#welcome-sparks .cr-welcome-names'), 'Micah!');
    // Nothing of the cards shows: the black is up, the chips hidden.
    assert.equal(await page.isHidden('#cubbies'), true);
    assert.equal(await page.isHidden('#sparks'), true);
    const slots = await page.evaluate(() => [...document.querySelectorAll('.cr-welcome')].map((el) => el.dataset.slot));
    assert.deepEqual(slots, ['left', 'right']);
    await page.close();
  });
});

// Tonight's counts as the embedded lobby leaves them (numbers only), from its own frame.
const countTo = (page, byClub) => page.frame({ url: /\/lobby\/\?club=sparks/ }).evaluate((x) => {
  localStorage.setItem('awanaClubCounts.v1', JSON.stringify({ v: 1, at: x.at, byClub: x.byClub }));
}, { byClub, at: Date.parse(new URL(page.url()).searchParams.get('now')) });

describe('the number turns over (owner 2026-12-23)', { skip: SKIP }, () => {
  const chip = (page, club = 'cubbies') => page.evaluate((c) => {
    const el = document.querySelector(`#${c} .cr-chip`);
    const n = el.querySelector(':scope > svg > text:last-of-type');
    return { number: n?.textContent ?? null, said: el.getAttribute('aria-label'), seen: n ? getComputedStyle(n).opacity : null, copies: document.querySelectorAll('.cr-tip').length, moving: el.getAnimations({ subtree: true }).length };
  }, club);
  /** The Cubbies card, finished arriving, with `n` on its chip; `turns` counts the turns from here on. */
  async function cubbies(n, query = '') {
    const page = await open(`?now=2026-10-14T22:40:00Z${query}`);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'cubbies' && !document.getElementById('cubbies').classList.contains('is-arriving'), null, { timeout: 15000 });
    await countTo(page, { cubbies: n });
    await page.waitForFunction((v) => document.querySelector('#cubbies .cr-chip').getAttribute('aria-label') === `Cubbies checked in: ${v}`, n);
    await page.evaluate(() => {
      window.turns = 0;
      new MutationObserver((list) => { for (const m of list) for (const x of m.addedNodes) if (x.classList?.contains('cr-tip')) window.turns += 1; }).observe(document.querySelector('#cubbies .cr-chip'), { childList: true });
    });
    return page;
  }
  const settled = (page) => page.waitForFunction(() => window.turns > 0 && !document.querySelector('.cr-tip'), null, { timeout: 15000 });

  it('one more child: the number is right at once, a copy turns over it and is taken away', async () => {
    const page = await cubbies(17);
    assert.equal(await page.evaluate(() => window.turns), 0, 'the first number just stands there');
    await countTo(page, { cubbies: 18 });
    await page.waitForSelector('.cr-tip', { state: 'attached', timeout: 5000 });
    const now = await chip(page);
    assert.equal(now.number, '18');
    assert.equal(now.said, 'Cubbies checked in: 18');
    assert.equal(await page.getAttribute('.cr-tip', 'aria-hidden'), 'true');
    await settled(page);
    assert.deepEqual(await chip(page), { number: '18', said: 'Cubbies checked in: 18', seen: '1', copies: 0, moving: 0 });
    await page.close();
  });

  it('three at once are one turn to the newest number; a lower number just changes', async () => {
    const page = await cubbies(9);
    for (const n of [10, 11, 12]) await countTo(page, { cubbies: n });
    await settled(page);
    assert.equal((await chip(page)).number, '12');
    assert.equal(await page.evaluate(() => window.turns), 1);
    await countTo(page, { cubbies: 11 });
    await page.waitForFunction(() => document.querySelector('#cubbies .cr-chip > svg > text:last-of-type').textContent === '11');
    await page.waitForTimeout(900);
    assert.equal(await page.evaluate(() => window.turns), 1, 'someone undid a check-in: nothing turns');
    await page.close();
  });

  it('?lowPower=1, reduced motion and the black board: the number just changes', async () => {
    for (const how of ['lowPower', 'reduced', 'board']) {
      const page = await cubbies(17, how === 'lowPower' ? '&lowPower=1' : '');
      if (how === 'lowPower') {
        assert.equal(await page.evaluate(() => document.documentElement.classList.contains('cr-motion')), false);
        assert.match(await page.getAttribute('#lobby', 'src'), /\?club=sparks&lowPower=1$/, 'the lobby in the frame keeps still too');
      }
      if (how === 'reduced') await page.emulateMedia({ reducedMotion: 'reduce' });
      if (how === 'board') {
        await page.evaluate(() => window.dispatchEvent(new Event('awana:pen-lifted')));
        await page.waitForSelector('#board:not([hidden])');
      }
      await countTo(page, { cubbies: 18 });
      await page.waitForFunction(() => document.querySelector('#cubbies .cr-chip').getAttribute('aria-label') === 'Cubbies checked in: 18');
      if (how === 'board') await page.waitForFunction(() => document.querySelector('#board .cr-chip').getAttribute('aria-label') === 'Cubbies checked in: 18');
      await page.waitForTimeout(900);
      assert.equal(await page.evaluate(() => window.turns), 0, how);
      assert.equal((await chip(page)).number, '18', how);
      await page.close();
    }
  });
});

describe('a name built letter by letter (owner 2026-12-23)', { skip: SKIP }, () => {
  const AT = { cubbies: '2026-10-14T22:40:00Z', sparks: '2026-10-14T23:10:00Z', black: '2026-10-14T22:58:40Z' };
  const post = (page, m) => page.frame({ url: /\/lobby\/\?club=sparks/ }).evaluate((x) => window.postMessage({ post: x }, location.origin), m);
  let n = 0;
  const child = (page, firstName, club) => post(page, { type: 'awana-display:checkin', id: `n${n += 1}`, firstName, club });
  /** The screen at `phase`, its card in; every set of letters and every change of the words is noted from here on. */
  async function room(phase, query = '', size = undefined) {
    const page = await open(`?now=${AT[phase]}${query}`, size);
    await page.waitForFunction((p) => document.documentElement.dataset.phase === p && !document.querySelector('.cr-card.is-arriving'), phase, { timeout: 15000 });
    await page.waitForFunction(() => document.fonts.check("10px 'Paytone One'")); // nothing is built before the letters' face is in
    await page.evaluate(() => {
      window.seen = { letters: 0, words: [] };
      for (const el of document.querySelectorAll('.cr-welcome')) {
        const names = el.querySelector('.cr-welcome-names');
        new MutationObserver((list) => {
          for (const m of list) for (const x of m.addedNodes) if (x.classList?.contains('cr-letters')) window.seen.letters += 1;
          if (names.textContent !== window.seen.words.at(-1) && names.textContent) window.seen.words.push(names.textContent);
        }).observe(el, { childList: true, subtree: true });
      }
    });
    return page;
  }
  const seen = (page) => page.evaluate(() => window.seen);
  const plate = (page, club) => page.evaluate((c) => {
    const el = document.getElementById(`welcome-${c}`);
    const names = el.querySelector('.cr-welcome-names');
    const range = document.createRange();
    range.selectNodeContents(names);
    const box = (x) => { const r = x.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    return {
      says: names.textContent, parts: names.childNodes.length, shown: getComputedStyle(names).opacity,
      copies: el.querySelectorAll('.cr-letters, .cr-slabs').length, classes: el.className,
      moving: el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running' || a.pending).length,
      box: box(el), words: box(range),
    };
  }, club);
  const built = (page, words, club) => page.waitForFunction(([w, c]) => {
    const el = document.getElementById(`welcome-${c}`);
    return el.querySelector('.cr-welcome-names').textContent === w && window.seen.letters > 0 && !el.querySelector('.cr-letters') && !el.classList.contains('is-spelling');
  }, [words, club], { timeout: 15000 });

  it('the name is there as one word the whole time, a copy of its letters comes up over it, and nothing is left', async () => {
    const page = await room('cubbies');
    await child(page, 'Zoë', 'Cubbies');
    await page.waitForSelector('.cr-letters', { state: 'attached' });
    const now = await page.evaluate(() => ({ hidden: document.querySelector('.cr-letters').getAttribute('aria-hidden'), letters: [...document.querySelectorAll('.cr-letters span')].map((x) => x.textContent) }));
    assert.deepEqual(now, { hidden: 'true', letters: ['Z', 'o', 'ë', '!'] });
    const during = await plate(page, 'cubbies');
    assert.deepEqual([during.says, during.parts, during.shown], ['Zoë!', 1, '0']);
    await built(page, 'Zoë!', 'cubbies');
    const after = await plate(page, 'cubbies');
    assert.deepEqual([after.shown, after.copies, after.moving, after.classes], ['1', 0, 0, 'cr-welcome is-in']);
    await page.close();
  });

  it('Cubbie on the plate never moves: not for a name, not for a second one', async () => {
    const page = await room('cubbies');
    await page.evaluate(() => {
      const el = document.getElementById('welcome-cubbies');
      const art = el.querySelector('.cr-welcome-art');
      window.cubbie = { moves: 0, spots: new Set() };
      const look = () => {
        window.cubbie.moves += art.getAnimations().length;
        // The plate's own way in (its size) is today's; after that Cubbie stands on one spot of it.
        if (!el.hidden && !el.getAnimations().some((a) => a.playState === 'running')) {
          const p = el.getBoundingClientRect();
          const a = art.getBoundingClientRect();
          window.cubbie.spots.add([a.left - p.left, p.bottom - a.bottom, a.width].map((v) => Math.round(v * 2) / 2).join());
        }
        requestAnimationFrame(look);
      };
      look();
    });
    await child(page, 'Ava', 'Cubbies');
    await built(page, 'Ava!', 'cubbies');
    await child(page, 'Ben', 'Cubbies');
    await built(page, 'Ava & Ben!', 'cubbies');
    assert.equal((await seen(page)).letters, 2, 'both names were built');
    const cubbie = await page.evaluate(() => ({ moves: window.cubbie.moves, spots: [...window.cubbie.spots] }));
    assert.equal(cubbie.moves, 0);
    assert.equal(cubbie.spots.length, 1, cubbie.spots.join(' | '));
    await page.close();
  });

  it('a second child while the first name is built: the first is finished, then the second comes; a third just appears', async () => {
    const page = await room('black');
    await child(page, 'Micah', 'Sparks');
    // In the middle of the first name, counted from its first frame: a busy computer can be a while getting there.
    await page.waitForSelector('.cr-letters', { state: 'attached' });
    await page.evaluate(() => document.querySelector('.cr-letters span').getAnimations()[0].ready.then(() => new Promise((r) => { setTimeout(r, 500); })));
    await child(page, 'Ruth', 'Sparks');
    await page.waitForTimeout(200);
    assert.equal((await plate(page, 'sparks')).says, 'Micah!', 'not before the first name stands');
    await page.waitForSelector('.cr-slabs', { state: 'attached', timeout: 8000 }); // the Sparks plate is seen to open
    await built(page, 'Micah & Ruth!', 'sparks');
    assert.deepEqual(await seen(page), { letters: 2, words: ['Micah!', 'Micah & Ruth!'] });
    await child(page, 'Zoë', 'Sparks');
    await page.waitForFunction(() => document.querySelector('#welcome-sparks .cr-welcome-names').textContent === 'Micah, Ruth & Zoë!');
    await page.waitForTimeout(900);
    const after = await plate(page, 'sparks');
    assert.equal((await seen(page)).letters, 2, 'no letters for three');
    assert.deepEqual([after.shown, after.copies, after.moving], ['1', 0, 0]);
    await page.close();
  });

  it('two at the door together come up as one; three in a row in the middle of it end on the right words', async () => {
    const page = await room('black');
    await child(page, 'Micah', 'Sparks');
    await child(page, 'Ruth', 'Sparks');
    await built(page, 'Micah & Ruth!', 'sparks');
    await page.close();
    const again = await room('cubbies');
    for (const name of ['Ava', 'Ben', 'Cara']) { await child(again, name, 'Cubbies'); await again.waitForTimeout(300); }
    await again.waitForFunction(() => document.querySelector('#welcome-cubbies .cr-welcome-names').textContent === 'Ava, Ben & Cara!');
    await again.waitForTimeout(900);
    const after = await plate(again, 'cubbies');
    assert.deepEqual([after.says, after.shown, after.copies, after.moving], ['Ava, Ben & Cara!', '1', 0, 0]);
    await again.close();
  });

  it('plainly, with no letters: Backwards Night, ?lowPower=1, reduced motion, the black board', async () => {
    for (const how of ['backwards', 'lowPower', 'reduced', 'board']) {
      const page = await room('cubbies', how === 'lowPower' ? '&lowPower=1' : '');
      if (how === 'backwards') await post(page, { type: 'awana-display:backwards', on: true });
      if (how === 'reduced') await page.emulateMedia({ reducedMotion: 'reduce' });
      if (how === 'board') await page.evaluate(() => window.dispatchEvent(new Event('awana:pen-lifted')));
      await page.waitForTimeout(100);
      await child(page, 'Ava', 'Cubbies');
      await page.waitForSelector('#welcome-cubbies:not([hidden])');
      await child(page, 'Ben', 'Cubbies');
      const want = how === 'backwards' ? '!neB & avA' : 'Ava & Ben!';
      await page.waitForFunction((w) => document.querySelector('#welcome-cubbies .cr-welcome-names').textContent === w, want);
      await page.waitForTimeout(1200);
      const after = await plate(page, 'cubbies');
      assert.deepEqual([after.says, after.shown, after.copies, after.moving], [want, '1', 0, 0], how);
      assert.equal((await seen(page)).letters, 0, how);
      // On Backwards Night the page says something else than it was given: that is not a new name four times a second.
      const changes = await page.evaluate(async () => { let k = 0; const mo = new MutationObserver((l) => { k += l.length; }); mo.observe(document.getElementById('welcome-cubbies'), { subtree: true, childList: true, characterData: true, attributes: true }); await new Promise((r) => { setTimeout(r, 1000); }); mo.disconnect(); return k; });
      assert.equal(changes, 0, `${how}: the plate keeps still`);
      await page.close();
    }
  });

  it('the plate on the Sparks card stays clear of LARGE GROUP TIME and holds every name', async () => {
    for (const size of [{ width: 1280, height: 720 }, { width: 3840, height: 2160 }, { width: 1024, height: 768 }]) {
      for (const names of [['Micah'], ['Maximiliana'], ['Maximiliana', 'Anne-Marie'], ['Maximiliana', 'Christopher', 'Anne-Marie', 'Bartholomew', 'Ruth', 'Jo']]) {
        const page = await room('sparks', '&lowPower=1', size);
        for (const name of names) await child(page, name, 'Sparks');
        await page.waitForFunction((k) => (document.querySelector('#welcome-sparks .cr-welcome-names').textContent.match(/[,&]/g) || []).length === k, Math.min(names.length, 5) - 1);
        const at = `${names.join()} at ${size.width}`;
        const p = await plate(page, 'sparks');
        const title = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.cr-sparks .cr-headline span')].map((x) => { const r = document.createRange(); r.selectNodeContents(x); return r.getBoundingClientRect().right; })));
        if (size.width / size.height > 1.5) assert.ok(p.box.l > title, `${at}: ${p.box.l} is right of ${title}`);
        assert.ok(p.words.l >= p.box.l && p.words.r <= p.box.r && p.words.t >= p.box.t && p.words.b <= p.box.b, `${at}: inside the plate`);
        await page.close();
      }
    }
  });

  it('no name reaches storage, the console or an address', async () => {
    const page = await room('black');
    const said = [];
    page.on('console', (m) => said.push(m.text()));
    page.on('request', (r) => said.push(r.url()));
    page.on('pageerror', (e) => said.push(`ERROR ${e.message}`));
    await child(page, 'Quentin', 'Sparks');
    await built(page, 'Quentin!', 'sparks');
    await child(page, 'Rosalind', 'Sparks');
    await built(page, 'Quentin & Rosalind!', 'sparks');
    said.push(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, document.title, document.cookie])));
    assert.doesNotMatch(said.join('\n'), /quentin|rosalind|ERROR/i);
    await page.close();
  });
});

describe('the black board (owner 2026-10-18)', { skip: SKIP }, () => {
  const lifted = (page) => page.evaluate(() => window.dispatchEvent(new Event('awana:pen-lifted')));
  const visible = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); return Boolean(el) && !el.closest('[hidden]') && getComputedStyle(el).display !== 'none'; }, sel);

  it('a lifted pen blacks the card out, keeping the club\'s chip; the undo button brings the card back', async () => {
    const page = await open('?now=2026-10-14T22:40:00Z');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'cubbies');
    await page.evaluate(() => localStorage.setItem('awanaClubCounts.v1', JSON.stringify({ v: 1, at: Date.now(), byClub: { cubbies: 7 } })));
    assert.equal(await visible(page, '#pen-btn'), true);
    await lifted(page);
    await page.waitForSelector('#board:not([hidden])');
    assert.equal(await page.getAttribute('#board .cr-chip', 'data-club'), 'cubbies');
    assert.equal(await visible(page, '#board .cr-board-undo'), true);
    assert.equal(await visible(page, '#pen-btn'), false);
    // The board is on top of the card (the spill's blob covers the middle as it grows).
    const top = await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('#board') !== null);
    assert.equal(top, true);
    // The ink spills, then the board rests plain black; the button is still up (a minute).
    assert.equal(await page.evaluate(() => document.getElementById('board').classList.contains('is-spilling')), true);
    await page.waitForFunction(() => document.getElementById('board').classList.contains('is-spilled'), null, { timeout: 3000 });
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('board')).backgroundColor), 'rgb(0, 0, 0)');
    assert.equal(await visible(page, '#board .cr-board-undo'), true);
    await page.click('#board .cr-board-undo');
    await page.waitForSelector('#board', { state: 'hidden' });
    assert.equal(await visible(page, '#cubbies'), true);
    await page.close();
  });

  it('Sparky moves aside with his ring for a welcome, floating or not', async () => {
    const page = await open('?now=2026-10-14T23:10:00Z');
    await page.waitForFunction(() => document.getElementById('sparks').classList.contains('is-calm'), null, { timeout: 15000 });
    const at = () => page.evaluate(() => {
      const c = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
      return { sparky: c('#sparks .cr-sparky-place'), ring: c('#sparks .cr-sp-ring'), floats: getComputedStyle(document.querySelector('#sparks .cr-sparky')).animationName, u: innerWidth / 100 };
    });
    const before = await at();
    assert.equal(before.floats, 'cr-float');
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), { type: 'awana-display:checkin', id: 'mv', firstName: 'Micah', club: 'Sparks' });
    await page.waitForSelector('#welcome-sparks:not([hidden])');
    await page.waitForTimeout(900);
    const after = await at();
    assert.equal(after.floats, 'cr-float', 'still floating');
    const moved = (k) => after[k].map((v, i) => Math.round((v - before[k][i]) * 10) / 10);
    assert.ok(moved('sparky')[0] < -20 && moved('sparky')[1] < -30, `Sparky moved ${moved('sparky')}`);
    for (const i of [0, 1]) assert.ok(Math.abs(moved('sparky')[i] - moved('ring')[i]) <= 2, `with the ring: ${moved('sparky')} / ${moved('ring')}`);
    await page.close();
  });

  it('"Show the card again" draws the ink back off the card, which is already there', async () => {
    const page = await open('?now=2026-10-14T23:10:00Z');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    await lifted(page);
    await page.waitForFunction(() => document.getElementById('board').classList.contains('is-spilled'), null, { timeout: 15000 });
    await page.click('#board .cr-board-undo');
    const at = await page.evaluate(() => { const b = document.getElementById('board'); return { draining: b.classList.contains('is-draining'), hidden: b.hidden, card: !document.getElementById('sparks').hidden, up: document.documentElement.classList.contains('cr-board-up'), see: getComputedStyle(b).backgroundColor }; });
    assert.deepEqual(at, { draining: true, hidden: false, card: true, up: false, see: 'rgba(0, 0, 0, 0)' });
    await page.waitForSelector('#board', { state: 'hidden', timeout: 3000 });
    // Reduced motion: at once.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => !document.documentElement.classList.contains('cr-motion'));
    await lifted(page);
    await page.waitForSelector('#board:not([hidden])');
    assert.equal(await page.evaluate(() => { document.querySelector('#board .cr-board-undo').click(); return document.getElementById('board').hidden; }), true);
    await page.close();
  });

  it('welcomes the club on the board, centred', async () => {
    const page = await open('?now=2026-10-14T23:40:00Z');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'lobby');
    await lifted(page);
    await page.waitForSelector('#board:not([hidden])');
    assert.equal(await page.getAttribute('#board .cr-chip', 'data-club'), 'sparks');
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), { type: 'awana-display:checkin', id: 'm', firstName: 'Micah', club: 'Sparks' });
    await page.waitForSelector('#welcome-sparks:not([hidden])');
    assert.equal(await page.getAttribute('#welcome-sparks', 'data-slot'), 'center');
    await page.close();
  });

  it('the pen button does it too, and the board goes when its period does', async () => {
    const page = await open('?now=2026-10-14T22:57:57Z');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'cubbies');
    await page.click('#pen-btn');
    await page.waitForSelector('#board:not([hidden])');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'black', null, { timeout: 8000 });
    assert.equal(await page.isHidden('#board'), true);
    assert.equal(await page.isHidden('#pen-btn'), true);
    // No board in a gap.
    await lifted(page);
    await page.waitForTimeout(400);
    assert.equal(await page.isHidden('#board'), true);
    await page.close();
  });

  it('a pen touching the card starts it; a finger does not', async () => {
    const page = await open('?now=2026-10-14T23:10:00Z');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const down = (type) => page.evaluate((t) => document.getElementById('sparks').dispatchEvent(new PointerEvent('pointerdown', { pointerType: t, bubbles: true, clientX: 300, clientY: 300 })), type);
    await down('touch');
    await page.waitForTimeout(300);
    assert.equal(await page.isHidden('#board'), true);
    await down('pen');
    await page.waitForSelector('#board:not([hidden])');
    assert.equal(await page.getAttribute('#board .cr-chip', 'data-club'), 'sparks');
    await page.close();
  });

  for (const size of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }, { width: 1024, height: 768 }]) {
    it(`fits at ${size.width}x${size.height}: chip top right, undo bottom left, apart`, async () => {
      const page = await open('?preview=board-cubbies', size);
      await page.waitForSelector('#board .cr-chip:not([hidden]) svg');
      const b = await page.evaluate(() => {
        const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
        return { chip: box('#board .cr-chip'), undo: box('#board .cr-board-undo') };
      });
      for (const x of Object.values(b)) assert.ok(x.l >= 0 && x.t >= 0 && x.r <= size.width + 0.5 && x.b <= size.height + 0.5, JSON.stringify(x));
      assert.ok(b.chip.r > size.width * 0.8 && b.chip.t < size.height * 0.2);
      assert.ok(b.undo.l < size.width * 0.2 && b.undo.b > size.height * 0.8);
      // The chalk Cubbie rests below the frame (he only peeks once a night).
      assert.ok(await page.evaluate(() => document.querySelector('.cr-chalk-cubbie').getBoundingClientRect().top >= innerHeight - 0.5));
      await page.close();
    });
  }
});

describe('Backwards Night (owner 2026-11-23)', { skip: SKIP }, () => {
  const word = (on) => ({ type: 'awana-display:backwards', on });
  const checkin = (id, firstName, club) => ({ type: 'awana-display:checkin', id, firstName, club });
  it('the cards and welcomes spell backwards on the lobby frame\'s word only, and come back after', async () => {
    const page = await open('?now=2026-10-14T23:10:00Z'); // Wednesday 7:10 pm Eastern: the Sparks card
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const text = () => page.evaluate(() => document.getElementById('sparks').textContent.replace(/\s+/g, ' ').trim());
    const before = await text();
    await page.evaluate((m) => window.postMessage(m, location.origin), word(true));
    await page.waitForTimeout(200);
    assert.equal(await text(), before, 'not from the frame: ignored');
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), word(true));
    await page.waitForFunction(() => document.documentElement.classList.contains('cr-backwards'));
    assert.match(await text(), /puorG egraL/);
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), checkin('a', 'Ava', 'Sparks'));
    await page.waitForSelector('#welcome-sparks:not([hidden])');
    await page.waitForFunction(() => /avA/.test(document.querySelector('#welcome-sparks').textContent));
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), word(false));
    await page.waitForFunction(() => !document.documentElement.classList.contains('cr-backwards'));
    assert.equal(await text(), before);
    await page.close();
  });
});

describe('the share banner (owner 2026-11-23)', { skip: SKIP }, () => {
  it('shows the lobby frame\'s gift in the bottom third, from the frame only, then goes', async () => {
    const page = await open('?now=2026-10-14T23:10:00Z');
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const gift = { type: 'awana-display:shares', kids: [{ firstName: 'Ava', club: 'Sparks' }, { firstName: 'Ben', club: 'T&T' }], shares: 3 };
    await page.evaluate((m) => window.postMessage(m, location.origin), gift);
    await page.waitForTimeout(1500);
    assert.equal(await page.isHidden('.cr-share'), true, 'not from the frame: ignored');
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), gift);
    await page.waitForSelector('.cr-share:not([hidden])', { timeout: 3000 });
    assert.equal(await page.textContent('.cr-share-names'), 'AVA & BEN');
    assert.equal(await page.textContent('.cr-share-line'), 'got 3 shares each!');
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    assert.doesNotMatch(stored, /Ava|Ben/);
    await page.close();
  });
});
