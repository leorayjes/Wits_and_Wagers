// What each player did during one game, for the end-of-game cards and awards
// (SPEC G-22, G-24; ARCHITECTURE AD-32). In memory with the game; Play again clears it.
import type { WagerSide } from '@wits/shared';

export interface Tally {
  /** Joined after the game started (Fashionably Late). */
  late: boolean;
  firstBuzzes: number;
  secondBuzzes: number;
  /** Fastest buzz, in ms after the question appeared; null if they never buzzed. */
  quickestMs: number | null;
  right: number;
  wrong: number;
  /** Wrong answers given as the first buzzer (Trigger Happy). */
  firstWrong: number;
  steals: number;
  /** Who stole after this player missed, and how often (their nemesis). */
  stolenBy: Map<string, number>;
  /** Points earned by answers, by board column key. */
  categoryPoints: Map<string, { name: string; points: number }>;
  staked: number;
  betsWon: number;
  betsLost: number;
  pointsWon: number;
  pointsLost: number;
  passes: number;
  rightBets: number;
  wrongBets: number;
  /** Who bet Wrong on this player's answers, and how often (their doubter). */
  doubtedBy: Map<string, number>;
  /** Who bet Right on this player's answers, and how often (their faithful). */
  backedBy: Map<string, number>;
  /** Net points from the host's score corrections (Teacher's Pet). */
  corrections: number;
  /** Lowest place after any score change; null before the first one (Comeback Kid). */
  lowestPlace: number | null;
  /** Was alone in first place after some score change (Peaked Too Early). */
  ledAlone: boolean;
}

function newTally(late: boolean): Tally {
  return {
    late,
    firstBuzzes: 0,
    secondBuzzes: 0,
    quickestMs: null,
    right: 0,
    wrong: 0,
    firstWrong: 0,
    steals: 0,
    stolenBy: new Map(),
    categoryPoints: new Map(),
    staked: 0,
    betsWon: 0,
    betsLost: 0,
    pointsWon: 0,
    pointsLost: 0,
    passes: 0,
    rightBets: 0,
    wrongBets: 0,
    doubtedBy: new Map(),
    backedBy: new Map(),
    corrections: 0,
    lowestPlace: null,
    ledAlone: false,
  };
}

const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

/** 1 + how many players have more points; tied players share a place. */
export function placeOf(score: number, scores: Iterable<number>): number {
  let higher = 0;
  for (const s of scores) if (s > score) higher++;
  return higher + 1;
}

export class GameStats {
  private readonly tallies = new Map<string, Tally>();

  /** A player's tally; players who did nothing yet get an empty one. */
  of(playerId: string): Tally {
    let tally = this.tallies.get(playerId);
    if (!tally) {
      tally = newTally(false);
      this.tallies.set(playerId, tally);
    }
    return tally;
  }

  joined(playerId: string, late: boolean): void {
    if (!this.tallies.has(playerId)) this.tallies.set(playerId, newTally(late));
  }

  /** Position 1 or 2 in the buzz order; `afterMs` since the question appeared. */
  buzzed(playerId: string, position: number, afterMs: number | null): void {
    const t = this.of(playerId);
    if (position === 1) t.firstBuzzes++;
    if (position === 2) t.secondBuzzes++;
    if (afterMs !== null && (t.quickestMs === null || afterMs < t.quickestMs)) {
      t.quickestMs = Math.max(0, afterMs);
    }
  }

  /** A judged answer. `stoleFrom` is whose miss a right steal followed. */
  answered(
    playerId: string,
    answer: {
      column: { key: string; name: string };
      correct: boolean;
      points: number;
      first: boolean;
      stoleFrom: string | null;
    },
  ): void {
    const t = this.of(playerId);
    if (answer.correct) t.right++;
    else t.wrong++;
    if (!answer.correct && answer.first) t.firstWrong++;
    if (answer.correct && answer.stoleFrom) {
      t.steals++;
      bump(this.of(answer.stoleFrom).stolenBy, playerId);
    }
    if (answer.points !== 0) {
      const entry = t.categoryPoints.get(answer.column.key) ?? {
        name: answer.column.name,
        points: 0,
      };
      entry.points += answer.points;
      t.categoryPoints.set(answer.column.key, entry);
    }
  }

  /** A settled bet on `answererId`'s answer; a stake of 0 is a pass (W-3). */
  bet(bettorId: string, answererId: string, side: WagerSide, stake: number, delta: number): void {
    const t = this.of(bettorId);
    if (stake === 0) {
      t.passes++;
      return;
    }
    t.staked += stake;
    if (delta > 0) {
      t.betsWon++;
      t.pointsWon += delta;
    } else {
      t.betsLost++;
      t.pointsLost += -delta;
    }
    const answerer = this.of(answererId);
    if (side === 'right') {
      t.rightBets++;
      bump(answerer.backedBy, bettorId);
    } else {
      t.wrongBets++;
      bump(answerer.doubtedBy, bettorId);
    }
  }

  corrected(playerId: string, delta: number): void {
    this.of(playerId).corrections += delta;
  }

  /** Called after every score change, with every player's score. */
  standings(scores: ReadonlyMap<string, number>): void {
    const all = [...scores.values()];
    const top = Math.max(...all);
    const leaders = all.filter((s) => s === top).length;
    for (const [id, score] of scores) {
      const t = this.of(id);
      const place = placeOf(score, all);
      t.lowestPlace = Math.max(t.lowestPlace ?? place, place);
      if (place === 1 && leaders === 1) t.ledAlone = true;
    }
  }

  /** Play again / Restart (G-18): the same players start from nothing; nobody is late. */
  clear(): void {
    this.tallies.clear();
  }
}
