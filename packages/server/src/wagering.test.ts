// Wagering in the game state machine (SPEC W-1 to W-13, G-14; ARCHITECTURE AD-18).
import type { GameSetup } from '@wits/shared';
import { describe, expect, it } from 'vitest';
import type { Session } from './manager';
import { projectView } from './project';
import { addPlayers, newGame, tick } from './testing';

/** Ann answers first; Bob and Cat bet. tiny/sci-400 is worth 400, so the cap is 200. */
function setup(over: Partial<GameSetup> = {}, scores = { ann: 1000, bob: 1000, cat: 1000 }) {
  let clock = 1_000;
  const game = newGame(5, { wagering: true, ...over }, () => clock);
  const [ann, bob, cat] = addPlayers(game, 'Ann', 'Bob', 'Cat') as [string, string, string];
  game.hostAction({ type: 'start' });
  game.players.get(ann)!.score = scores.ann;
  game.players.get(bob)!.score = scores.bob;
  game.players.get(cat)!.score = scores.cat;
  game.hostAction({ type: 'select', questionId: 'tiny/sci-400' });
  game.hostAction({ type: 'show' });
  const advance = (ms: number) => {
    clock += ms;
  };
  return { game, ann, bob, cat, advance };
}

const score = (game: ReturnType<typeof setup>['game'], id: string) => game.players.get(id)!.score;

describe('opening a round (W-1, W-2, W-5, W-9, W-13)', () => {
  it('opens after the first buzz, for everyone but the answerer', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    expect(game.phase).toBe('WAGERING');
    expect([...game.current!.round!.eligible].sort()).toEqual([bob, cat].sort());
  });

  it('leaves out players with no points and players who are away', () => {
    const { game, ann, bob, cat } = setup({}, { ann: 0, bob: 0, cat: 500 });
    game.players.get(cat)!.connected = false;
    game.buzz(ann, tick());
    // Nobody can bet, so the answer starts straight away.
    expect(game.phase).toBe('ANSWERING');
    expect(game.current!.round).toBeNull();
    void bob;
  });

  it('does not open when wagering is off', () => {
    const { game, ann } = setup({ wagering: false });
    game.buzz(ann, tick());
    expect(game.phase).toBe('ANSWERING');
  });

  it('keeps queueing later buzzes for steals while betting is open', () => {
    const { game, ann, bob } = setup();
    game.buzz(ann, tick());
    expect(game.buzz(bob, tick())).toEqual({ ok: true, data: { position: 2 } });
    expect(game.phase).toBe('WAGERING');
  });
});

describe('placing bets (W-3, W-4, W-5)', () => {
  it('caps stakes at half the value and at the bettor’s points', () => {
    const { game, ann, bob, cat } = setup({}, { ann: 0, bob: 1000, cat: 150 });
    game.buzz(ann, tick());
    expect(game.placeWager(bob, 'wrong', 201).ok).toBe(false);
    expect(game.placeWager(bob, 'wrong', 200).ok).toBe(true);
    expect(game.placeWager(cat, 'right', 151).ok).toBe(false);
    expect(game.placeWager(cat, 'right', 150).ok).toBe(true);
  });

  it('uses the bonus value for the cap', () => {
    // random() = 0 makes tiny/sci-200 the bonus: 200 × 2 = 400, so the cap is 200.
    let clock = 0;
    const game = newGame(5, { wagering: true, bonusCount: 1 }, () => clock);
    const [ann, bob] = addPlayers(game, 'Ann', 'Bob') as [string, string];
    game.hostAction({ type: 'start' });
    game.players.get(bob)!.score = 1000;
    game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    expect(game.wagerCapFor(bob)).toBe(200);
    clock += 1;
  });

  it('refuses the answerer, non-whole stakes, bad sides and late bets', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    expect(game.placeWager(ann, 'right', 10).ok).toBe(false);
    expect(game.placeWager(bob, 'right', 10.5).ok).toBe(false);
    expect(game.placeWager(bob, 'maybe' as 'right', 10).ok).toBe(false);
    game.placeWager(bob, 'right', 10);
    game.placeWager(cat, 'right', 10);
    expect(game.phase).toBe('ANSWERING');
    expect(game.placeWager(bob, 'wrong', 20).ok).toBe(false);
  });

  it('lets a player change their bet until betting closes (W-13)', () => {
    const { game, ann, bob } = setup();
    game.buzz(ann, tick());
    game.placeWager(bob, 'right', 50);
    game.placeWager(bob, 'wrong', 100);
    expect(game.current!.round!.wagers.get(bob)).toEqual({ side: 'wrong', stake: 100 });
  });
});

describe('closing the round (W-7, W-12, W-13)', () => {
  it('closes once everyone has bet or passed', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.placeWager(bob, 'right', 0); // pass
    expect(game.phase).toBe('WAGERING');
    game.placeWager(cat, 'wrong', 100);
    expect(game.phase).toBe('ANSWERING');
  });

  it('closes when the host says so', () => {
    const { game, ann } = setup();
    game.buzz(ann, tick());
    expect(game.hostAction({ type: 'closeWagers' }).ok).toBe(true);
    expect(game.phase).toBe('ANSWERING');
  });

  it('closes when the timer runs out, not before', () => {
    const { game, ann, advance } = setup({ wagerSeconds: 15 });
    game.buzz(ann, tick());
    advance(14_999);
    expect(game.expireWagering()).toBe(false);
    advance(1);
    expect(game.expireWagering()).toBe(true);
    expect(game.phase).toBe('ANSWERING');
  });

  it('does not wait for a player who drops out', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.placeWager(bob, 'right', 50);
    game.players.get(cat)!.connected = false;
    expect(game.closeWageringIfAllIn()).toBe(true);
    expect(game.phase).toBe('ANSWERING');
  });
});

describe('settling (W-8, W-11) — the SPEC §4 worked example', () => {
  // John (Ann here) answers a 400 question; I (Bob) bet the maximum, 200, on Wrong.
  it('John right: John +400, me −200', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.placeWager(bob, 'wrong', 200);
    game.placeWager(cat, 'right', 0);
    game.hostAction({ type: 'judge', correct: true });
    expect(score(game, ann)).toBe(1400);
    expect(score(game, bob)).toBe(800);
    expect(score(game, cat)).toBe(1000);
    expect(game.lastSettlement).toMatchObject({
      answererId: ann,
      correct: true,
      results: [{ playerId: bob, side: 'wrong', stake: 200, delta: -200 }],
    });
  });

  it('John wrong: John 0, me +200', () => {
    const { game, ann, bob, cat } = setup({ steals: false });
    game.buzz(ann, tick());
    game.placeWager(bob, 'wrong', 200);
    game.placeWager(cat, 'right', 100);
    game.hostAction({ type: 'judge', correct: false });
    expect(score(game, ann)).toBe(1000);
    expect(score(game, bob)).toBe(1200);
    expect(score(game, cat)).toBe(900);
  });

  it('calls bets off when the host closes the question before judging', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.placeWager(bob, 'wrong', 200);
    game.placeWager(cat, 'right', 200);
    game.hostAction({ type: 'close' });
    expect([score(game, bob), score(game, cat)]).toEqual([1000, 1000]);
    expect(game.lastSettlement).toBeNull();
  });
});

describe('steals with wagering (W-1, W-10, G-14)', () => {
  it('has no second betting round on a steal', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.buzz(bob, tick());
    game.placeWager(bob, 'wrong', 200);
    game.placeWager(cat, 'right', 0);
    game.hostAction({ type: 'judge', correct: false });
    expect(game.phase).toBe('ANSWERING');
    expect(game.current!.answeringPlayerId).toBe(bob);
  });

  it('pays a winning bettor only the difference for a steal', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.buzz(bob, tick());
    game.placeWager(bob, 'wrong', 200);
    game.placeWager(cat, 'right', 0);
    game.hostAction({ type: 'judge', correct: false }); // Bob +200 on his bet
    game.hostAction({ type: 'judge', correct: true }); // steal: 400 − 200
    expect(score(game, bob)).toBe(1400); // gained exactly the question's 400
  });

  it('does not reduce a steal after a losing bet', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.buzz(cat, tick());
    game.placeWager(bob, 'wrong', 0);
    game.placeWager(cat, 'right', 200);
    game.hostAction({ type: 'judge', correct: false }); // Cat −200
    game.hostAction({ type: 'judge', correct: true }); // full 400
    expect(score(game, cat)).toBe(1200);
  });

  it('closes the question on a wrong answer when steals are off', () => {
    const { game, ann, bob } = setup({ steals: false, wagering: false });
    game.buzz(ann, tick());
    game.buzz(bob, tick());
    game.hostAction({ type: 'judge', correct: false });
    expect(game.phase).toBe('BOARD');
    expect(game.usedQuestionIds.has('tiny/sci-400')).toBe(true);
  });
});

describe('bet privacy (W-6, W-11)', () => {
  const session = (over: Partial<Session>): Session => ({
    token: 't',
    lobbyCode: '1234',
    role: 'player',
    playerId: null,
    hostView: null,
    sockets: new Set(),
    ...over,
  });

  it('shows each player only their own bet, and everyone else only counts', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.placeWager(bob, 'wrong', 137);
    const views = {
      bob: projectView(game, session({ playerId: bob }), 'u', []),
      cat: projectView(game, session({ playerId: cat }), 'u', []),
      ann: projectView(game, session({ playerId: ann }), 'u', []),
      display: projectView(game, session({ role: 'host', hostView: 'display' }), 'u', []),
      controller: projectView(game, session({ role: 'host', hostView: 'controller' }), 'u', []),
    };
    expect(views.bob.me!.wager).toEqual({
      eligible: true,
      cap: 200,
      placed: { side: 'wrong', stake: 137 },
    });
    expect(views.cat.me!.wager).toMatchObject({ eligible: true, placed: null });
    expect(views.ann.me!.wager).toMatchObject({ eligible: false, cap: 0 });
    for (const v of [views.cat, views.ann, views.display, views.controller]) {
      expect(JSON.stringify(v)).not.toContain('137');
      expect(v.current!.wagering).toEqual({
        open: true,
        placed: 1,
        eligible: 2,
        remainingMs: 20_000,
      });
    }
  });

  it('reveals every result once the first answer is judged', () => {
    const { game, ann, bob, cat } = setup();
    game.buzz(ann, tick());
    game.placeWager(bob, 'wrong', 137);
    game.placeWager(cat, 'right', 0);
    game.hostAction({ type: 'judge', correct: true });
    const view = projectView(game, session({ playerId: cat }), 'u', []);
    expect(view.lastSettlement?.results).toEqual([
      { playerId: bob, side: 'wrong', stake: 137, delta: -137 },
    ]);
  });
});
