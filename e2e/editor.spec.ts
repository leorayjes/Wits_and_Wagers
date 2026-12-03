// In-app question editor (SPEC C-13, C-12).
import { expect, test } from './fixtures';

const tag = () => Math.random().toString(36).slice(2, 7);

test('writes a new set in the app and plays it (C-13)', async ({ game }) => {
  const name = `Written ${tag()}`;
  await game.panel.getByRole('button', { name: 'New set' }).click();
  const editor = game.panel.locator('.editor');
  await editor.getByLabel('Set name', { exact: true }).fill(name);
  await editor.getByLabel('Category name', { exact: true }).fill('Planets');
  await editor.getByLabel('Question', { exact: true }).fill('Which planet is the largest?');
  await editor.getByLabel('Answer', { exact: true }).fill('Jupiter');
  await editor.getByLabel('Points', { exact: true }).fill('300');
  await editor.getByRole('button', { name: 'Save set' }).click();
  await expect(game.panel.getByText(`Saved "${name}".`)).toBeVisible();

  // It joins the library like an import, and can be picked for the board.
  const entry = game.panel.locator('details', { hasText: name });
  await expect(entry.locator('.badge')).toHaveText('imported');
  await game.clearDefaultBoard();
  await entry.locator('summary').click();
  await game.setChecked(/^Planets \(/, true, entry);
  await game.join('Ann');
  await game.start();
  await expect(game.display.locator('.board-head').first()).toContainText('Planets');
});

test('marks the field the server rejects, and saves once fixed (C-13, C-4)', async ({ game }) => {
  await game.panel.getByRole('button', { name: 'New set' }).click();
  const editor = game.panel.locator('.editor');
  await editor.getByLabel('Set name', { exact: true }).fill(`Fix me ${tag()}`);
  await editor.getByLabel('Question', { exact: true }).fill('A question with no answer');
  await editor.getByRole('button', { name: 'Save set' }).click();
  await expect(editor.locator('.error')).toContainText('categories.0.questions.0.answer');
  await expect(editor.getByLabel('Answer', { exact: true })).toHaveClass(/invalid/);

  await editor.getByLabel('Answer', { exact: true }).fill('Now it has one');
  await editor.getByRole('button', { name: 'Save set' }).click();
  await expect(game.panel.getByText(/^Saved "Fix me/)).toBeVisible();
});

test('copies a built-in set into an editable one, leaving the original alone (C-13)', async ({
  game,
}) => {
  const starter = game.panel.locator('details', { hasText: 'Starter Set' }).first();
  // Already open when its categories are ticked; only expand it if it's closed.
  if ((await starter.getAttribute('open')) === null) await starter.locator('summary').click();
  await starter.getByRole('button', { name: 'Copy' }).click();
  const editor = game.panel.locator('.editor');
  await expect(editor.getByRole('heading', { name: 'New set' })).toBeVisible();
  const name = `Starter ${tag()}`;
  await editor.getByLabel('Set name', { exact: true }).fill(name);
  await expect(editor.getByLabel('Category name', { exact: true })).toHaveCount(6);
  await editor.getByRole('button', { name: 'Save set' }).click();
  await expect(game.panel.getByText(`Saved "${name}".`)).toBeVisible();
  // The built-in set still offers Copy, not Edit or Delete.
  await expect(starter.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(starter.getByRole('button', { name: 'Delete' })).toHaveCount(0);
});
