import { describe, expect, it } from 'vitest';
import {
  allCategoryQuestions,
  columnKey,
  countQuestions,
  parentColumnKey,
  parseColumnKey,
  parseQuestionSet,
} from './questions';

const v1 = {
  schemaVersion: 1,
  id: 'test',
  name: 'Test',
  categories: [
    {
      id: 'c1',
      name: 'One',
      questions: [
        { id: 'q1', prompt: 'P1', answer: 'A1', value: 200 },
        { id: 'q2', prompt: 'P2', answer: 'A2', value: 400 },
      ],
    },
  ],
};

const v2 = {
  schemaVersion: 2,
  id: 'anime',
  name: 'Anime',
  categories: [
    {
      id: 'anime',
      name: 'Anime',
      subcategories: [
        {
          id: 'villains',
          name: 'Villains',
          questions: [{ id: 'v1', prompt: 'P', answer: 'A', value: 200 }],
        },
      ],
    },
  ],
};

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('parseQuestionSet (C-1, C-2, C-8, AD-9)', () => {
  it('migrates a v1 set to v2', () => {
    const result = parseQuestionSet(v1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.set.schemaVersion).toBe(2);
    expect(result.set.categories[0]?.subcategories).toEqual([]);
    expect(countQuestions(result.set)).toBe(2);
  });

  it('accepts a v2 set with sub-categories and no direct questions', () => {
    const result = parseQuestionSet(v2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const category = result.set.categories[0]!;
    expect(category.questions).toEqual([]);
    expect(allCategoryQuestions(category).map((q) => q.id)).toEqual(['v1']);
  });

  it('rejects an unknown schema version', () => {
    expect(parseQuestionSet({ ...v1, schemaVersion: 3 }).ok).toBe(false);
    expect(parseQuestionSet(null).ok).toBe(false);
  });

  it('rejects a category with neither questions nor sub-categories', () => {
    const bad = clone(v2);
    bad.categories[0]!.subcategories = [];
    expect(parseQuestionSet(bad).ok).toBe(false);
  });

  it('reports duplicate question ids across sub-categories, with a path', () => {
    const dup = clone(v2);
    dup.categories[0]!.subcategories.push({
      id: 'heroes',
      name: 'Heroes',
      questions: [{ id: 'v1', prompt: 'P', answer: 'A', value: 400 }],
    });
    const result = parseQuestionSet(dup);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join()).toContain('Duplicate question id "v1"');
  });

  it('rejects ids that are unsafe as keys or file names', () => {
    expect(parseQuestionSet({ ...v1, id: '../evil' }).ok).toBe(false);
    expect(parseQuestionSet({ ...v1, id: 'a/b' }).ok).toBe(false);
  });

  it('rejects non-positive values', () => {
    const bad = clone(v1);
    bad.categories[0]!.questions[0]!.value = 0;
    expect(parseQuestionSet(bad).ok).toBe(false);
  });
});

describe('column keys (C-5, C-8, C-9)', () => {
  it('round-trips whole categories and sub-categories', () => {
    expect(columnKey('s', 'c')).toBe('s/c');
    expect(parseColumnKey(columnKey('s', 'c', 'x'))).toEqual({
      setId: 's',
      categoryId: 'c',
      subcategoryId: 'x',
    });
    expect(parseColumnKey('nope')).toBeNull();
    expect(parseColumnKey('a//b')).toBeNull();
  });

  it('finds the parent of a sub-category key', () => {
    expect(parentColumnKey('s/c/x')).toBe('s/c');
    expect(parentColumnKey('s/c')).toBeNull();
  });
});
