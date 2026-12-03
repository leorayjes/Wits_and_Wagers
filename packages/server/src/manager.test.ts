import { describe, expect, it } from 'vitest';
import { GameManager } from './manager';
import { tinyLibrary } from './testing';

describe('GameManager (G-1, R-2, R-3, R-4, AD-7, AD-8)', () => {
  it('creates games with a 4-digit lobby code and an 8-character host code', () => {
    const m = new GameManager({ library: tinyLibrary() });
    const r = m.createGame();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.game.lobbyCode).toMatch(/^\d{4}$/);
    expect(r.data.game.hostCode).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(r.data.game.maxPlayers).toBe(5);
    expect(r.data.session).toMatchObject({ role: 'host', hostView: 'both' });
  });

  it('rejects an out-of-range player limit', () => {
    const m = new GameManager({ library: tinyLibrary() });
    expect(m.createGame(0).ok).toBe(false);
  });

  it('switches single-device hosts to display-only once a controller joins (R-6)', () => {
    const m = new GameManager({ library: tinyLibrary() });
    const created = m.createGame();
    if (!created.ok) throw new Error();
    const ctl = m.joinAsHost(created.data.game.hostCode.toLowerCase());
    expect(ctl.ok).toBe(true);
    if (!ctl.ok) return;
    expect(ctl.data.session.hostView).toBe('controller');
    expect(created.data.session.hostView).toBe('display');
  });

  it('finds games by lobby code and resumes sessions by token', () => {
    const m = new GameManager({ library: tinyLibrary() });
    const created = m.createGame();
    if (!created.ok) throw new Error();
    const joined = m.joinAsPlayer(` ${created.data.game.lobbyCode} `, 'Ann');
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    const resumed = m.resume(joined.data.session.token);
    expect(resumed.ok && resumed.data.session.playerId).toBe(joined.data.session.playerId);
    expect(m.joinAsPlayer('9999', 'Bob').ok).toBe(created.data.game.lobbyCode === '9999');
    expect(m.resume('nope').ok).toBe(false);
  });

  it('retires the old session when a disconnected seat is reclaimed by name', () => {
    const m = new GameManager({ library: tinyLibrary() });
    const created = m.createGame();
    if (!created.ok) throw new Error();
    const code = created.data.game.lobbyCode;
    const first = m.joinAsPlayer(code, 'Ann');
    if (!first.ok) throw new Error();
    created.data.game.players.get(first.data.session.playerId!)!.connected = false;
    const second = m.joinAsPlayer(code, 'Ann');
    expect(second.ok).toBe(true);
    expect(m.resume(first.data.session.token).ok).toBe(false);
  });

  it('removes games that have been idle too long', () => {
    let now = 0;
    const m = new GameManager({ library: tinyLibrary(), idleMs: 1000, now: () => now });
    const created = m.createGame();
    if (!created.ok) throw new Error();
    now = 500;
    expect(m.sweepIdle()).toEqual([]);
    now = 2000;
    expect(m.sweepIdle()).toEqual([created.data.game.lobbyCode]);
    expect(m.gameCount).toBe(0);
    expect(m.resume(created.data.session.token).ok).toBe(false);
  });

  it('ends a game with no host device connected after 30 min idle, sooner than the backstop (R-12)', () => {
    let now = 0;
    const m = new GameManager({ library: tinyLibrary(), now: () => now });
    const hosted = m.createGame();
    const abandoned = m.createGame();
    if (!hosted.ok || !abandoned.ok) throw new Error();
    hosted.data.session.sockets.add('socket-1'); // its host is still connected
    now = 30 * 60 * 1000 + 1;
    expect(m.sweepIdle()).toEqual([abandoned.data.game.lobbyCode]);
    expect(m.gameCount).toBe(1);
  });
});

describe('host controls (R-11)', () => {
  function created() {
    let now = 0;
    const m = new GameManager({ library: tinyLibrary(), now: () => now });
    const r = m.createGame();
    if (!r.ok) throw new Error();
    r.data.session.sockets.add('display-socket');
    return { m, game: r.data.game, display: r.data.session, advance: (ms: number) => (now += ms) };
  }

  it('starts with the creating screen holding the controls', () => {
    const { m, game, display } = created();
    expect(m.controlsHolder(game.lobbyCode)).toBe(display);
  });

  it('refuses a host-code claim while the holder is connected, unless it hands over', () => {
    const { m, game, display, advance } = created();
    expect(m.joinAsHost(game.hostCode).ok).toBe(false);
    expect(m.offerControls(display).ok).toBe(true);
    advance(2 * 60 * 1000 + 1); // the window has closed
    expect(m.joinAsHost(game.hostCode).ok).toBe(false);
    m.offerControls(display);
    const claimed = m.joinAsHost(game.hostCode);
    expect(claimed.ok && claimed.data.retired).toEqual({ session: display, signedOut: false });
    expect(display.hostView).toBe('display');
    expect(m.controlsHolder(game.lobbyCode)?.hostView).toBe('controller');
  });

  it('signs out a controller that is replaced, so its session cannot resume', () => {
    const { m, game, display } = created();
    m.offerControls(display);
    const first = m.joinAsHost(game.hostCode);
    if (!first.ok) throw new Error();
    // The first controller isn't connected, so the code claims the spot from it.
    const second = m.joinAsHost(game.hostCode);
    expect(second.ok && second.data.retired?.signedOut).toBe(true);
    expect(m.resume(first.data.session.token).ok).toBe(false);
  });

  it('lets the display take the controls back only when the controller has gone', () => {
    const { m, game, display } = created();
    m.offerControls(display);
    const ctl = m.joinAsHost(game.hostCode);
    if (!ctl.ok) throw new Error();
    ctl.data.session.sockets.add('controller-socket');
    expect(m.controlsElsewhere(display)).toBe(true);
    expect(m.takeControls(display).ok).toBe(false);
    ctl.data.session.sockets.clear();
    expect(m.takeControls(display).ok).toBe(true);
    expect(display.hostView).toBe('both');
  });

  it('only lets the holder offer a hand-over', () => {
    const { m, game, display } = created();
    m.offerControls(display);
    m.joinAsHost(game.hostCode);
    expect(m.offerControls(display).ok).toBe(false); // display-only now
  });
});
