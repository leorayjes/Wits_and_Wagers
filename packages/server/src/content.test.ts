import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadQuestionSet } from './content';

const starter = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../content/starter.json',
);

describe('starter question set (C-3)', () => {
  it('is valid and fills a 6 × 5 board', async () => {
    const set = await loadQuestionSet(starter);
    expect(set.categories).toHaveLength(6);
    for (const c of set.categories) {
      expect(c.questions.map((q) => q.value)).toEqual([200, 400, 600, 800, 1000]);
    }
  });
});
