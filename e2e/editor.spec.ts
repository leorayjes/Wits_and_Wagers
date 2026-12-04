// In-app question editor (SPEC C-13, C-12, C-14, C-15, R-13).
import { approve, expect, showHostCode, test, tryHostCode } from './fixtures';

const tag = () => Math.random().toString(36).slice(2, 7);

test('writes a new set in the app and plays it (C-13)', async ({ game }) => {
  const name = `Written ${tag()}`;
  await game.panel.getByRole('button', { name: 'New set' }).click();
  const editor = game.display.locator('.editor');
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
  const editor = game.display.locator('.editor');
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
  const editor = game.display.locator('.editor');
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

test('adds questions to an existing set, and they are there next time (C-13)', async ({ game }) => {
  // An existing imported set with one question.
  const name = `Grows ${tag()}`;
  await game.panel.getByRole('button', { name: 'New set' }).click();
  let editor = game.display.locator('.editor');
  await editor.getByLabel('Set name', { exact: true }).fill(name);
  await editor.getByLabel('Category name', { exact: true }).fill('Oceans');
  await editor.getByLabel('Question', { exact: true }).fill('Which ocean is the largest?');
  await editor.getByLabel('Answer', { exact: true }).fill('The Pacific');
  await editor.getByRole('button', { name: 'Save set' }).click();
  await expect(game.panel.getByText(`Saved "${name}".`)).toBeVisible();
  const entry = game.panel.locator('details', { hasText: name });
  await expect(entry.locator('summary')).toContainText('1 question');

  // Edit it and add a second question to the same category.
  if ((await entry.getAttribute('open')) === null) await entry.locator('summary').click();
  await entry.getByRole('button', { name: 'Edit' }).click();
  editor = game.display.locator('.editor');
  await expect(editor.getByRole('heading', { name: 'Edit set' })).toBeVisible();
  await expect(editor.getByLabel('Question', { exact: true })).toHaveValue(
    'Which ocean is the largest?',
  );
  await editor.getByRole('button', { name: '+ Question' }).click();
  await editor.getByLabel('Question', { exact: true }).nth(1).fill('Which ocean is the smallest?');
  await editor.getByLabel('Answer', { exact: true }).nth(1).fill('The Arctic');
  await expect(editor.getByLabel('Points', { exact: true }).nth(1)).toHaveValue('200');
  await editor.getByRole('button', { name: 'Save set' }).click();
  await expect(game.panel.getByText(`Saved "${name}".`)).toBeVisible();

  // Same set (not a copy), now with two questions, and both are there when reopened.
  await expect(game.panel.locator('details', { hasText: name })).toHaveCount(1);
  await expect(entry.locator('summary')).toContainText('2 questions');
  // The list redraws after the editor closes, so expand the set again if needed.
  if ((await entry.getAttribute('open')) === null) await entry.locator('summary').click();
  await expect(entry.locator('label', { hasText: 'Oceans' })).toContainText('(2)');
  await entry.getByRole('button', { name: 'Edit' }).click();
  await expect(game.display.locator('.editor').getByLabel('Answer', { exact: true })).toHaveCount(
    2,
  );
});

test('locks a set open in the editor against another host, until it is saved or closed (C-14)', async ({
  game,
  browser,
}) => {
  const name = `Locked ${tag()}`;
  await game.panel.getByRole('button', { name: 'New set' }).click();
  let editor = game.display.locator('.editor');
  await editor.getByLabel('Set name', { exact: true }).fill(name);
  await editor.getByLabel('Question', { exact: true }).fill('Which is the tallest mountain?');
  await editor.getByLabel('Answer', { exact: true }).fill('Everest');
  await editor.getByRole('button', { name: 'Save set' }).click();
  await expect(game.panel.getByText(`Saved "${name}".`)).toBeVisible();

  // A second host runs another game on the same server.
  const other = await (
    await browser.newContext({ viewport: { width: 1280, height: 800 } })
  ).newPage();
  await other.goto('/');
  await other.getByText('Hosting a game? Start here').click();
  await other.getByRole('button', { name: 'Create game' }).click();
  const theirs = other.locator('.display-controls details', { hasText: name });
  await theirs.locator('summary').click();
  await expect(theirs.getByRole('button', { name: 'Edit' })).toBeVisible();

  // The first host opens it: the second sees it being edited, with no Edit or Delete.
  const mine = game.panel.locator('details', { hasText: name });
  if ((await mine.getAttribute('open')) === null) await mine.locator('summary').click();
  await mine.getByRole('button', { name: 'Edit' }).click();
  editor = game.display.locator('.editor');
  await expect(theirs.locator('.badge.editing')).toHaveText('being edited');
  await expect(theirs.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(theirs.getByRole('button', { name: 'Delete' })).toHaveCount(0);

  // Saving frees it, and the second host opens the saved version.
  await editor.getByLabel('Answer', { exact: true }).fill('Mount Everest');
  await editor.getByRole('button', { name: 'Save set' }).click();
  await expect(game.panel.getByText(`Saved "${name}".`)).toBeVisible();
  await expect(theirs.locator('.badge.editing')).toHaveCount(0);
  await theirs.getByRole('button', { name: 'Edit' }).click();
  const theirEditor = other.locator('.editor');
  await expect(theirEditor.getByLabel('Answer', { exact: true })).toHaveValue('Mount Everest');

  // Now the first host sees it locked, until the second cancels.
  const mineAgain = game.panel.locator('details', { hasText: name });
  await expect(mineAgain.locator('.badge.editing')).toBeVisible();
  await theirEditor.getByRole('button', { name: 'Cancel' }).click();
  await expect(mineAgain.locator('.badge.editing')).toHaveCount(0);
  if ((await mineAgain.getAttribute('open')) === null) await mineAgain.locator('summary').click();
  await expect(mineAgain.getByRole('button', { name: 'Edit' })).toBeVisible();
  await other.context().close();
});

test('fills the screen, keeps Save in view, and marks categories with errors (C-15)', async ({
  game,
}) => {
  const starter = game.panel.locator('details', { hasText: 'Starter Set' }).first();
  if ((await starter.getAttribute('open')) === null) await starter.locator('summary').click();
  await starter.getByRole('button', { name: 'Copy' }).click();
  const editor = game.display.getByRole('dialog', { name: 'New set' });

  // The whole screen, not the side panel.
  const box = (await editor.boundingBox())!;
  const screen = game.display.viewportSize()!;
  expect(box.width).toBe(screen.width);
  expect(box.height).toBe(screen.height);
  await expect(game.panel.locator('.editor')).toHaveCount(0);

  // An outline lists every category; break the last one's first answer and save.
  const outline = editor.getByRole('navigation', { name: 'Categories in this set' });
  await expect(outline.locator(':scope > ol > li')).toHaveCount(6);
  const last = editor.locator('.editor-category').last();
  await last.getByLabel('Answer', { exact: true }).first().fill('');
  await editor.locator('.editor-categories').evaluate((el) => (el.scrollTop = el.scrollHeight));
  const save = editor.getByRole('button', { name: 'Save set' });
  await expect(save).toBeInViewport();
  await save.click();

  // The reason stays in view, and the outline marks the category, which it jumps to.
  await expect(editor.locator('.editor-problem')).toBeInViewport();
  await expect(outline.locator('.editor-error-mark')).toHaveCount(1);
  await expect(
    outline.locator(':scope > ol > li').last().locator('.editor-error-mark'),
  ).toBeVisible();
  await editor.locator('.editor-categories').evaluate((el) => (el.scrollTop = 0));
  await outline.locator(':scope > ol > li').last().getByRole('button').first().click();
  await expect(last.getByLabel('Answer', { exact: true }).first()).toBeInViewport();

  // Cancel goes back to setup, and the page scrolls again.
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await expect(editor).toHaveCount(0);
  await expect(game.panel.getByRole('button', { name: 'New set' })).toBeVisible();
  expect(await game.display.evaluate(() => document.body.style.overflow)).toBe('');
});

test('a request for the controls shows over the editor, and approving it closes the editor (C-15, R-13)', async ({
  game,
  browser,
}) => {
  const hostCode = await showHostCode(game.display, 'Host code');
  await game.panel.getByRole('button', { name: 'New set' }).click();
  const editor = game.display.getByRole('dialog', { name: 'New set' });
  await expect(editor).toBeVisible();

  const controller = await tryHostCode(browser, hostCode);
  await expect(controller.getByText('Waiting for the host to approve')).toBeVisible();
  // Clickable over the editor: Playwright refuses to click a covered button.
  await approve(game.display, /Another device is asking/);
  await expect(controller.locator('.controller')).toBeVisible();
  await expect(editor).toHaveCount(0);
  await expect(game.display.getByText('Controls are on another device')).toBeVisible();
  await controller.context().close();
});
