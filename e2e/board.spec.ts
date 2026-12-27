// The board's column titles in a real browser (SPEC G-2, C-8, N-8).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Titles that spill out of their tile, or that break in the middle of a word. */
function badTitles(display: Page): Promise<string[]> {
  return display.locator('.board-head').evaluateAll((heads) =>
    heads
      .filter((head) => {
        const tile = head.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(head);
        const spills = [...text.getClientRects()].some(
          (r) =>
            r.top < tile.top ||
            r.bottom > tile.bottom ||
            r.left < tile.left ||
            r.right > tile.right,
        );
        // A word on one line has one rectangle; a broken one has more.
        const nodes = document.createTreeWalker(head, NodeFilter.SHOW_TEXT);
        let broken = false;
        while (nodes.nextNode()) {
          for (const word of nodes.currentNode.textContent!.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(nodes.currentNode, word.index);
            range.setEnd(nodes.currentNode, word.index + word[0].length);
            if (range.getClientRects().length > 1) broken = true;
          }
        }
        return spills || broken;
      })
      .map((head) => head.textContent!),
  );
}

test('long column titles fit their tiles at any screen size (G-2, C-8)', async ({
  game,
}, testInfo) => {
  await game.clearDefaultBoard();
  const literature = game.panel.locator('details', { hasText: 'Literature' }).first();
  await literature.locator('summary').click();
  for (const book of [
    'Red Rising',
    'Project Hail Mary',
    'The God of the Woods',
    'Babel',
    "Burn Down Master's House",
    'The Butcher and the Wren',
    'Best Offer Wins',
    'Remarkably Bright Creatures',
  ]) {
    await game.setChecked(new RegExp(`^${book} \\(`), true, literature);
  }
  await game.join('Ann');
  await game.start();
  await expect(game.display.locator('.board-head')).toHaveCount(8);

  // Beside the controls, then on its own; the board refits as the window changes.
  for (const controls of [true, false]) {
    if (!controls) await game.display.getByRole('button', { name: 'Hide controls' }).click();
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 1920, height: 1080 },
      { width: 1366, height: 600 },
      { width: 1280, height: 720 },
    ]) {
      await game.display.setViewportSize(viewport);
      const name = `${viewport.width}x${viewport.height}${controls ? '-controls' : ''}`;
      await expect
        .poll(() => badTitles(game.display), { message: name, timeout: 3000 })
        .toEqual([]);
      await game.display.screenshot({ path: testInfo.outputPath(`${name}.png`) });
    }
  }
});
