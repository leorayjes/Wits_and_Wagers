// Core game in real browsers (SPEC R-3 to R-9, G-1 to G-15, N-5, N-6).
import { expect, test } from './fixtures';

test('players join by QR link and play a question with one steal (R-9, G-3 to G-9)', async ({
  game,
}) => {
  // The lobby shows the QR, the address and the code (R-9).
  await expect(game.display.locator('.join-qr img').first()).toBeVisible();
  await game.join('Ann');
  await game.join('Bob');
  await expect(game.display.getByText('Players 2 / 5')).toBeVisible();
  await game.noBonus();
  await game.start();

  await game.pick(6); // Science 400
  // Picked but not shown: the shared screen has no prompt yet, and single-device controls
  // keep it hidden too (G-3).
  await expect(game.display.locator('.question-prompt')).toHaveCount(0);
  await expect(game.panel.locator('.question-text')).toHaveCount(0);
  await expect(game.phones.Ann!.locator('.buzzer-live')).toHaveCount(0); // not live yet (G-4)

  await game.show();
  await game.buzz('Bob');
  await expect(game.phones.Ann!.getByRole('button', { name: /queue open for #2/i })).toBeVisible();
  await game.buzz('Ann');
  await expect(game.panel.getByText('Bob is answering')).toBeVisible();

  await game.judge(false);
  await expect(game.panel.getByText('Ann is answering')).toBeVisible();
  await game.judge(true);
  await game.expectScores({ Ann: 400, Bob: 0 });
});

test('a second device becomes the controller; the shared screen loses the answer (R-3, R-6)', async ({
  game,
  browser,
}) => {
  await game.join('Ann');
  // Showing the host code opens the hand-over (R-11).
  await game.display.getByRole('button', { name: 'Host code' }).click();
  await expect(game.display.getByText('another device can take the controls')).toBeVisible();
  const hostCode = (await game.display.getByText(/Host code: /).textContent())!
    .replace('Host code: ', '')
    .trim();

  const controller = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  await controller.goto('/');
  await controller.getByText('Hosting a game? Start here').click();
  await controller.getByPlaceholder('ABCD2345').fill(hostCode);
  await controller.getByRole('button', { name: 'Join as controller' }).click();
  await expect(
    controller.locator('.controller').getByText('Controller', { exact: true }),
  ).toBeVisible();
  await expect(game.panel).toHaveCount(0); // display-only now

  await controller.getByRole('button', { name: 'Start game' }).click();
  await controller.locator('.board-row button.board-cell').first().click();
  await expect(controller.getByText('Answer', { exact: true })).toBeVisible();
  await expect(game.display.locator('body')).not.toContainText('Mars'); // Science 200's answer
  await controller.context().close();
});

test('Close appears only after the chosen delay with no buzz, and a buzz hides it (G-15, G-17)', async ({
  game,
}) => {
  await game.panel.getByLabel(/Close button/).selectOption('5');
  await expect(game.panel.getByLabel(/Close button/)).toHaveValue('5');
  await game.join('Ann');
  await game.start();
  await game.pick(0);
  await game.show();
  const shown = Date.now();
  const close = game.panel.getByRole('button', { name: /close question/i });
  await expect(
    game.panel.getByText('Close appears if nobody buzzes within 5 seconds.'),
  ).toBeVisible();
  await expect(close).toBeVisible({ timeout: 10_000 });
  expect(Date.now() - shown).toBeGreaterThanOrEqual(4_000); // not before the delay
  await game.buzz('Ann'); // players can still buzz
  await expect(close).toHaveCount(0);
});

test('a phone that reloads keeps its seat and score (N-5)', async ({ game }) => {
  const ann = await game.join('Ann');
  await game.start();
  await game.givePoints({ Ann: 300 });
  await ann.reload();
  await expect(ann.locator('.player-name')).toHaveText('Ann');
  await expect(ann.locator('.player-score')).toHaveText('300');
  await game.expectScores({ Ann: 300 }); // still one seat, not a second Ann
});

/** Opens a fresh device and tries to join with the host code. */
async function tryHostCode(browser: import('@playwright/test').Browser, hostCode: string) {
  const page = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  await page.goto('/');
  await page.getByText('Hosting a game? Start here').click();
  await page.getByPlaceholder('ABCD2345').fill(hostCode);
  await page.getByRole('button', { name: 'Join as controller' }).click();
  return page;
}

test('one host per game: a second device is refused until the host hands over (R-11)', async ({
  game,
  browser,
}) => {
  await game.display.getByRole('button', { name: 'Host code' }).click();
  await expect(game.display.getByText('another device can take the controls')).toBeVisible();
  const hostCode = (await game.display.getByText(/Host code: /).textContent())!
    .replace('Host code: ', '')
    .trim();
  const first = await tryHostCode(browser, hostCode);
  await expect(first.locator('.controller')).toBeVisible();
  await expect(game.display.getByText('Controls are on another device')).toBeVisible();

  // While the controller is connected, the code alone isn't enough.
  const second = await tryHostCode(browser, hostCode);
  await expect(second.getByText(/already has a host/)).toBeVisible();

  // The controller hands over; the second device takes the controls, and the first is signed out.
  await first.getByRole('button', { name: 'Hand over' }).click();
  await expect(first.getByText('another device can take the controls')).toBeVisible();
  await second.getByRole('button', { name: 'Join as controller' }).click();
  await expect(second.locator('.controller')).toBeVisible();
  await expect(first.getByText('Another device took over hosting this game.')).toBeVisible();
  await first.context().close();
  await second.context().close();
});
