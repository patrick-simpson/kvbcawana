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
