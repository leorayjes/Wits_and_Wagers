import { describe, expect, it } from 'vitest';
import { EditLocks } from './editLocks';

describe('EditLocks (C-14, AD-26)', () => {
  it('locks a set to one socket at a time', () => {
    const locks = new EditLocks();
    expect(locks.acquire('quiz', 'a')).toBe(true);
    expect(locks.acquire('quiz', 'b')).toBe(false);
    expect(locks.acquire('quiz', 'a')).toBe(true); // reopening is fine
    expect(locks.lockedAgainst('quiz', 'a')).toBe(false);
    expect(locks.lockedAgainst('quiz', 'b')).toBe(true);
    expect(locks.lockedAgainst('quiz', null)).toBe(true);
  });

  it('frees a set when its socket releases it', () => {
    const locks = new EditLocks();
    locks.acquire('quiz', 'a');
    expect(locks.release('a')).toEqual(['quiz']);
    expect(locks.isLocked('quiz')).toBe(false);
    expect(locks.acquire('quiz', 'b')).toBe(true);
    expect(locks.release('a')).toEqual([]);
  });

  it('holds one set per socket: opening another releases the first', () => {
    const locks = new EditLocks();
    locks.acquire('quiz', 'a');
    locks.acquire('trivia', 'a');
    expect(locks.isLocked('quiz')).toBe(false);
    expect(locks.isLocked('trivia')).toBe(true);
  });

  it('does not release the first set when the second is refused', () => {
    const locks = new EditLocks();
    locks.acquire('quiz', 'a');
    locks.acquire('trivia', 'b');
    expect(locks.acquire('trivia', 'a')).toBe(false);
    expect(locks.lockedAgainst('quiz', 'b')).toBe(true); // a still holds quiz
  });

  it('forgets deleted sets', () => {
    const locks = new EditLocks();
    locks.acquire('quiz', 'a');
    locks.forget('quiz');
    expect(locks.isLocked('quiz')).toBe(false);
  });
});
