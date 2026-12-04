// Sound on the display after a reload (SPEC G-21, G-10; ARCHITECTURE AD-30).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const soundOff = (page: Page) => page.getByRole('button', { name: 'Sound off: tap to turn on' });

/**
 * Holds this page to the rule browsers apply by default: audio may only start while a real
 * tap or key press is being handled. The test enforces it itself, because Playwright's own
 * checks count as user gestures and would let audio start.
 */
async function blockAudioUntilTap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let tapping = false;
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
      // Registered before the app's own listeners, so it runs first.
      window.addEventListener(
        type,
        (event) => {
          if (!event.isTrusted) return;
          tapping = true;
          setTimeout(() => (tapping = false), 0);
        },
        true,
      );
    }
    const Real = window.AudioContext;
    class Blocked extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        if (!tapping) void super.suspend();
      }
      override resume(): Promise<void> {
        return tapping ? super.resume() : new Promise<void>(() => undefined);
      }
    }
    window.AudioContext = Blocked;
  });
}

test('a reloaded display turns sound back on at the first tap or key anywhere (G-21)', async ({
  game,
}) => {
  // Creating the game was a tap, so sound is on (AD-10).
  await expect(soundOff(game.display)).toHaveCount(0);

  await blockAudioUntilTap(game.display);
  await game.display.reload();
  await expect(game.display.locator('.join-code')).toHaveText(game.code);
  await expect(soundOff(game.display)).toBeVisible();

  // Any tap does, not only the button: here, the join code.
  await game.display.locator('.join-code').click();
  await expect(soundOff(game.display)).toHaveCount(0);

  // And so does a key press.
  await game.display.reload();
  await expect(soundOff(game.display)).toBeVisible();
  await game.display.keyboard.press('a');
  await expect(soundOff(game.display)).toHaveCount(0);
});
