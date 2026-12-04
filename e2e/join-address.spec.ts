// Picking the join address in the lobby (SPEC R-14; ARCHITECTURE AD-31).
import { expect, test } from './fixtures';

test('the host picks the join address; the QR follows it and phones can use it (R-14)', async ({
  game,
}) => {
  const address = game.display.locator('.join-url');
  const qr = game.display.locator('.join-qr img').first();
  // The test server sets PUBLIC_URL, which comes first; this machine's adapters follow it.
  await expect(address).toHaveText('127.0.0.1:3457');

  const picker = game.panel.getByLabel('Join address');
  const options = picker.locator('option');
  expect(await options.count()).toBeGreaterThan(1);
  await expect(options.first()).toHaveText('PUBLIC_URL: 127.0.0.1:3457');

  // Pick one of the adapters instead.
  const lan = (await options.nth(1).getAttribute('value'))!;
  await picker.selectOption(lan);
  const shown = lan.replace(/^https?:\/\//, '');
  await expect(address).toHaveText(shown);
  await expect(qr).toHaveAttribute('alt', `QR code to join: ${lan}/?code=${game.code}`);
  await expect(picker).toHaveValue(lan);

  // The pick belongs to the lobby, so it outlives a reload of the display.
  await game.display.reload();
  await expect(address).toHaveText(shown);

  // A phone that scans it reaches the game at that address.
  await game.join('Ann', { at: lan });
  await expect(game.display.getByText('Players 1 / 5')).toBeVisible();
});
