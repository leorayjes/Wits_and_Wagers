import { describe, expect, it } from 'vitest';
import { hostActionSchema } from '@wits/shared';
import { PlayHistory } from './history';
import { addPlayers, newGame, tick } from './testing';

/** A controllable clock for the 15 s close rule (G-15). */
let clock = 0;
const now = () => clock;
const wait = (ms: number) => {
  clock += ms;
};

function openQuestion(questionId = 'tiny/sci-200') {
  const game = newGame(5, {}, now);
  const [ann, bob, cat] = addPlayers(game, 'Ann', 'Bob', 'Cat') as [string, string, string];
  expect(game.hostAction({ type: 'start' }).ok).toBe(true);
  expect(game.hostAction({ type: 'select', questionId }).ok).toBe(true);
  return { game, ann, bob, cat };
}

describe('joining (R-7, R-8)', () => {
  it('refuses joins beyond the player limit', () => {
    const game = newGame(2);
    addPlayers(game, 'Ann', 'Bob');
    const r = game.join('Cat');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('FULL');
  });

  it('refuses a name that is already connected, case-insensitively', () => {
    const game = newGame();
    addPlayers(game, 'Ann');
    const r = game.join('ann');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('NAME_TAKEN');
  });

  it('gives a disconnected player their seat back by name, even when full (N-5)', () => {
    const game = newGame(1);
    const [ann] = addPlayers(game, 'Ann');
    game.players.get(ann!)!.connected = false;
    const r = game.join('Ann');
    expect(r.ok && r.data.reclaimed && r.data.player.id === ann).toBe(true);
  });

  it('needs at least one player to start', () => {
    expect(newGame().hostAction({ type: 'start' }).ok).toBe(false);
  });
});

describe('buzzing (G-4, G-5)', () => {
  it('ignores buzzes before the question is shown', () => {
    const { game, ann } = openQuestion();
    const r = game.buzz(ann, tick());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('WRONG_PHASE');
    expect(game.current?.buzzes).toHaveLength(0);
  });

  it('opens buzzers the moment the question is shown and orders by arrival', () => {
    const { game, ann, bob, cat } = openQuestion();
    game.hostAction({ type: 'show' });
    expect(game.phase).toBe('BUZZING');
    expect(game.buzz(bob, tick())).toEqual({ ok: true, data: { position: 1 } });
    expect(game.phase).toBe('ANSWERING');
    expect(game.current?.answeringPlayerId).toBe(bob);
    expect(game.buzz(cat, tick())).toEqual({ ok: true, data: { position: 2 } });
    // With steals on only #1 and #2 count (G-9).
    expect(game.buzz(ann, tick()).ok).toBe(false);
    expect(game.canBuzz(ann)).toBe(false);
    expect(game.current?.buzzes.map((b) => b.playerId)).toEqual([bob, cat]);
  });

  it('counts only the first buzz when steals are off (G-14)', () => {
    const game = newGame(5, { steals: false });
    const [ann, bob] = addPlayers(game, 'Ann', 'Bob') as [string, string];
    game.hostAction({ type: 'start' });
    game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    expect(game.buzz(bob, tick()).ok).toBe(false);
  });

  it('treats a repeat buzz as a no-op that reports the original position', () => {
    const { game, ann, bob } = openQuestion();
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    game.buzz(bob, tick());
    expect(game.buzz(ann, tick())).toEqual({ ok: true, data: { position: 1 } });
    expect(game.current?.buzzes).toHaveLength(2);
  });
});

describe('judging (G-7, G-8, G-9)', () => {
  it('awards the value and returns to the board on a right answer', () => {
    const { game, ann } = openQuestion('tiny/sci-400');
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    expect(game.hostAction({ type: 'judge', correct: true }).ok).toBe(true);
    expect(game.players.get(ann)!.score).toBe(400);
    expect(game.phase).toBe('BOARD');
    expect(game.usedQuestionIds.has('tiny/sci-400')).toBe(true);
    expect(game.lastJudgement).toEqual({ seq: 1, playerId: ann, correct: true });
  });

  it('passes to the next player in buzz order after a wrong answer, at no cost', () => {
    const { game, ann, bob } = openQuestion();
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    game.buzz(bob, tick());
    game.hostAction({ type: 'judge', correct: false });
    expect(game.players.get(ann)!.score).toBe(0);
    expect(game.phase).toBe('ANSWERING');
    expect(game.current?.answeringPlayerId).toBe(bob);
    game.hostAction({ type: 'judge', correct: true });
    expect(game.players.get(bob)!.score).toBe(200);
  });

  it('ends the question when #1 is wrong and nobody buzzed second (G-9)', () => {
    const { game, ann, bob } = openQuestion();
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    game.hostAction({ type: 'judge', correct: false });
    expect(game.phase).toBe('BOARD');
    expect(game.buzz(bob, tick()).ok).toBe(false);
  });

  it('allows one steal only: #2 wrong ends the question (G-9)', () => {
    const { game, ann, bob } = openQuestion();
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    game.buzz(bob, tick());
    game.hostAction({ type: 'judge', correct: false });
    expect(game.current?.answeringPlayerId).toBe(bob);
    game.hostAction({ type: 'judge', correct: false });
    expect(game.phase).toBe('BOARD');
    expect(game.usedQuestionIds.has('tiny/sci-200')).toBe(true);
  });

  it('cannot close a question unjudged once someone has buzzed (G-15)', () => {
    const { game, ann } = openQuestion();
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    const r = game.hostAction({ type: 'close' });
    expect(r.ok).toBe(false);
    expect(game.phase).toBe('ANSWERING');
  });

  it('lets the host close an unbuzzed question after 15 s, with no points (G-15)', () => {
    const { game } = openQuestion();
    game.hostAction({ type: 'show' });
    wait(14_999);
    expect(game.canClose()).toBe(false);
    expect(game.hostAction({ type: 'close' }).ok).toBe(false);
    wait(1);
    expect(game.canClose()).toBe(true);
    expect(game.hostAction({ type: 'close' }).ok).toBe(true);
    expect(game.phase).toBe('BOARD');
    expect([...game.players.values()].every((p) => p.score === 0)).toBe(true);
  });

  it('wakes the views at 15 s so Close appears, and players can still buzz after (G-15)', () => {
    const { game, ann } = openQuestion();
    game.hostAction({ type: 'show' });
    expect(game.nextDeadline()).toBe(clock + 15_000);
    wait(15_000);
    expect(game.expireDeadline()).toBe(true);
    expect(game.nextDeadline()).toBeNull(); // no repeat wake-ups
    expect(game.buzz(ann, tick()).ok).toBe(true);
    expect(game.canClose()).toBe(false); // someone buzzed: it must be judged
  });

  it('refuses to judge when nobody is answering', () => {
    const { game } = openQuestion();
    game.hostAction({ type: 'show' });
    expect(game.hostAction({ type: 'judge', correct: true }).ok).toBe(false);
  });
});

describe('board and game flow (G-2, G-3, G-13)', () => {
  it('lets the host change their pick before showing it', () => {
    const { game } = openQuestion();
    expect(game.hostAction({ type: 'unselect' }).ok).toBe(true);
    expect(game.phase).toBe('BOARD');
    expect(game.usedQuestionIds.size).toBe(0);
  });

  it('refuses to select a played question', () => {
    const { game } = openQuestion();
    game.hostAction({ type: 'show' });
    wait(15_000);
    expect(game.hostAction({ type: 'close' }).ok).toBe(true);
    expect(game.hostAction({ type: 'select', questionId: 'tiny/sci-200' }).ok).toBe(false);
  });

  it('ends the game when the board is cleared', () => {
    const game = newGame(5, {}, now);
    addPlayers(game, 'Ann');
    game.hostAction({ type: 'start' });
    for (const id of ['tiny/sci-200', 'tiny/sci-400', 'tiny/geo-200', 'tiny/geo-400']) {
      game.hostAction({ type: 'select', questionId: id });
      game.hostAction({ type: 'show' });
      wait(15_000);
      expect(game.hostAction({ type: 'close' }).ok).toBe(true);
    }
    expect(game.phase).toBe('GAME_OVER');
  });

  it('lets the host end the game early', () => {
    const { game } = openQuestion();
    expect(game.hostAction({ type: 'end' }).ok).toBe(true);
    expect(game.phase).toBe('GAME_OVER');
    expect(game.current).toBeNull();
  });
});

describe('starting bank (G-27)', () => {
  it('gives every player the bank: in the lobby, after a change, a replay and a late join', () => {
    const game = newGame(5, { startingBank: 500 });
    const [ann, bob] = addPlayers(game, 'Ann', 'Bob') as [string, string];
    expect(game.players.get(ann)!.score).toBe(500);

    // A new amount applies to everyone in the lobby at once.
    expect(game.hostAction({ type: 'configure', ...game.setup, startingBank: 300 }).ok).toBe(true);
    expect([...game.players.values()].map((p) => p.score)).toEqual([300, 300]);

    game.hostAction({ type: 'start' });
    game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    game.hostAction({ type: 'judge', correct: true });
    expect(game.players.get(ann)!.score).toBe(500);

    const [cat] = addPlayers(game, 'Cat') as [string];
    expect(game.players.get(cat)!.score).toBe(300); // joining late

    // Someone who drops and rejoins keeps their score (N-5).
    game.players.get(ann)!.connected = false;
    const back = game.join('Ann');
    expect(back.ok && back.data).toMatchObject({ reclaimed: true, player: { score: 500 } });

    game.hostAction({ type: 'restart' });
    expect([ann, bob, cat].map((id) => game.players.get(id)!.score)).toEqual([300, 300, 300]);
  });
});

describe('host tools (G-12, R-8)', () => {
  it('has no way to change a score by hand (G-12 withdrawn)', () => {
    const { game, ann } = openQuestion();
    const action = { type: 'adjustScore', playerId: ann, delta: 300 };
    expect(hostActionSchema.safeParse(action).success).toBe(false);
    expect(game.players.get(ann)!.score).toBe(0);
  });

  it('will not lower the player limit below the players already joined', () => {
    const { game } = openQuestion();
    expect(game.hostAction({ type: 'setMaxPlayers', maxPlayers: 2 }).ok).toBe(false);
    expect(game.hostAction({ type: 'setMaxPlayers', maxPlayers: 8 }).ok).toBe(true);
    expect(game.maxPlayers).toBe(8);
  });
});

describe('lobby setup (C-5, C-6, C-9, C-11)', () => {
  const configure = (columns: string[], bonusCount = 0, bonusMultiplier = 2) =>
    ({
      type: 'configure',
      columns,
      bonusCount,
      bonusMultiplier,
      wagering: false,
      steals: true,
      wagerSeconds: 20,
      queueSeconds: 5,
      closeSeconds: 15,
      awardsPerPlayer: 3,
      startingBank: 0,
    }) as const;

  it('accepts known columns and bonus settings in the lobby', () => {
    const game = newGame();
    expect(game.hostAction(configure(['tiny/geo'], 1, 3)).ok).toBe(true);
    expect(game.setup).toMatchObject({ columns: ['tiny/geo'], bonusCount: 1, bonusMultiplier: 3 });
  });

  it('refuses unknown columns, bad bonus settings, and changes after the start', () => {
    const game = newGame();
    expect(game.hostAction(configure(['tiny/nope'])).ok).toBe(false);
    expect(game.hostAction(configure(['tiny/geo'], 0, 9)).ok).toBe(false);
    addPlayers(game, 'Ann');
    game.hostAction({ type: 'start' });
    expect(game.hostAction(configure(['tiny/geo'])).ok).toBe(false);
  });

  it('builds the board from the setup at the start', () => {
    const game = newGame();
    addPlayers(game, 'Ann');
    game.hostAction(configure(['tiny/geo']));
    expect(game.board).toBeNull();
    game.hostAction({ type: 'start' });
    expect(game.board?.columns.map((c) => c.name)).toEqual(['Geography']);
  });

  it('drops columns whose sets were deleted, in the lobby only', () => {
    const game = newGame();
    expect(game.pruneSetup(new Set(['tiny/geo']))).toBe(true);
    expect(game.setup.columns).toEqual(['tiny/geo']);
  });
});

describe('bonus questions (C-6)', () => {
  it('pays the multiplied value, including on a steal', () => {
    // random() = 0 makes the first board question, tiny/sci-200, the bonus.
    const game = newGame(5, {
      columns: ['tiny/sci', 'tiny/geo'],
      bonusCount: 1,
      bonusMultiplier: 3,
    });
    const [ann, bob] = addPlayers(game, 'Ann', 'Bob') as [string, string];
    game.hostAction({ type: 'start' });
    expect([...game.board!.bonusIds]).toEqual(['tiny/sci-200']);
    game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    game.buzz(bob, tick());
    game.hostAction({ type: 'judge', correct: false });
    game.hostAction({ type: 'judge', correct: true });
    expect(game.players.get(ann)!.score).toBe(0);
    expect(game.players.get(bob)!.score).toBe(600);
  });
});

describe('empty setup (C-5)', () => {
  it('allows clearing every category in the lobby but not starting that way', () => {
    const game = newGame();
    addPlayers(game, 'Ann');
    expect(
      game.hostAction({
        type: 'configure',
        columns: [],
        bonusCount: 0,
        bonusMultiplier: 2,
        wagering: false,
        steals: true,
        wagerSeconds: 20,
        queueSeconds: 5,
        closeSeconds: 15,
        awardsPerPlayer: 3,
        startingBank: 0,
      }).ok,
    ).toBe(true);
    const r = game.hostAction({ type: 'start' });
    expect(!r.ok && r.message).toBe('Pick at least one category.');
    expect(game.phase).toBe('LOBBY');
  });
});

describe('timing settings (G-15, G-16, G-17)', () => {
  it('uses the chosen close delay', () => {
    let t = 0;
    const game = newGame(5, { closeSeconds: 5 }, () => t);
    addPlayers(game, 'Ann');
    game.hostAction({ type: 'start' });
    game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    game.hostAction({ type: 'show' });
    expect(game.nextDeadline()).toBe(5_000);
    t = 4_999;
    expect(game.canClose()).toBe(false);
    const early = game.hostAction({ type: 'close' });
    expect(!early.ok && early.message).toMatch(/5 seconds/);
    t = 5_000;
    expect(game.hostAction({ type: 'close' }).ok).toBe(true);
  });

  it('uses the chosen queue window', () => {
    let t = 0;
    const game = newGame(5, { wagering: true, steals: true, queueSeconds: 2 }, () => t);
    const [ann, bob] = addPlayers(game, 'Ann', 'Bob') as [string, string];
    game.hostAction({ type: 'start' });
    game.players.get(bob)!.score = 500;
    game.hostAction({ type: 'select', questionId: 'tiny/sci-400' });
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    expect(game.nextDeadline()).toBe(2_000);
    t = 2_000;
    expect(game.expireDeadline()).toBe(true);
    expect(game.phase).toBe('WAGERING');
  });

  it('refuses out-of-range timings in setup', () => {
    const game = newGame();
    const r = game.hostAction({
      type: 'configure',
      columns: ['tiny/sci'],
      bonusCount: 0,
      bonusMultiplier: 2,
      wagering: false,
      steals: true,
      wagerSeconds: 20,
      queueSeconds: 30,
      closeSeconds: 15,
      awardsPerPlayer: 3,
      startingBank: 0,
    });
    expect(!r.ok && r.message).toMatch(/queue window/);
  });
});

describe('restart and replay (G-18, G-19, G-20)', () => {
  it('goes back to the lobby with the same players and settings, scores reset', () => {
    const game = newGame(5, { steals: false });
    const [ann] = addPlayers(game, 'Ann', 'Bob') as [string, string];
    game.hostAction({ type: 'start' });
    game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    game.hostAction({ type: 'show' });
    game.buzz(ann, tick());
    game.hostAction({ type: 'judge', correct: true });
    expect(game.players.get(ann)!.score).toBe(200);

    expect(game.hostAction({ type: 'restart' }).ok).toBe(true);
    expect(game.phase).toBe('LOBBY');
    expect(game.players.size).toBe(2);
    expect([...game.players.values()].every((p) => p.score === 0)).toBe(true);
    expect(game.setup.steals).toBe(false);
    expect(game.board).toBeNull();
    expect(game.history.lastShown.has('tiny/sci-200')).toBe(true);
  });

  it('works mid-question and remembers a question that was shown', () => {
    const game = newGame();
    addPlayers(game, 'Ann');
    game.hostAction({ type: 'start' });
    game.hostAction({ type: 'select', questionId: 'tiny/geo-400' });
    game.hostAction({ type: 'show' });
    expect(game.hostAction({ type: 'restart' }).ok).toBe(true);
    expect(game.current).toBeNull();
    expect(game.history.lastShown.has('tiny/geo-400')).toBe(true);
  });

  it('is not available in the lobby', () => {
    expect(newGame().hostAction({ type: 'restart' }).ok).toBe(false);
  });

  it('lists columns that will repeat after a replay', () => {
    const game = newGame();
    addPlayers(game, 'Ann');
    game.hostAction({ type: 'start' });
    game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    game.hostAction({ type: 'show' });
    game.hostAction({ type: 'restart' });
    // The tiny set has one question per value, so Science must repeat; Geography needn't.
    expect(game.repeatColumns()).toEqual(['tiny/sci']);
  });

  it('records a question when it is shown, not when it is only picked', () => {
    let time = 1000;
    const game = newGame(5, {}, () => time);
    addPlayers(game, 'Ann');
    game.hostAction({ type: 'start' });
    game.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    game.hostAction({ type: 'unselect' });
    expect(game.history.lastShown.size).toBe(0);
    time = 2000;
    game.hostAction({ type: 'select', questionId: 'tiny/geo-400' });
    game.hostAction({ type: 'show' });
    expect([...game.history.lastShown]).toEqual([['tiny/geo-400', 2000]]);
  });

  it('remembers questions from an earlier lobby on the same server', () => {
    const history = PlayHistory.inMemory();
    const first = newGame(5, {}, () => 0, history);
    addPlayers(first, 'Ann');
    first.hostAction({ type: 'start' });
    first.hostAction({ type: 'select', questionId: 'tiny/sci-200' });
    first.hostAction({ type: 'show' });
    first.hostAction({ type: 'end' });

    // A new lobby, never restarted, already knows Science will repeat.
    const second = newGame(5, {}, () => 0, history);
    expect(second.repeatColumns()).toEqual(['tiny/sci']);
  });
});
