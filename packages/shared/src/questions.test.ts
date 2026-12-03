import { describe, expect, it } from 'vitest';
import { countQuestions, findQuestion, parseQuestionSet } from './questions';

const valid = {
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

describe('parseQuestionSet (C-1, C-2, AD-9)', () => {
  it('accepts a valid set', () => {
    const result = parseQuestionSet(valid);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(countQuestions(result.set)).toBe(2);
      expect(findQuestion(result.set, 'q2')?.question.answer).toBe('A2');
      expect(findQuestion(result.set, 'nope')).toBeNull();
    }
  });

  it('rejects an unknown schema version', () => {
    expect(parseQuestionSet({ ...valid, schemaVersion: 2 }).ok).toBe(false);
  });

  it('reports duplicate question ids with a path', () => {
    const dup = JSON.parse(JSON.stringify(valid)) as typeof valid;
    dup.categories[0]!.questions[1]!.id = 'q1';
    const result = parseQuestionSet(dup);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes('Duplicate question id "q1"'))).toBe(true);
    }
  });

  it('rejects non-positive values', () => {
    const bad = JSON.parse(JSON.stringify(valid)) as typeof valid;
    bad.categories[0]!.questions[0]!.value = 0;
    expect(parseQuestionSet(bad).ok).toBe(false);
  });
});
