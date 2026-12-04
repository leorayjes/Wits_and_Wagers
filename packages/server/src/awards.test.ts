// End-of-game stats cards and awards (SPEC G-22 to G-26; ARCHITECTURE AD-32).
import { describe, expect, it } from 'vitest';
import { ordinal } from '@wits/shared';
import { buildResults, type FinalPlayer } from './awards';
import type { Session } from './manager';
import { projectView } from './project';
import { GameStats } from './stats';
import { addPlayers, newGame } from './testing';

const join = { joinUrl: 'u', joinOptions: [] };

/**
 * Ann, Bob and Cat start with 1000 points, steals and wagering on.
 * Q1 Science 200: Ann buzzes at 0.3 s, Bob at 0.5 s. Bob bets Wrong 100, Cat Right 50.
 *   Ann misses; Bob steals for 100 (topped up to the value, W-10).
 * Q2 Geography 400: Cat buzzes at 1 s; nobody second. Ann bets Wrong 200, Bob passes.
 *   Cat is right.
 * Dee joins late, and the host ends the game.
 * Final: Cat 1350, Bob 1200, Ann 800, Dee 0.
 */
function playedGame(awardsPerPlayer: number | null = 3) {
  let clock = 1_000;
  const advance = (ms: number) => (clock += ms);
  const game = newGame(5, { wagering: true, steals: true, awardsPerPlayer }, () => clock);
  const [ann, bob, cat] = addPlayers(game, 'Ann', 'Bob', 'Cat') as [string, string, string];
  game.hostAction({ type: 'start' });
  for (const id of [ann, bob, cat]) game.players.get(id)!.score = 1000;

  game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
  game.hostAction({ type: 'show' });
  advance(300);
  game.buzz(ann, 1n);
  advance(200);
  game.buzz(bob, 2n);
  expect(game.placeWager(bob, 'wrong', 100).ok).toBe(true);
  expect(game.placeWager(cat, 'right', 50).ok).toBe(true);
  game.hostAction({ type: 'judge', correct: false });
  game.hostAction({ type: 'judge', correct: true });

  game.hostAction({ type: 'select', questionId: 'tiny/geo-400' });
  game.hostAction({ type: 'show' });
  advance(1_000);
  game.buzz(cat, 3n);
  advance(5_000);
  game.expireDeadline(); // nobody buzzed second (G-16)
  expect(game.placeWager(ann, 'wrong', 200).ok).toBe(true);
  expect(game.placeWager(bob, 'right', 0).ok).toBe(true); // a pass
  game.hostAction({ type: 'judge', correct: true });

  const [dee] = addPlayers(game, 'Dee') as [string];
  expect(game.results()).toBeNull(); // not until the end (G-22)
  game.hostAction({ type: 'end' });
  return { game, ann, bob, cat, dee };
}

const awardNames = (cards: { name: string; awards: { name: string }[] }[]) =>
  Object.fromEntries(cards.map((c) => [c.name, c.awards.map((a) => a.name)]));

describe('a played game (G-22, G-24, G-25)', () => {
  it('builds every card from what happened, in standing order', () => {
    const { game } = playedGame();
    const cards = game.results()!;
    expect(cards.map((c) => [c.name, c.place, c.score])).toEqual([
      ['Cat', 1, 1350],
      ['Bob', 2, 1200],
      ['Ann', 3, 800],
      ['Dee', 4, 0],
    ]);
    const [cat, bob, ann, dee] = cards as [
      (typeof cards)[0],
      (typeof cards)[0],
      (typeof cards)[0],
      (typeof cards)[0],
    ];
    expect(ann).toMatchObject({
      right: 0,
      wrong: 1,
      quickestBuzzMs: 300,
      bestCategory: null,
      steals: { count: 0, nemesis: ['Bob'] },
      wagering: {
        staked: 200,
        betsWon: 0,
        betsLost: 1,
        pointsWon: 0,
        pointsLost: 200,
        doubters: ['Bob'],
        faithful: ['Cat'],
      },
    });
    expect(bob).toMatchObject({
      right: 1,
      quickestBuzzMs: 500,
      bestCategory: { names: ['Science'], points: 100 },
      steals: { count: 1, nemesis: [] },
      wagering: { staked: 100, betsWon: 1, pointsWon: 100, doubters: [], faithful: [] },
    });
    expect(cat).toMatchObject({
      quickestBuzzMs: 1000,
      bestCategory: { names: ['Geography'], points: 400 },
      wagering: { staked: 50, betsLost: 1, pointsLost: 50, doubters: ['Ann'] },
    });
    expect(dee).toMatchObject({ right: 0, wrong: 0, quickestBuzzMs: null });
  });

  it('hands out awards in order, ties shared, three each at most, nothing passed down', () => {
    const { game } = playedGame();
    expect(awardNames(game.results()!)).toEqual({
      Cat: ['Champion', 'Quick Draw McGraw', 'Know-It-All'],
      Bob: ['Know-It-All', 'The Vulture', 'The Bookie'],
      Ann: ['Quick Draw McGraw', 'Fastest Finger', 'High Roller'],
      Dee: ['Personality Hire', 'Fashionably Late', 'Just Happy to Be Here'],
    });
    // Ann at the cap misses Ol' Reliable; it doesn't go to anyone else.
    const all = game.results()!.flatMap((c) => c.awards.map((a) => a.name));
    expect(all).not.toContain("Ol' Reliable");
  });

  it('gives more with a higher cap, each with what it was for', () => {
    const { game } = playedGame(5);
    const cards = game.results()!;
    expect(awardNames(cards).Cat).toEqual([
      'Champion',
      'Quick Draw McGraw',
      'Know-It-All',
      'Geography Guru',
      'Comeback Kid',
    ]);
    expect(awardNames(cards).Bob).toContain('Peaked Too Early');
    const describe = (name: string) =>
      cards.flatMap((c) => c.awards).find((a) => a.name === name)?.description;
    expect(describe('Champion')).toBe('Highest score: 1,350');
    expect(describe('Fastest Finger')).toBe('Quickest buzz: 0.30 s');
    expect(describe('Geography Guru')).toBe('Most points in Geography: 400');
    expect(describe('Comeback Kid')).toBe('Climbed from 3rd to 1st');
    expect(describe('Peaked Too Early')).toBe('Led alone, then finished 2nd');
    expect(describe("Ol' Reliable")).toBe('Most Right bets from other players: 1');
  });

  it('gives every award a player earns with no limit (G-25)', () => {
    const cards = playedGame(null).game.results()!;
    expect(awardNames(cards).Ann).toEqual([
      'Quick Draw McGraw',
      'Fastest Finger',
      'High Roller',
      "Ol' Reliable",
      'Trigger Happy',
      'Generous Donor',
      'Oh ye of Little Faith',
    ]);
    expect(awardNames(cards).Bob).toHaveLength(7);
  });

  it('sends a phone only its own card, and hosts every card (G-23)', () => {
    const { game, ann } = playedGame();
    const session = (s: Partial<Session>): Session => ({
      token: 't',
      role: 'player',
      lobbyCode: '1234',
      playerId: null,
      hostView: null,
      sockets: new Set(),
      ...s,
    });
    const phone = projectView(game, session({ playerId: ann }), join, []);
    expect(phone.results?.cards.map((c) => c.name)).toEqual(['Ann']);
    const display = projectView(game, session({ role: 'host', hostView: 'display' }), join, []);
    expect(display.results?.cards).toHaveLength(4);
  });

  it('starts from nothing after Play again (G-18)', () => {
    const { game, ann, dee } = playedGame();
    game.hostAction({ type: 'restart' });
    expect(game.results()).toBeNull();
    expect(game.stats.of(ann).firstBuzzes).toBe(0);
    expect(game.stats.of(dee).late).toBe(false); // here from the lobby this time
  });

  it('builds fresh cards for the next game, not the last one (N-10)', () => {
    const { game } = playedGame();
    expect(game.results()![0]!.name).toBe('Cat');
    game.hostAction({ type: 'restart' });
    game.hostAction({ type: 'start' });
    game.hostAction({ type: 'end' });
    const cards = game.results()!;
    expect(cards.every((c) => c.right === 0 && c.score === 0)).toBe(true);
    expect(game.results()).toBe(cards); // built once per game
  });
});

/** Cards from a hand-made tally. */
function results(
  players: FinalPlayer[],
  fill: (stats: GameStats) => void,
  setup: Partial<{ steals: boolean; wagering: boolean; awardsPerPlayer: number }> = {},
) {
  const stats = new GameStats();
  fill(stats);
  return buildResults(players, stats, {
    steals: true,
    wagering: true,
    awardsPerPlayer: 3,
    ...setup,
  });
}

const geo = { key: 'tiny/geo', name: 'Geography' };
const sci = { key: 'tiny/sci', name: 'Science' };
const right = (column = geo, points = 200) => ({
  column,
  correct: true,
  points,
  first: true,
  stoleFrom: null,
});
const wrong = (first = true) => ({
  column: geo,
  correct: false,
  points: 0,
  first,
  stoleFrom: null,
});

describe('awards (G-24)', () => {
  it('shares a tie, and gives no Personality Hire when everyone is tied', () => {
    const tied = results(
      [
        { id: 'a', name: 'Ann', score: 0 },
        { id: 'b', name: 'Bob', score: 0 },
      ],
      () => {},
    );
    expect(tied.map((c) => [c.place, c.awards[0]?.name])).toEqual([
      [1, 'Champion'],
      [1, 'Champion'],
    ]);
    const all = tied.flatMap((c) => c.awards.map((a) => a.name));
    expect(all).not.toContain('Personality Hire');
  });

  it('gives nothing for a figure of zero or under the minimum', () => {
    const cards = results(
      [
        { id: 'a', name: 'Ann', score: 400 },
        { id: 'b', name: 'Bob', score: 0 },
      ],
      (s) => {
        s.answered('a', right());
        s.answered('a', right());
        s.answered('b', wrong());
        s.answered('b', wrong());
        s.bet('b', 'a', 'right', 100, 100);
      },
      { awardsPerPlayer: 5 },
    );
    const all = cards.flatMap((c) => c.awards.map((a) => a.name));
    expect(all).not.toContain('5 Head'); // 2 answers each, 3 needed
    expect(all).not.toContain('Lucky Charm'); // 1 bet, 2 needed
    expect(all).not.toContain('Quick Draw McGraw'); // nobody buzzed
    expect(all).not.toContain('Safe Bet'); // nobody passed
  });

  it('counts a share once the minimum is met', () => {
    const cards = results(
      [{ id: 'a', name: 'Ann', score: 400 }],
      (s) => {
        s.answered('a', right());
        s.answered('a', right());
        s.answered('a', wrong());
      },
      { awardsPerPlayer: 5 },
    );
    expect(cards[0]!.awards).toContainEqual({
      name: '5 Head',
      description: 'Best share of answers right: 67% (2 of 3)',
    });
  });

  it('skips steal awards and steal stats with steals off', () => {
    const cards = results(
      [{ id: 'a', name: 'Ann', score: 200 }],
      (s) => {
        s.buzzed('a', 2, 400);
        s.answered('a', { ...right(), first: false, stoleFrom: 'x' });
      },
      { steals: false, wagering: false, awardsPerPlayer: 5 },
    );
    const names = cards[0]!.awards.map((a) => a.name);
    expect(names).not.toContain('The Vulture');
    expect(names).not.toContain('Always the Bridesmaid');
    expect(cards[0]!.steals).toBeNull();
    expect(cards[0]!.wagering).toBeNull();
  });

  it('names everyone tied for nemesis, doubter and faithful', () => {
    const [ann] = results(
      [
        { id: 'a', name: 'Ann', score: 300 },
        { id: 'b', name: 'Bob', score: 200 },
        { id: 'c', name: 'Cat', score: 100 },
      ],
      (s) => {
        s.bet('b', 'a', 'wrong', 50, -50);
        s.bet('c', 'a', 'wrong', 50, -50);
        s.answered('b', { ...right(), first: false, stoleFrom: 'a' });
        s.answered('c', { ...right(), first: false, stoleFrom: 'a' });
      },
    );
    expect(ann!.steals?.nemesis).toEqual(['Bob', 'Cat']);
    expect(ann!.wagering?.doubters).toEqual(['Bob', 'Cat']);
    expect(ann!.wagering?.faithful).toEqual([]);
  });
});

describe('betting awards (G-24)', () => {
  it('rewards and teases the bettors', () => {
    const cards = results(
      [
        { id: 'a', name: 'Ann', score: 300 },
        { id: 'b', name: 'Bob', score: 200 },
        { id: 'c', name: 'Cat', score: 100 },
      ],
      (s) => {
        s.bet('a', 'z', 'right', 100, 100);
        s.bet('a', 'z', 'right', 100, 100);
        s.bet('a', 'z', 'wrong', 100, -100);
        s.bet('b', 'z', 'wrong', 200, -200);
        s.bet('b', 'z', 'wrong', 200, -200);
        s.bet('c', 'z', 'right', 0, 0);
        s.bet('c', 'z', 'wrong', 0, 0);
      },
      { awardsPerPlayer: 5 },
    );
    expect(Object.fromEntries(cards.map((c) => [c.name, c.awards]))).toEqual({
      Ann: [
        { name: 'Champion', description: 'Highest score: 300' },
        { name: 'Lucky Charm', description: 'Best share of bets won: 67% (2 of 3)' },
        { name: 'The Bookie', description: 'Most points won on bets: 200' },
        { name: "I'm a Believer", description: 'Most bets on Right: 2' },
      ],
      Bob: [
        { name: 'High Roller', description: 'Most points staked: 400' },
        { name: 'Generous Donor', description: 'Most points lost on bets: 400' },
        { name: 'Oh ye of Little Faith', description: 'Most bets on Wrong: 2' },
      ],
      Cat: [
        { name: 'Personality Hire', description: 'Lowest score: 100' },
        { name: 'Safe Bet', description: 'Most passes: 2' },
        { name: 'Just Happy to Be Here', description: 'Answered nothing and bet nothing' },
      ],
    });
  });
});

describe('an award for everyone (G-26)', () => {
  it("falls back to the player's own best category, then to Just Happy to Be Here", () => {
    const cards = results(
      [
        { id: 'a', name: 'Ann', score: 800 },
        { id: 'b', name: 'Bob', score: 200 },
        { id: 'e', name: 'Eve', score: 100 },
        { id: 'c', name: 'Cat', score: 0 },
      ],
      (s) => {
        s.answered('a', right(geo, 400));
        s.answered('a', right(geo, 400));
        s.answered('b', right(sci, 200));
        s.answered('e', wrong(false)); // a missed steal: not Trigger Happy
        s.answered('c', wrong(false));
      },
    );
    const byName = Object.fromEntries(cards.map((c) => [c.name, c.awards]));
    expect(byName.Bob).toEqual([
      { name: 'Science Guru', description: 'Best category: Science, 200 points' },
    ]);
    expect(byName.Eve).toEqual([
      { name: 'Just Happy to Be Here', description: 'Here for the good company' },
    ]);
    expect(byName.Cat?.[0]?.name).toBe('Personality Hire');
  });

  it('gives everyone at least one even at a cap of 1', () => {
    const players = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, name: id, score: 500 - i }));
    const cards = results(
      players,
      (s) => {
        for (const p of players) s.answered(p.id, wrong(false));
        s.answered('a', right(sci, 500));
      },
      { awardsPerPlayer: 1 },
    );
    for (const c of cards) expect(c.awards).toHaveLength(1);
  });
});

describe('ordinal', () => {
  it('reads places the way people say them', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '101st',
    ]);
  });
});
