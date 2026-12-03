// Wagering rules (SPEC W-3 to W-5, W-8, W-10; ARCHITECTURE AD-18). Pure functions.

export type WagerSide = 'right' | 'wrong';

export interface Wager {
  side: WagerSide;
  /** 0 = pass. */
  stake: number;
}

export const DEFAULT_WAGER_SECONDS = 20; // SPEC W-12
export const MIN_WAGER_SECONDS = 10;
export const MAX_WAGER_SECONDS = 60;

/**
 * The most a player may stake: half the question's current value (a bonus counts,
 * W-3), and no more than the points they have (W-4). 0 points means 0 (W-5).
 */
export function wagerCap(questionValue: number, playerScore: number): number {
  return Math.max(0, Math.min(Math.floor(questionValue / 2), playerScore));
}

/** A valid stake is a whole number from 0 to the cap. */
export function isValidStake(stake: unknown, cap: number): stake is number {
  return Number.isInteger(stake) && (stake as number) >= 0 && (stake as number) <= cap;
}

/**
 * What a settled bet does to the bettor's score (W-8): +stake for a correct call,
 * −stake for a wrong one, but never taking the score below zero (W-4).
 */
export function settleWager(wager: Wager, answerWasCorrect: boolean, bettorScore: number): number {
  if (wager.stake === 0) return 0;
  const calledIt = (wager.side === 'right') === answerWasCorrect;
  return calledIt ? wager.stake : -Math.min(wager.stake, Math.max(0, bettorScore));
}

/**
 * A correct steal pays the question's value, less anything the player already gained on
 * this question, so bets plus a steal never exceed the value (W-10). Earlier losses don't
 * reduce it.
 */
export function stealAward(questionValue: number, gainedSoFar: number): number {
  return questionValue - Math.max(0, gainedSoFar);
}
