// Screens stay awake during a game (SPEC N-11 to N-13; ARCHITECTURE AD-19).
// Each test replaces the browser's Wake Lock API and/or video playback before the page
// loads, then checks which path the app took.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

type Mode = { lock: 'grant' | 'missing'; video: 'play' | 'refuse' };

/** Counts wake-lock requests and video plays in `window.__wake`. */
async function stubWake(page: Page, mode: Mode) {
  await page.addInitScript((m: Mode) => {
    const w = window as unknown as { __wake: { requests: number; plays: number } };
    w.__wake = { requests: 0, plays: 0 };
    if (m.lock === 'grant') {
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: {
          request: async () => {
            w.__wake.requests++;
            return { release: async () => {}, addEventListener: () => {} };
          },
        },
      });
    } else {
      // As on a plain-HTTP page, where browsers don't offer the API.
      Object.defineProperty(Navigator.prototype, 'wakeLock', {
        configurable: true,
        get: () => undefined,
      });
      Object.defineProperty(window, 'isSecureContext', { configurable: true, get: () => false });
    }
    HTMLMediaElement.prototype.play = function () {
      w.__wake.plays++;
      return m.video === 'play'
        ? Promise.resolve()
        : Promise.reject(new DOMException('blocked', 'NotAllowedError'));
    };
  }, mode);
}

const wakeCounts = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __wake: { requests: number; plays: number } }).__wake,
  );

test('a phone in a game asks for a wake lock (N-11)', async ({ game }) => {
  const ann = await game.join('Ann', {
    before: (p) => stubWake(p, { lock: 'grant', video: 'play' }),
  });
  await expect.poll(async () => (await wakeCounts(ann)).requests).toBeGreaterThan(0);
  expect((await wakeCounts(ann)).plays).toBe(0);
  await expect(ann.locator('.wake-hint')).toHaveCount(0);
});

test('without the Wake Lock API (plain HTTP), the phone plays the silent video (N-11)', async ({
  game,
}) => {
  const ann = await game.join('Ann', {
    before: (p) => stubWake(p, { lock: 'missing', video: 'play' }),
  });
  await expect.poll(async () => (await wakeCounts(ann)).plays).toBeGreaterThan(0);
  await expect(ann.locator('.wake-hint')).toHaveCount(0);
});

test('when nothing works, the phone shows the auto-lock hint and still plays (N-13)', async ({
  game,
}) => {
  const ann = await game.join('Ann', {
    before: (p) => stubWake(p, { lock: 'missing', video: 'refuse' }),
  });
  await expect(ann.locator('.wake-hint')).toContainText('Turn off auto-lock');
  await game.noBonus();
  await game.start();
  await game.pick(0);
  await game.show();
  await game.buzz('Ann'); // the game is unaffected
  await expect(game.panel.getByText('Ann is answering')).toBeVisible();
});

test('the display asks for a wake lock too (N-12)', async ({ game }) => {
  await stubWake(game.display, { lock: 'grant', video: 'play' });
  await game.display.reload(); // the host session resumes with the stub in place
  await expect(game.display.locator('.join-code')).toHaveText(game.code);
  await expect.poll(async () => (await wakeCounts(game.display)).requests).toBeGreaterThan(0);
});
