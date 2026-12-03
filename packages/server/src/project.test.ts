// Privacy tests for the view projector (SPEC R-6, N-4; ARCHITECTURE AD-5, AD-11).
import { describe, expect, it } from 'vitest';
import type { Session } from './manager';
import { projectView } from './project';
import { addPlayers, newGame, tick } from './testing';

const session = (over: Partial<Session>): Session => ({
  token: 't',
  lobbyCode: '1234',
  role: 'player',
  playerId: null,
  hostView: null,
  sockets: new Set(),
  ...over,
});

function setup() {
  const game = newGame();
  const [ann, bob] = addPlayers(game, 'Ann', 'Bob') as [string, string];
  game.hostAction({ type: 'start' });
  game.hostAction({ type: 'select', questionId: 'sci-200' });
  return {
    game,
    ann,
    bob,
    player: session({ playerId: ann }),
    display: session({ role: 'host', hostView: 'display' }),
    controller: session({ role: 'host', hostView: 'controller' }),
    both: session({ role: 'host', hostView: 'both' }),
  };
}

const url = 'http://192.168.1.5:3000';

describe('projectView privacy', () => {
  it('never sends the answer to players or a display-only screen', () => {
    const { game, ann, player, display } = setup();
    for (const phase of ['select', 'show', 'buzz'] as const) {
      if (phase === 'show') game.hostAction({ type: 'show' });
      if (phase === 'buzz') game.buzz(ann, tick());
      for (const s of [player, display]) {
        const view = projectView(game, s, url);
        expect(view.current?.answer).toBeNull();
        expect(JSON.stringify(view)).not.toContain('Mars');
      }
    }
  });

  it('sends the answer to host views with controls', () => {
    const { game, controller, both } = setup();
    expect(projectView(game, controller, url).current?.answer).toBe('Mars');
    expect(projectView(game, both, url).current?.answer).toBe('Mars');
  });

  it('keeps the prompt off the display and phones until the question is shown (G-3, G-4)', () => {
    const { game, player, display, controller } = setup();
    expect(projectView(game, display, url).current?.prompt).toBeNull();
    expect(projectView(game, player, url).current?.prompt).toBeNull();
    expect(projectView(game, controller, url).current?.prompt).toBe('Red planet?');
    game.hostAction({ type: 'show' });
    expect(projectView(game, display, url).current?.prompt).toBe('Red planet?');
  });

  it('never sends the host code or join info to players (R-4)', () => {
    const { game, player, display } = setup();
    const view = projectView(game, player, url);
    expect(view.host).toBeNull();
    expect(JSON.stringify(view)).not.toContain(game.hostCode);
    expect(projectView(game, display, url).host).toEqual({
      view: 'display',
      hostCode: game.hostCode,
      joinUrl: url,
    });
  });

  it('gives a player their own buzz state (N-6)', () => {
    const { game, ann, bob, player } = setup();
    game.hostAction({ type: 'show' });
    expect(projectView(game, player, url).me).toMatchObject({ canBuzz: true, buzzPosition: null });
    game.buzz(bob, tick());
    game.buzz(ann, tick());
    expect(projectView(game, player, url).me).toMatchObject({ canBuzz: false, buzzPosition: 2 });
  });
});
