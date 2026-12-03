import { describe, expect, it } from 'vitest';
import { isValidStake, settleWager, stealAward, wagerCap } from './wagers';

describe('wagerCap (W-3, W-4, W-5)', () => {
  it('is half the question value', () => {
    expect(wagerCap(500, 10_000)).toBe(250);
    expect(wagerCap(300, 10_000)).toBe(150);
    expect(wagerCap(250, 10_000)).toBe(125);
    expect(wagerCap(150, 10_000)).toBe(75);
  });
  it('uses the bonus value on a bonus question', () => {
    expect(wagerCap(400 * 2, 10_000)).toBe(400);
  });
  it('never exceeds the bettor’s points, and is 0 with no points', () => {
    expect(wagerCap(1000, 120)).toBe(120);
    expect(wagerCap(1000, 0)).toBe(0);
    expect(wagerCap(1000, -50)).toBe(0);
  });
});

describe('isValidStake', () => {
  it('accepts whole numbers from 0 to the cap only', () => {
    expect(isValidStake(0, 250)).toBe(true);
    expect(isValidStake(250, 250)).toBe(true);
    expect(isValidStake(251, 250)).toBe(false);
    expect(isValidStake(-1, 250)).toBe(false);
    expect(isValidStake(10.5, 250)).toBe(false);
    expect(isValidStake('10', 250)).toBe(false);
  });
});

describe('settleWager (W-8) — the SPEC §4 worked example', () => {
  // John buzzes in on 500. I bet 250 that John is Wrong.
  const mine = { side: 'wrong', stake: 250 } as const;
  it('John right: I lose 250', () => {
    expect(settleWager(mine, true, 1000)).toBe(-250);
  });
  it('John wrong: I gain 250', () => {
    expect(settleWager(mine, false, 1000)).toBe(250);
  });
  it('a pass changes nothing', () => {
    expect(settleWager({ side: 'right', stake: 0 }, false, 1000)).toBe(0);
  });
  it('never takes a score below zero', () => {
    expect(settleWager({ side: 'right', stake: 250 }, false, 100)).toBe(-100);
  });
});

describe('stealAward (W-10)', () => {
  it('pays the full value when nothing was gained yet', () => {
    expect(stealAward(500, 0)).toBe(500);
  });
  it('pays only the difference after a winning bet', () => {
    expect(stealAward(500, 250)).toBe(250);
  });
  it('is not reduced by a losing bet', () => {
    expect(stealAward(500, -250)).toBe(500);
  });
});
