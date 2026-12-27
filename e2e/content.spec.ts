// Question library and setup in real browsers (SPEC C-4 to C-11).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from './fixtures';

/** A one-question set with an id unique to this run, so parallel tests don't collide. */
function setFile(dir: string, tag: string) {
  const id = `e2e-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const name = `E2E ${tag} ${id.slice(-6)}`;
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.json`);
  writeFileSync(
    file,
    JSON.stringify({
      schemaVersion: 1,
      id,
      name,
      categories: [
        {
          id: 'colors',
          name: 'Colors',
          questions: [
            { id: 'sky', prompt: 'What color is a clear daytime sky?', answer: 'Blue', value: 300 },
          ],
        },
      ],
    }),
  );
  return { id, name, file };
}

test('imports, exports, mixes in a sub-category column, and reveals a bonus (C-4 to C-8)', async ({
  game,
}, testInfo) => {
  const set = setFile(testInfo.outputDir, 'bonus');
  await game.panel.locator('input[type=file]').setInputFiles(set.file);
  await expect(game.panel.getByText(`Imported "${set.name}".`)).toBeVisible();

  // Replace the default board with one sub-category and the imported category (C-5, C-8).
  await game.clearDefaultBoard();
  await game.panel.locator('summary', { hasText: 'Nature & Space' }).click();
  await game.setChecked(/^Birds \(/, true);
  const imported = game.panel.locator('details', { hasText: set.name });
  await imported.locator('summary').click();
  await game.setChecked(/^Colors \(/, true, imported); // other runs' imports share the name
  await expect(game.panel.getByText('2 / 8')).toBeVisible();

  // Every question a bonus, worth 3× (C-6).
  const more = game.panel.getByRole('button', { name: 'More bonus questions' });
  for (let n = 2; n <= 10; n++) {
    await more.click();
    await expect(game.panel.locator('.stepper-value')).toHaveText(String(n));
  }
  await game.panel.getByLabel('Worth').selectOption('3');

  // Export downloads the set as JSON (C-4).
  const download = game.display.waitForEvent('download');
  await imported.getByRole('button', { name: 'Export' }).click();
  expect((await download).suggestedFilename()).toBe(`${set.id}.json`);

  await game.join('Ann');
  await game.start();
  await expect(game.display.locator('.board-head').first()).toContainText('Animals');
  await expect(game.display.locator('.board-head').first()).toContainText('Birds');

  // The bonus stays hidden until picked, then shows face × multiplier (C-7).
  await expect(game.display.locator('.bonus-reveal')).toHaveCount(0);
  await game.pick(0); // Birds 200
  await expect(game.display.locator('.bonus-reveal')).toContainText('×3 = 600');
  await game.show();
  await game.buzz('Ann');
  await game.judge(true);
  await game.expectScores({ Ann: 1100 }); // 600 on top of the 500 bank
});

test('shows why a bad file was rejected, and deletes an imported set (C-4, C-11)', async ({
  game,
}, testInfo) => {
  mkdirSync(testInfo.outputDir, { recursive: true });
  const bad = path.join(testInfo.outputDir, 'bad.json');
  writeFileSync(bad, JSON.stringify({ schemaVersion: 2, id: 'bad', name: 'Bad', categories: [] }));
  await game.panel.locator('input[type=file]').setInputFiles(bad);
  await expect(game.panel.getByText(/not a valid question set/)).toBeVisible();

  const set = setFile(testInfo.outputDir, 'delete');
  await game.panel.locator('input[type=file]').setInputFiles(set.file);
  await expect(game.panel.getByText(`Imported "${set.name}".`)).toBeVisible();
  const entry = game.panel.locator('details', { hasText: set.name });
  await entry.locator('summary').click();
  await entry.getByRole('button', { name: 'Delete' }).click(); // the confirm is accepted
  await expect(game.panel.getByText(`Deleted "${set.name}".`)).toBeVisible();
  await expect(entry).toHaveCount(0);
  // Built-in sets have no Delete button.
  await expect(
    game.panel
      .locator('details', { hasText: 'Starter Set' })
      .getByRole('button', { name: 'Delete' }),
  ).toHaveCount(0);
});

test('Deselect all clears categories and sub-categories from every set (C-5, C-8)', async ({
  game,
}, testInfo) => {
  const deselect = game.panel.getByRole('button', { name: 'Deselect all' });
  const nature = game.panel.locator('details', { hasText: 'Nature & Space' }).first();
  await nature.locator('summary').click();
  await game.setChecked(/^Birds \(/, true, nature);
  await expect(game.panel.getByText('7 / 8')).toBeVisible(); // with the default six
  await game.display.screenshot({ path: testInfo.outputPath('before.png') });

  await deselect.click();
  await expect(game.panel.getByText('0 / 8')).toBeVisible();
  await expect(game.panel.locator('.setup-categories input:checked')).toHaveCount(0);
  await expect(deselect).toBeDisabled();
  await game.display.screenshot({ path: testInfo.outputPath('after.png') });
});
