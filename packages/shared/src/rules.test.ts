import { describe, expect, it } from 'vitest';
import {
  isLobbyCode,
  isValidMaxPlayers,
  mayBuzz,
  nextAnswerer,
  normalizeName,
  scoreForJudgement,
} from './rules';

describe('scoreForJudgement (G-7, G-8)', () => {
  it('awards the full value for a right answer', () => {
    expect(scoreForJudgement(400, true)).toBe(400);
  });
  it('costs nothing for a wrong answer', () => {
    expect(scoreForJudgement(400, false)).toBe(0);
  });
});

describe('nextAnswerer (G-9)', () => {
  it('returns the earliest buzz not yet judged wrong', () => {
    expect(nextAnswerer(['a', 'b', 'c'], new Set(['a']))).toBe('b');
  });
  it('returns null when the order has run out', () => {
    expect(nextAnswerer(['a', 'b'], new Set(['a', 'b']))).toBeNull();
  });
});

describe('mayBuzz', () => {
  it('blocks a second buzz and players already judged wrong', () => {
    expect(mayBuzz('a', ['a'], new Set())).toBe(false);
    expect(mayBuzz('b', [], new Set(['b']))).toBe(false);
    expect(mayBuzz('c', ['a'], new Set())).toBe(true);
  });
});

describe('isValidMaxPlayers (R-8)', () => {
  it('accepts whole numbers in range only', () => {
    expect(isValidMaxPlayers(5)).toBe(true);
    expect(isValidMaxPlayers(0)).toBe(false);
    expect(isValidMaxPlayers(21)).toBe(false);
    expect(isValidMaxPlayers(2.5)).toBe(false);
    expect(isValidMaxPlayers('5')).toBe(false);
  });
});

describe('normalizeName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeName('  Ada   Lovelace ')).toBe('Ada Lovelace');
  });
  it('rejects empty and over-long names', () => {
    expect(normalizeName('   ')).toBeNull();
    expect(normalizeName('x'.repeat(21))).toBeNull();
  });
});

describe('isLobbyCode (R-2)', () => {
  it('accepts exactly four digits', () => {
    expect(isLobbyCode('0042')).toBe(true);
    expect(isLobbyCode('042')).toBe(false);
    expect(isLobbyCode('12a4')).toBe(false);
  });
});
