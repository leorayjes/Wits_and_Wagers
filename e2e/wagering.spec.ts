// Wagering in real browsers (SPEC W-1 to W-13, G-9, G-14 to G-16, N-19).
import type { Page } from '@playwright/test';
import { expect, test, type Table } from './fixtures';

/**
 * Three players with 400 points each, earned on the 400s of the last three columns. A used
 * cell leaves the clickable cells, so cell 9 is the next unused 400 each time.
 */
async function wageringGame(game: Table, steals: boolean) {
  await game.setChecked(/^Steals/, steals);
  await game.setChecked(/^Wagering/, true);
  await game.panel.getByLabel('Betting time').selectOption('10');
  await expect(game.panel.getByLabel('Betting time')).toHaveValue('10');
  if (steals) {
    // A short queue keeps the suite quick and exercises the setting (G-17).
    await game.panel.getByLabel(/Queue for #2/).selectOption('2');
    await expect(game.panel.getByLabel(/Queue for #2/)).toHaveValue('2');
  }
  await game.noBonus(); // exact caps and scores below
  for (const name of ['Ann', 'Bob', 'Cat']) await game.join(name);
  await game.start();
  await game.earn('Ann', 9);
  await game.earn('Bob', 9);
  await game.earn('Cat', 9);
}

test('the queue settles #2, bets lock, the timer closes betting, and the steal is capped (G-16, W-1 to W-13)', async ({
  game,
}) => {
  await wageringGame(game, true);
  await game.pick(6); // Science 400: bet cap 200
  await game.show();
  await game.buzz('Ann');
  await expect(game.display.locator('.question-status')).toContainText('Queue open for #2');
  await expect(game.panel.getByRole('button', { name: /close question/i })).toHaveCount(0); // G-15

  await game.phones
    .Bob!.getByRole('button', { name: /queue open for #2/i })
    .dispatchEvent('pointerdown');
  const bob = game.phones.Bob!;
  await expect(bob.locator('.wager-form')).toBeVisible();
  await expect(game.phones.Cat!.locator('.buzzer-live')).toHaveCount(0); // queue closed

  await bob.getByRole('button', { name: 'Wrong' }).click();
  await bob.getByRole('button', { name: 'Max' }).click();
  await bob.getByRole('button', { name: 'Place bet (final)' }).click();
  await expect(bob.locator('.wager-locked')).toContainText('200 on Wrong');
  await expect(bob.locator('.wager-form')).toHaveCount(0); // final (W-13)

  // Nobody else sees the bet while betting is open (W-6).
  await expect(game.display.locator('.question-status')).toContainText('1 / 2 in');
  for (const page of [game.display, game.phones.Ann!, game.phones.Cat!]) {
    await expect(page.locator('body')).not.toContainText('200 on Wrong');
  }

  // Cat never bets: the 10 s timer closes betting, and Cat's stake is 0 (W-7, W-12).
  await expect(game.panel.getByRole('button', { name: 'Wrong' })).toBeVisible({ timeout: 15_000 });
  await game.judge(false); // Ann wrong: Bob's bet wins +200
  await expect(game.display.locator('.settlement')).toContainText('Bob bet 200 on Wrong');
  await expect(bob.locator('.my-result')).toContainText('+200');
  await expect(game.panel.getByText('Bob is answering')).toBeVisible();
  await game.judge(true); // the one steal pays 400 − 200 (W-10)
  await game.expectScores({ Ann: 400, Bob: 800, Cat: 400 });

  // Once the game is over, the last bet results no longer cover the cards (G-23).
  await expect(game.display.locator('.settlement')).toBeVisible();
  await game.panel.getByRole('button', { name: 'End game' }).click();
  await expect(game.display.locator('.final-results')).toBeVisible();
  await expect(game.display.locator('.settlement')).toHaveCount(0);
});

test('with no second buzz, betting opens after 5 s and a miss ends the question (G-9, G-16)', async ({
  game,
}) => {
  await wageringGame(game, true);
  await game.pick(7);
  await game.show();
  await game.buzz('Cat');
  await expect(game.phones.Ann!.locator('.wager-form')).toBeVisible({ timeout: 10_000 });
  await expect(game.phones.Bob!.locator('.buzzer-live')).toHaveCount(0);
  await game.phones.Ann!.getByRole('button', { name: 'Pass' }).click();
  await game.phones.Bob!.getByRole('button', { name: 'Pass' }).click();
  await game.judge(false);
  await expect(game.display.locator('.board-head').first()).toBeVisible();
  await game.expectScores({ Ann: 400, Bob: 400, Cat: 400 });
});

test('steals off: betting opens at the first buzz; a 0 bet and Pass both pass (G-14, W-3, W-7)', async ({
  game,
}) => {
  await wageringGame(game, false);
  await game.pick(6);
  await game.show();
  await game.buzz('Ann');
  const bob = game.phones.Bob!;
  const cat = game.phones.Cat!;
  await expect(bob.locator('.wager-form')).toBeVisible();
  await expect(cat.locator('.wager-form')).toBeVisible();

  await bob.locator('.wager-form input[type=range]').fill('0');
  await bob.getByRole('button', { name: 'Bet 0 (pass)' }).click();
  await expect(bob.getByText('You passed')).toBeVisible();
  await cat.getByRole('button', { name: 'Pass' }).click();

  // Everyone is in, so betting closes at once (W-7).
  await expect(game.panel.getByRole('button', { name: 'Right' })).toBeVisible();
  await game.judge(false); // steals off: the question ends
  await expect(game.display.locator('.board-head').first()).toBeVisible();
  await game.expectScores({ Ann: 400, Bob: 400, Cat: 400 });
});

/** Moves a page's clock by `ms`, as if the phone's time were set wrong. */
const skewClock = (ms: number) => async (page: Page) => {
  await page.addInitScript((by) => {
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + by;
  }, ms);
};

test('countdowns agree across screens even when a phone clock is far off (N-19, W-12)', async ({
  game,
}) => {
  await game.setChecked(/^Steals/, false); // betting opens at the first buzz (W-1)
  await game.setChecked(/^Wagering/, true);
  await game.panel.getByLabel('Betting time').selectOption('30');
  await expect(game.panel.getByLabel('Betting time')).toHaveValue('30');
  await game.noBonus();
  await game.join('Ann');
  const bob = await game.join('Bob', { before: skewClock(30_000) }); // 30 s fast
  const cat = await game.join('Cat', { before: skewClock(-45_000) }); // 45 s slow
  await game.start();
  await game.earn('Bob', 9); // cell 9 is the next unused 400 each time
  await game.earn('Cat', 9);
  await game.pick(6);
  await game.show();
  await game.buzz('Ann');

  // Each screen counts to the server's deadline in the server's time, so they all show about
  // the same seconds left, from a full 30 s timer. Unsynced, Bob would show 0s and Cat 75s.
  const secondsOn = async (page: Page, scope: string) => {
    const text = await page.locator(`${scope} .countdown`).first().textContent();
    return Number(text!.replace('s', ''));
  };
  await expect(bob.locator('.player-betting .countdown')).toBeVisible();
  await expect(cat.locator('.player-betting .countdown')).toBeVisible();
  await expect(game.display.locator('.question-status .countdown')).toBeVisible();
  const shown = [
    await secondsOn(game.display, '.question-status'),
    await secondsOn(bob, '.player-betting'),
    await secondsOn(cat, '.player-betting'),
  ];
  for (const seconds of shown) {
    expect(seconds).toBeGreaterThanOrEqual(20);
    expect(seconds).toBeLessThanOrEqual(30);
  }
  expect(Math.max(...shown) - Math.min(...shown)).toBeLessThanOrEqual(1);
});
