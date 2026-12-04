import { describe, expect, it } from 'vitest';
import {
  type ColumnSource,
  boardQuestionCount,
  buildBoard,
  columnsThatRepeat,
  effectiveValue,
  findBoardQuestion,
  setupProblem,
} from './board';

const q = (id: string, value: number) => ({ id, prompt: `P ${id}`, answer: `A ${id}`, value });

/** Deterministic "random" that walks through the given values. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};

const sources: ColumnSource[] = [
  {
    key: 's/a',
    name: 'A',
    parentName: null,
    questions: [q('a1', 400), q('a2', 200), q('a3', 200)],
  },
  { key: 's/b/x', name: 'X', parentName: 'B', questions: [q('x1', 200)] },
];

describe('buildBoard (C-6, C-10)', () => {
  it('keeps one question per value, lowest value first', () => {
    const board = buildBoard(sources, { bonusCount: 0, bonusMultiplier: 2 }, seq(0.99));
    expect(board.columns[0]!.questions.map((x) => x.value)).toEqual([200, 400]);
    expect(board.columns[0]!.questions[0]!.id).toBe('a3'); // 0.99 picks the last 200
    expect(board.columns[1]).toMatchObject({ name: 'X', parentName: 'B' });
    expect(boardQuestionCount(board)).toBe(3);
  });

  it('picks the requested number of distinct bonus questions', () => {
    const board = buildBoard(sources, { bonusCount: 2, bonusMultiplier: 3 }, seq(0, 0, 0));
    expect(board.bonusIds.size).toBe(2);
  });

  it('caps bonus questions at the board size', () => {
    const board = buildBoard(sources, { bonusCount: 10, bonusMultiplier: 2 }, Math.random);
    expect(board.bonusIds.size).toBe(3);
  });

  it('multiplies only bonus questions', () => {
    const board = buildBoard(sources, { bonusCount: 1, bonusMultiplier: 3 }, seq(0));
    const [bonusId] = [...board.bonusIds];
    const bonus = findBoardQuestion(board, bonusId!)!;
    expect(bonus.bonus).toBe(true);
    expect(effectiveValue(board, bonus.question)).toBe(bonus.question.value * 3);
    const other = board.columns.flatMap((c) => c.questions).find((x) => !board.bonusIds.has(x.id))!;
    expect(effectiveValue(board, other)).toBe(other.value);
  });
});

describe('setupProblem (C-5, C-6, C-9)', () => {
  const base = {
    columns: ['s/a'],
    bonusCount: 1,
    bonusMultiplier: 2,
    wagering: false,
    steals: true,
    wagerSeconds: 20,
    queueSeconds: 5,
    closeSeconds: 15,
    awardsPerPlayer: 3,
    startingBank: 0,
  };
  it('accepts a sensible setup', () => {
    expect(setupProblem(base)).toBeNull();
  });
  it('needs 1 to 8 distinct columns', () => {
    expect(setupProblem({ ...base, columns: [] })).toBeNull(); // still choosing
    expect(setupProblem({ ...base, columns: [] }, true)).not.toBeNull(); // can't start empty
    expect(
      setupProblem({ ...base, columns: Array.from({ length: 9 }, (_, i) => `s/c${i}`) }),
    ).not.toBeNull();
    expect(setupProblem({ ...base, columns: ['s/a', 's/a'] })).not.toBeNull();
  });
  it('refuses a category together with one of its own sub-categories', () => {
    expect(setupProblem({ ...base, columns: ['s/a', 's/a/x'] })).not.toBeNull();
    expect(setupProblem({ ...base, columns: ['s/a/x', 's/a/y'] })).toBeNull();
  });
  it('bounds the queue window and close delay (G-17)', () => {
    expect(setupProblem({ ...base, queueSeconds: 1 })).not.toBeNull();
    expect(setupProblem({ ...base, queueSeconds: 16 })).not.toBeNull();
    expect(setupProblem({ ...base, queueSeconds: 2 })).toBeNull();
    expect(setupProblem({ ...base, closeSeconds: 4 })).not.toBeNull();
    expect(setupProblem({ ...base, closeSeconds: 61 })).not.toBeNull();
    expect(setupProblem({ ...base, closeSeconds: 60 })).toBeNull();
    expect(setupProblem({ ...base, closeSeconds: 7.5 })).not.toBeNull();
  });
  it('bounds the starting bank (G-27)', () => {
    expect(setupProblem({ ...base, startingBank: -100 })).not.toBeNull();
    expect(setupProblem({ ...base, startingBank: 10_001 })).not.toBeNull();
    expect(setupProblem({ ...base, startingBank: 0 })).toBeNull();
    expect(setupProblem({ ...base, startingBank: 10_000 })).toBeNull();
    expect(setupProblem({ ...base, startingBank: 250.5 })).not.toBeNull();
  });
  it('bounds the awards per player (G-25)', () => {
    expect(setupProblem({ ...base, awardsPerPlayer: 0 })).not.toBeNull();
    expect(setupProblem({ ...base, awardsPerPlayer: 6 })).not.toBeNull();
    expect(setupProblem({ ...base, awardsPerPlayer: 1 })).toBeNull();
    expect(setupProblem({ ...base, awardsPerPlayer: 5 })).toBeNull();
    expect(setupProblem({ ...base, awardsPerPlayer: 2.5 })).not.toBeNull();
    expect(setupProblem({ ...base, awardsPerPlayer: null })).toBeNull(); // no limit
  });
  it('bounds the betting timer (W-12)', () => {
    expect(setupProblem({ ...base, wagerSeconds: 9 })).not.toBeNull();
    expect(setupProblem({ ...base, wagerSeconds: 61 })).not.toBeNull();
    expect(setupProblem({ ...base, wagerSeconds: 30 })).toBeNull();
  });
  it('bounds the bonus count and multiplier', () => {
    expect(setupProblem({ ...base, bonusCount: -1 })).not.toBeNull();
    expect(setupProblem({ ...base, bonusCount: 0 })).toBeNull();
    expect(setupProblem({ ...base, bonusMultiplier: 1 })).not.toBeNull();
    expect(setupProblem({ ...base, bonusMultiplier: 6 })).not.toBeNull();
  });
});

describe('replays (G-19, G-20)', () => {
  const column: ColumnSource = {
    key: 's/a',
    name: 'A',
    parentName: null,
    questions: [q('a1', 200), q('a2', 200), q('a3', 400)],
  };
  const settings = { bonusCount: 0, bonusMultiplier: 2 };
  const shown = (entries: Record<string, number>) => new Map(Object.entries(entries));

  it('prefers questions never shown', () => {
    for (let i = 0; i < 20; i++) {
      const board = buildBoard([column], settings, Math.random, shown({ a1: 5 }));
      expect(board.columns[0]!.questions[0]!.id).toBe('a2');
    }
  });

  it('reuses the question shown longest ago when a value has nothing new', () => {
    // a2 was shown before a1, so it comes back first, whatever the random draw.
    for (const draw of [0, 0.5, 0.99]) {
      const board = buildBoard([column], settings, () => draw, shown({ a1: 300, a2: 100, a3: 1 }));
      expect(board.columns[0]!.questions.map((x) => x.id)).toEqual(['a2', 'a3']);
    }
  });

  it('breaks a tie between equally old questions at random', () => {
    const tied = shown({ a1: 100, a2: 100, a3: 1 });
    expect(buildBoard([column], settings, () => 0, tied).columns[0]!.questions[0]!.id).toBe('a1');
    expect(buildBoard([column], settings, () => 0.99, tied).columns[0]!.questions[0]!.id).toBe(
      'a2',
    );
  });

  it('names the columns that will repeat', () => {
    expect(columnsThatRepeat([column], new Map())).toEqual([]);
    expect(columnsThatRepeat([column], shown({ a1: 1 }))).toEqual([]);
    expect(columnsThatRepeat([column], shown({ a3: 1 }))).toEqual(['s/a']);
  });
});
