// Restart and replay (SPEC G-18, G-19, G-20).
import { expect, test, type Table } from './fixtures';

/** Plays the first 200 question with Ann answering right; returns its prompt. */
async function playFirst200(game: Table): Promise<string> {
  await game.pick(0);
  await game.show();
  const prompt = (await game.display.locator('.question-prompt').textContent())!.trim();
  await game.buzz('Ann');
  await game.judge(true);
  await expect(game.display.locator('.board-head').first()).toBeVisible();
  return prompt;
}

test('Play again keeps players and settings, resets scores, and picks new questions (G-18, G-19)', async ({
  game,
}) => {
  // Animals (Nature & Space) has three questions at every value.
  await game.clearDefaultBoard();
  await game.panel.locator('summary', { hasText: 'Nature & Space' }).click();
  await game.setChecked(/^Animals \(/, true);
  await game.noBonus();
  await game.join('Ann');
  await game.start();
  const first = await playFirst200(game);
  await game.expectScores({ Ann: 700 }); // on top of the 500 bank

  await game.panel.getByRole('button', { name: 'End game' }).click(); // confirm accepted
  await game.panel.getByRole('button', { name: 'Play again' }).click();
  await expect(game.display.locator('.join-code')).toHaveText(game.code); // back in the lobby
  await expect(game.panel.locator('.repeat-warning')).toHaveCount(0); // new questions remain
  await expect(game.panel.getByLabel(/^Animals \(/)).toBeChecked(); // settings kept
  await game.expectScores({ Ann: 500 }); // back to the bank (G-27)

  await game.start();
  const second = await playFirst200(game);
  expect(second).not.toBe(first);
});

test('Restart mid-game warns when a category has run out of new questions (G-18, G-19)', async ({
  game,
}) => {
  await game.noBonus();
  await game.join('Ann');
  await game.start();
  await playFirst200(game); // Science 200: the starter set has only one per value
  await game.panel.getByRole('button', { name: 'Restart' }).click(); // confirm accepted
  await expect(game.panel.locator('.repeat-warning')).toContainText('Science');
});

test('a new lobby warns about questions an earlier lobby played (G-20)', async ({
  game,
  browser,
}) => {
  await game.noBonus();
  await game.join('Ann');
  await game.start();
  await playFirst200(game); // Science 200: the starter set has only one per value
  await game.panel.getByRole('button', { name: 'End game' }).click(); // confirm accepted

  // A different host starts a fresh lobby on the same server: the history is the server's.
  const other = await (
    await browser.newContext({ viewport: { width: 1280, height: 800 } })
  ).newPage();
  await other.goto('/');
  await other.getByText('Hosting a game? Start here').click();
  await other.getByRole('button', { name: 'Create game' }).click();
  await expect(other.locator('.display-controls .repeat-warning')).toContainText('Science');
  await other.context().close();
});
