// Core game in real browsers (SPEC R-3 to R-9, R-11, R-13, G-1 to G-15, N-5, N-6).
import { approve, expect, showHostCode, test, tryHostCode } from './fixtures';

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
  await game.expectScores({ Ann: 900, Bob: 500 }); // on top of the 500 bank (G-27)
});

test('a second device becomes the controller; the shared screen loses the answer (R-3, R-6)', async ({
  game,
  browser,
}) => {
  await game.join('Ann');
  const hostCode = await showHostCode(game.display, 'Host code');
  // The display is connected, so the new device asks and the display approves (R-13).
  const controller = await tryHostCode(browser, hostCode);
  await expect(controller.getByText('Waiting for the host to approve')).toBeVisible();
  await approve(game.display, /Another device is asking/);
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
  await game.noBonus();
  await game.start();
  await game.earn('Ann', 0); // a 200, on top of the 500 bank
  await ann.reload();
  await expect(ann.locator('.player-name')).toHaveText('Ann');
  await expect(ann.locator('.player-score')).toHaveText('700');
  await game.expectScores({ Ann: 700 }); // still one seat, not a second Ann
});

test('players start with the bank set in the lobby (G-27)', async ({ game }) => {
  const ann = await game.join('Ann');
  await expect(ann.locator('.player-score')).toHaveText('500'); // the default
  const bank = game.panel.getByLabel(/Starting bank/);
  await bank.selectOption('1000');
  await expect(bank).toHaveValue('1000');
  await expect(ann.locator('.player-score')).toHaveText('1,000');
  await game.start();
  await game.expectScores({ Ann: 1000 });
  const bob = await game.join('Bob'); // joining late gets the bank too
  await expect(bob.locator('.player-score')).toHaveText('1,000');
});

test('one host per game: another device gets the controls only if the host approves (R-11, R-13)', async ({
  game,
  browser,
}) => {
  const hostCode = await showHostCode(game.display, 'Host code');
  const first = await tryHostCode(browser, hostCode);
  await approve(game.display, /Another device is asking/);
  await expect(first.locator('.controller')).toBeVisible();
  await expect(game.display.getByText('Controls are on another device')).toBeVisible();

  // While the controller is connected, the code alone isn't enough: it declines.
  const second = await tryHostCode(browser, hostCode);
  await expect(second.getByText('Waiting for the host to approve')).toBeVisible();
  await approve(first, /Another device is asking/, 'Decline');
  await expect(second.getByText('The host declined.')).toBeVisible();

  // The second device asks again and the controller approves: the first is signed out.
  await second.getByRole('button', { name: 'Join as controller' }).click();
  await approve(first, /this device leaves it/);
  await expect(second.locator('.controller')).toBeVisible();
  await expect(first.getByText('Another device took over hosting this game.')).toBeVisible();
  await first.context().close();
  await second.context().close();
});

test('the display asks the controller for its controls back; asking can be cancelled (R-13)', async ({
  game,
  browser,
}) => {
  const hostCode = await showHostCode(game.display, 'Host code');
  const ctl = await tryHostCode(browser, hostCode);
  await approve(game.display, /Another device is asking/);
  await expect(ctl.locator('.controller')).toBeVisible();

  // Asking, then cancelling, clears the controller's prompt.
  await game.display.getByRole('button', { name: 'Ask for them' }).click();
  await expect(game.display.getByText('Waiting for the controller to approve')).toBeVisible();
  await expect(ctl.getByRole('alertdialog')).toContainText('The display is asking');
  await game.display.getByRole('button', { name: 'Cancel' }).click();
  await expect(ctl.getByRole('alertdialog')).toHaveCount(0);
  await expect(game.display.getByText('Controls are on another device')).toBeVisible();

  // Asking again, and approving, puts the controls back on the display.
  await game.display.getByRole('button', { name: 'Ask for them' }).click();
  await approve(ctl, /The display is asking/);
  await expect(game.panel).toBeVisible();
  await expect(ctl.getByText('Another device took over hosting this game.')).toBeVisible();
  await ctl.context().close();
});
