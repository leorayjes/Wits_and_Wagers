// End-of-game stats cards and awards in real browsers (SPEC G-22 to G-25).
import { expect, test } from './fixtures';

test('each phone shows its own card; the display shows every card in standing order (G-22, G-23, G-25)', async ({
  game,
}) => {
  await game.join('Ann');
  await game.join('Bob');
  await game.join('Cat');
  await game.noBonus();
  // One award each at most (G-25).
  const cap = game.panel.getByLabel(/Awards per player/);
  await cap.selectOption('1');
  await expect(cap).toHaveValue('1');
  await game.start();

  await game.pick(0); // a 200
  await game.show();
  await game.buzz('Ann');
  await game.judge(true);
  await game.pick(1); // another 200
  await game.show();
  await game.buzz('Bob');
  await game.judge(false);
  await game.panel.getByRole('button', { name: 'End game' }).click(); // confirmed by the fixture

  // The display: every card, first place on the left (G-23).
  const cards = game.display.locator('.final-results .stats-card');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toHaveAccessibleName("Ann's card");
  const [first, second] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  expect(first!.x).toBeLessThan(second!.x);
  await expect(cards.nth(0).locator('.stats-place')).toHaveText('1st');
  await expect(cards.nth(0).locator('.stats-awards li')).toHaveCount(1);
  await expect(cards.nth(0).locator('.stats-awards')).toContainText('Champion');
  await expect(cards.nth(0).locator('.stats-awards')).toContainText('Highest score: 200');
  await expect(cards.nth(0)).toContainText('Right / wrong1 / 0');
  for (const i of [1, 2]) await expect(cards.nth(i).locator('.stats-awards li')).toHaveCount(1);
  const bob = game.display.getByRole('article', { name: "Bob's card" });
  await expect(bob).toContainText('Right / wrong0 / 1');

  // Each phone: its own card only.
  for (const name of ['Ann', 'Bob', 'Cat']) {
    const phone = game.phones[name]!;
    await expect(phone.locator('.stats-card')).toHaveCount(1);
    await expect(phone.locator('.stats-card')).toHaveAccessibleName(`${name}'s card`);
    await expect(phone.locator('.stats-card .stats-awards li')).toHaveCount(1);
  }
  // Nobody buzzed or answered: Cat has dashes, and an award all the same (G-26).
  const cat = game.phones.Cat!.locator('.stats-card');
  await expect(cat).toContainText('Quickest buzz—');
  await expect(cat.locator('.stats-awards li')).toHaveCount(1);
});
