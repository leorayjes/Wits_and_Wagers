// End-of-game cards and awards (SPEC G-22 to G-26; ARCHITECTURE AD-32). Pure: the tally,
// the players and the setup in, cards out. The award list below is the spec's table, in order.
import { type AwardView, type GameSetup, type PlayerCard, ordinal } from '@wits/shared';
import { type GameStats, type Tally, placeOf } from './stats';

export interface FinalPlayer {
  id: string;
  name: string;
  score: number;
}

interface Context {
  players: readonly FinalPlayer[];
  tally: (id: string) => Tally;
  place: (id: string) => number;
}

/** Who wins an award, and what it says on each winner's card. */
interface Win {
  winners: string[];
  describe: (id: string) => string;
  /** For awards named after something of the winner's own, like "[Category] Guru". */
  name?: (id: string) => string;
}

interface AwardDef {
  name: string;
  /** Given only with steals on (G-24). */
  steals?: true;
  pick: (ctx: Context) => Win | null;
}

const num = (n: number) => n.toLocaleString('en-US');
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** The players with the highest figure, if it reaches `min` (G-24: no award for nothing). */
function most(
  ctx: Context,
  figure: (id: string) => number,
  describe: (value: number, id: string) => string,
  min = 1,
): Win | null {
  const values = new Map(ctx.players.map((p) => [p.id, figure(p.id)] as const));
  const best = Math.max(...values.values());
  if (!(best >= min)) return null;
  return {
    winners: ctx.players.filter((p) => values.get(p.id) === best).map((p) => p.id),
    describe: (id) => describe(best, id),
  };
}

/** The best share, among players with at least `min` tries; a share of 0 wins nothing. */
function bestShare(
  ctx: Context,
  part: (t: Tally) => number,
  whole: (t: Tally) => number,
  min: number,
  label: string,
): Win | null {
  return most(
    ctx,
    (id) => {
      const t = ctx.tally(id);
      return whole(t) >= min ? part(t) / whole(t) : 0;
    },
    (_share, id) => {
      const t = ctx.tally(id);
      return `${label}: ${percent(part(t), whole(t))} (${part(t)} of ${whole(t)})`;
    },
    Number.MIN_VALUE,
  );
}

const sum = (map: ReadonlyMap<string, number>) => [...map.values()].reduce((a, b) => a + b, 0);

/** A player's best categories by points from answers, or null if they earned none. */
function bestCategory(t: Tally): { names: string[]; points: number } | null {
  const entries = [...t.categoryPoints.values()];
  const points = Math.max(0, ...entries.map((e) => e.points));
  if (points <= 0) return null;
  return { names: entries.filter((e) => e.points === points).map((e) => e.name), points };
}

const guruName = (best: { names: string[] }) => `${best.names.join(' & ')} Guru`;

/** The awards table of SPEC G-24, in the order they are handed out (G-25). */
export const AWARDS: readonly AwardDef[] = [
  {
    name: 'Champion',
    pick: (ctx) => {
      const top = Math.max(...ctx.players.map((p) => p.score));
      return {
        winners: ctx.players.filter((p) => p.score === top).map((p) => p.id),
        describe: () => `Highest score: ${num(top)}`,
      };
    },
  },
  {
    name: 'Personality Hire',
    pick: (ctx) => {
      const scores = ctx.players.map((p) => p.score);
      const low = Math.min(...scores);
      if (low === Math.max(...scores)) return null; // everyone tied
      return {
        winners: ctx.players.filter((p) => p.score === low).map((p) => p.id),
        describe: () => `Lowest score: ${num(low)}`,
      };
    },
  },
  {
    name: 'Quick Draw McGraw',
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).firstBuzzes,
        (n) => `Most first buzzes: ${n}`,
      ),
  },
  {
    name: 'Know-It-All',
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).right,
        (n) => `Most right answers: ${n}`,
      ),
  },
  {
    name: '5 Head',
    pick: (ctx) =>
      bestShare(
        ctx,
        (t) => t.right,
        (t) => t.right + t.wrong,
        3,
        'Best share of answers right',
      ),
  },
  {
    name: 'Fastest Finger',
    pick: (ctx) => {
      const times = ctx.players
        .map((p) => ctx.tally(p.id).quickestMs)
        .filter((ms): ms is number => ms !== null);
      if (times.length === 0) return null;
      const fastest = Math.min(...times);
      return {
        winners: ctx.players.filter((p) => ctx.tally(p.id).quickestMs === fastest).map((p) => p.id),
        describe: () => `Quickest buzz: ${(fastest / 1000).toFixed(2)} s`,
      };
    },
  },
  {
    name: 'The Vulture',
    steals: true,
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).steals,
        (n) => `Most steals: ${n}`,
      ),
  },
  {
    name: 'Lucky Charm',
    pick: (ctx) =>
      bestShare(
        ctx,
        (t) => t.betsWon,
        (t) => t.betsWon + t.betsLost,
        2,
        'Best share of bets won',
      ),
  },
  {
    name: 'The Bookie',
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).pointsWon,
        (n) => `Most points won on bets: ${num(n)}`,
      ),
  },
  {
    name: 'High Roller',
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).staked,
        (n) => `Most points staked: ${num(n)}`,
      ),
  },
  {
    name: "Ol' Reliable",
    pick: (ctx) =>
      most(
        ctx,
        (id) => sum(ctx.tally(id).backedBy),
        (n) => `Most Right bets from other players: ${n}`,
      ),
  },
  {
    name: '[Category] Guru',
    pick: (ctx) => {
      const win = most(
        ctx,
        (id) => bestCategory(ctx.tally(id))?.points ?? 0,
        (n, id) => `Most points in ${bestCategory(ctx.tally(id))!.names.join(' & ')}: ${num(n)}`,
      );
      return win && { ...win, name: (id) => guruName(bestCategory(ctx.tally(id))!) };
    },
  },
  {
    name: 'Comeback Kid',
    pick: (ctx) =>
      most(
        ctx,
        (id) => (ctx.tally(id).lowestPlace ?? ctx.place(id)) - ctx.place(id),
        (_climb, id) =>
          `Climbed from ${ordinal(ctx.tally(id).lowestPlace!)} to ${ordinal(ctx.place(id))}`,
      ),
  },
  {
    name: 'Peaked Too Early',
    pick: (ctx) =>
      most(
        ctx,
        (id) => (ctx.tally(id).ledAlone && ctx.place(id) > 1 ? 1 : 0),
        (_n, id) => `Led alone, then finished ${ordinal(ctx.place(id))}`,
      ),
  },
  {
    name: 'Trigger Happy',
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).firstWrong,
        (n) => `Most first buzzes answered wrong: ${n}`,
      ),
  },
  {
    name: 'Always the Bridesmaid',
    steals: true,
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).secondBuzzes,
        (n) => `Most second buzzes: ${n}`,
      ),
  },
  {
    name: 'Generous Donor',
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).pointsLost,
        (n) => `Most points lost on bets: ${num(n)}`,
      ),
  },
  {
    name: 'Safe Bet',
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).passes,
        (n) => `Most passes: ${n}`,
      ),
  },
  {
    name: "I'm a Believer",
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).rightBets,
        (n) => `Most bets on Right: ${n}`,
      ),
  },
  {
    name: 'Oh ye of Little Faith',
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).wrongBets,
        (n) => `Most bets on Wrong: ${n}`,
      ),
  },
  {
    name: "Teacher's Pet",
    pick: (ctx) =>
      most(
        ctx,
        (id) => ctx.tally(id).corrections,
        (n) => `Most points from the host's corrections: ${num(n)}`,
      ),
  },
  {
    name: 'Fashionably Late',
    pick: (ctx) =>
      most(
        ctx,
        (id) => (ctx.tally(id).late ? 1 : 0),
        () => 'Joined after the game started',
      ),
  },
  {
    name: 'Just Happy to Be Here',
    pick: (ctx) =>
      most(
        ctx,
        (id) => {
          const t = ctx.tally(id);
          return t.right + t.wrong === 0 && t.staked === 0 ? 1 : 0;
        },
        () => 'Answered nothing and bet nothing',
      ),
  },
];

/** The names of the players with the highest count, if any (ties name everyone). */
function topNames(counts: ReadonlyMap<string, number>, names: ReadonlyMap<string, string>) {
  const best = Math.max(0, ...counts.values());
  if (best === 0) return [];
  return [...counts]
    .filter(([, n]) => n === best)
    .map(([id]) => names.get(id))
    .filter((n): n is string => n !== undefined);
}

/** Every player's card, in standing order, with their awards (G-22 to G-26). */
export function buildResults(
  players: readonly FinalPlayer[],
  stats: GameStats,
  setup: Pick<GameSetup, 'steals' | 'wagering' | 'awardsPerPlayer'>,
): PlayerCard[] {
  if (players.length === 0) return [];
  const scores = players.map((p) => p.score);
  const places = new Map(players.map((p) => [p.id, placeOf(p.score, scores)] as const));
  const ctx: Context = {
    players,
    tally: (id) => stats.of(id),
    place: (id) => places.get(id)!,
  };

  // In the table's order; a player at the cap gets no more, and nothing passes down (G-25).
  const awards = new Map<string, AwardView[]>(players.map((p) => [p.id, []]));
  for (const def of AWARDS) {
    if (def.steals && !setup.steals) continue;
    const win = def.pick(ctx);
    if (!win) continue;
    for (const id of win.winners) {
      const mine = awards.get(id)!;
      if (mine.length >= setup.awardsPerPlayer) continue;
      mine.push({ name: win.name?.(id) ?? def.name, description: win.describe(id) });
    }
  }

  // Everyone gets at least one (G-26).
  for (const p of players) {
    const mine = awards.get(p.id)!;
    if (mine.length > 0) continue;
    const best = bestCategory(stats.of(p.id));
    mine.push(
      best
        ? {
            name: guruName(best),
            description: `Best category: ${best.names.join(' & ')}, ${num(best.points)} points`,
          }
        : { name: 'Just Happy to Be Here', description: 'Here for the good company' },
    );
  }

  const names = new Map(players.map((p) => [p.id, p.name] as const));
  const cards = players.map((p): PlayerCard => {
    const t = stats.of(p.id);
    return {
      playerId: p.id,
      name: p.name,
      place: places.get(p.id)!,
      score: p.score,
      right: t.right,
      wrong: t.wrong,
      quickestBuzzMs: t.quickestMs,
      bestCategory: bestCategory(t),
      steals: setup.steals ? { count: t.steals, nemesis: topNames(t.stolenBy, names) } : null,
      wagering: setup.wagering
        ? {
            staked: t.staked,
            betsWon: t.betsWon,
            betsLost: t.betsLost,
            pointsWon: t.pointsWon,
            pointsLost: t.pointsLost,
            doubters: topNames(t.doubtedBy, names),
            faithful: topNames(t.backedBy, names),
          }
        : null,
      awards: awards.get(p.id)!,
    };
  });
  // Standing order; ties keep join order (Array.prototype.sort is stable).
  return cards.sort((a, b) => a.place - b.place);
}
