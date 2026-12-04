// Sound on a reloaded display where the browser allows autoplay (SPEC G-21; ARCHITECTURE AD-30).
import { expect, test } from './fixtures';

// As on a TV machine started with the kiosk flag, or with autoplay allowed for the site.
test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test('a reloaded display has sound with no tap at all (G-21)', async ({ game }) => {
  await game.display.reload();
  await expect(game.display.locator('.join-code')).toHaveText(game.code);
  // The display starts audio itself; it used to wait for the button.
  await expect(game.display.getByRole('button', { name: 'Sound off: tap to turn on' })).toHaveCount(
    0,
  );
});
