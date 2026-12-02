import { expect, test } from '@playwright/test';
import { liveChannel } from './liveChannel.js';

// The check-in moment's two celebrations (owner 2026-12-02): a handbook book
// finished (#22) and an attendance streak of 6 or more (#23), driven through the
// real path: a frame on the live channel -> eventSanitizers -> queue -> the moment.
// Run under ?lowPower=1 (zero animation: the resting state is on screen at once,
// no confetti), the way the other moment specs read a paused picture.
//
// CHECKIN_MOMENT_SHOTS=<dir> also saves the review screenshots, at 1920x1080 and
// 1280x720. Browsers never play sound here (--mute-audio).

const SHOTS = process.env.CHECKIN_MOMENT_SHOTS || '';
test.use({ launchOptions: { args: ['--mute-audio'] } });

async function goLobby(page) {
  const send = await liveChannel(page);
  await page.addInitScript((config) => {
    localStorage.setItem('awanaSetupCardDismissed.v1', '1');
    localStorage.setItem('awanaConfig.v1', JSON.stringify(config));
  }, {
    backgroundSource: 'manual', calendarEnabled: false, seasonPromos: false, showClock: false, particleEffect: 'off',
  });
  await page.goto('/index.html?lowPower=1');
  await expect(page.locator('.stage')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return send;
}

const checkin = (firstName, extra = {}) => ({
  id: `e2e-${firstName}-${Math.random().toString(36).slice(2)}`, firstName, club: 'Sparks',
  isBirthday: false, isFirstTimer: false, at: new Date().toISOString(), ...extra,
});

const shoot = async (page, name, width) => {
  if (!SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
};

for (const [width, height] of [[1920, 1080], [1280, 720]]) {
  test.describe(`check-in moments at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test('a finished book: first name, trophy, and the book on the line under it', async ({ page }) => {
      const send = await goLobby(page);
      await send('checkin', checkin('Emma', { bookDone: 'Hang Glider' }));
      const moment = page.locator('.checkin.book-done');
      await expect(moment).toBeVisible();
      await expect(moment.locator('.checkin__name')).toHaveAttribute('aria-label', 'EMMA');
      await expect(moment.locator('.checkin__kicker')).toHaveText('Congratulations');
      const line = moment.locator('.checkin__line--book');
      await expect(line).toHaveText('FINISHED THE HANG GLIDER BOOK!');
      await expect(moment.locator('.checkin__sticker--book svg.checkin__trophy')).toBeVisible();
      // The line stays inside the name's column (it ends 3u short of the right edge).
      const box = await line.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(width * 0.97 + 1);
      await shoot(page, 'book-finished', width);
    });

    test('a long book name shrinks to fit on one line and never leaves the screen', async ({ page }) => {
      const send = await goLobby(page);
      await send('checkin', checkin('Bartholomew', { bookDone: 'T&T Ultimate Adventure Book 2 Part 3' }));
      const line = page.locator('.checkin.book-done .checkin__line--book');
      await expect(line).toContainText('FINISHED');
      const box = await line.boundingBox();
      expect(box.x).toBeGreaterThan(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    });

    // The badges sit on the kicker's line (.checkin__head), never into the name, the sticker or off screen.
    const expectBadgesClear = async (moment) => {
      const name = await moment.locator('.checkin__name').boundingBox();
      for (const sel of ['.checkin__shares', '.checkin__streak']) {
        const badge = moment.locator(sel);
        if (await badge.count() === 0) continue;
        const b = await badge.boundingBox();
        expect(b.y + b.height).toBeLessThanOrEqual(name.y + 2);
        expect(b.x + b.width).toBeLessThanOrEqual(width * 0.97 + 1);
        expect(b.x).toBeGreaterThan(0);
      }
      const streak = moment.locator('.checkin__streak');
      if (await streak.count() && await moment.locator('.checkin__shares').count()) {
        const a = await moment.locator('.checkin__shares').boundingBox();
        const s = await streak.boundingBox();
        const apart = a.x + a.width <= s.x || s.x + s.width <= a.x || a.y + a.height <= s.y || s.y + s.height <= a.y;
        expect(apart).toBe(true);   // two badges never overlap
      }
    };

    test('a streak of 10: a hot plate with a flame on the kicker\'s line, every week', async ({ page }) => {
      const send = await goLobby(page);
      await send('checkin', checkin('Jonah', { streak: 10 }));
      const moment = page.locator('.checkin');
      await expect(moment.locator('.checkin__streak')).toHaveText('10 WEEKS IN A ROW!');
      await expect(moment.locator('.checkin__head .checkin__streak svg.checkin__flame')).toBeVisible();
      await expect(moment.locator('.checkin__kicker')).toHaveText('Welcome');
      await expectBadgesClear(moment);
      await shoot(page, 'streak', width);
    });

    test('a streak under 6, or junk, shows nothing (the sanitizer rejects it)', async ({ page }) => {
      const send = await goLobby(page);
      await send('checkin', checkin('Jonah', { streak: 5 }));
      await expect(page.locator('.checkin__name')).toHaveAttribute('aria-label', 'JONAH');
      await expect(page.locator('.checkin__streak')).toHaveCount(0);
    });

    test('a streak with shares: both badges on the kicker\'s line, side by side, clear of each other', async ({ page }) => {
      const send = await goLobby(page);
      await send('checkin', checkin('Jonah', { streak: 10, sharesGained: 6, welcomeBack: true }));
      const moment = page.locator('.checkin');
      await expect(moment.locator('.checkin__shares')).toHaveText('+6 SHARES!');
      await expect(moment.locator('.checkin__streak')).toHaveText('10 WEEKS IN A ROW!');
      await expectBadgesClear(moment);
      await shoot(page, 'streak-and-shares', width);
    });

    test('the widest line (long kicker, both badges, a three-digit streak) still holds together', async ({ page }) => {
      const send = await goLobby(page);
      await send('checkin', checkin('Bartholomew', { streak: 123, sharesGained: 123, isFirstTimer: true }));
      const moment = page.locator('.checkin');
      await expect(moment.locator('.checkin__streak')).toHaveText('123 WEEKS IN A ROW!');
      await expectBadgesClear(moment);
      await shoot(page, 'streak-widest', width);
    });

    test('a finished book with a streak and shares: the book moment carries both badges', async ({ page }) => {
      const send = await goLobby(page);
      await send('checkin', checkin('Emma', { bookDone: 'Hang Glider', streak: 12, sharesGained: 4 }));
      const moment = page.locator('.checkin.book-done');
      await expect(moment.locator('.checkin__streak')).toHaveText('12 WEEKS IN A ROW!');
      await expect(moment.locator('.checkin__shares')).toHaveText('+4 SHARES!');
      await expect(moment.locator('.checkin__line--book')).toHaveText('FINISHED THE HANG GLIDER BOOK!');
      await expectBadgesClear(moment);
      await shoot(page, 'book-streak-shares', width);
    });

    test('a finished book on a birthday week is ONE moment: the book (the birthday gives way)', async ({ page }) => {
      const send = await goLobby(page);
      await send('checkin', checkin('Emma', { bookDone: 'Hang Glider', isBirthday: true }));
      const moment = page.locator('.checkin.book-done');
      await expect(moment).toBeVisible();
      await expect(moment.locator('.checkin__sticker--birthday')).toHaveCount(0);
      await expect(moment).not.toContainText(/birthday/i);
      await shoot(page, 'book-and-birthday', width);
    });
  });
}
