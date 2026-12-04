import { describe, expect, it } from 'vitest';
import { GameManager, type Session } from './manager';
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
    // The creating screen isn't connected here, so the code claims at once (R-11).
    const ctl = m.joinAsHost(created.data.game.hostCode.toLowerCase(), 's1');
    expect(ctl.ok && ctl.data.claim.kind).toBe('granted');
    if (!ctl.ok || ctl.data.claim.kind !== 'granted') return;
    expect(ctl.data.claim.session.hostView).toBe('controller');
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

describe('host controls (R-11, R-13)', () => {
  function created() {
    const m = new GameManager({ library: tinyLibrary() });
    const r = m.createGame();
    if (!r.ok) throw new Error();
    r.data.session.sockets.add('display-socket');
    return { m, game: r.data.game, display: r.data.session };
  }

  /** A host-code join that the test expects to go through at once. */
  function granted(m: GameManager, hostCode: string, socketId: string) {
    const r = m.joinAsHost(hostCode, socketId);
    if (!r.ok || r.data.claim.kind !== 'granted') throw new Error('expected a granted claim');
    return r.data.claim;
  }

  /** The display approves a new controller, which then connects. */
  function withController(m: GameManager, display: Session, hostCode: string) {
    m.joinAsHost(hostCode, 'ctl-socket');
    const answered = m.answerRequest(display, true);
    if (!answered.ok || !answered.data.granted) throw new Error('expected a grant');
    const ctl = answered.data.granted.session;
    ctl.sockets.add('ctl-socket');
    return ctl;
  }

  it('starts with the creating screen holding the controls', () => {
    const { m, game, display } = created();
    expect(m.controlsHolder(game.lobbyCode)).toBe(display);
  });

  it('turns a host-code join into a request while the holder is connected (R-13)', () => {
    const { m, game, display } = created();
    const asked = m.joinAsHost(game.hostCode, 's1');
    expect(asked.ok && asked.data.claim).toEqual({
      kind: 'asked',
      request: { lobbyCode: game.lobbyCode, socketId: 's1', claimant: null },
    });
    expect(m.controlsRequest(game.lobbyCode)?.socketId).toBe('s1');
    expect(m.controlsHolder(game.lobbyCode)).toBe(display); // nothing changes until approved
  });

  it('hands over when the holder approves: the display becomes display-only (R-13, R-11)', () => {
    const { m, game, display } = created();
    m.joinAsHost(game.hostCode, 's1');
    const answered = m.answerRequest(display, true);
    expect(answered.ok && answered.data.granted?.retired).toEqual({
      session: display,
      signedOut: false,
    });
    expect(display.hostView).toBe('display');
    expect(m.controlsHolder(game.lobbyCode)?.hostView).toBe('controller');
    expect(m.controlsRequest(game.lobbyCode)).toBeUndefined();
  });

  it('changes nothing when the holder declines (R-13)', () => {
    const { m, game, display } = created();
    m.joinAsHost(game.hostCode, 's1');
    const answered = m.answerRequest(display, false);
    expect(answered.ok && answered.data.granted).toBeNull();
    expect(m.controlsHolder(game.lobbyCode)).toBe(display);
    expect(m.controlsRequest(game.lobbyCode)).toBeUndefined();
    expect(m.answerRequest(display, true).ok).toBe(false); // nothing left to answer
  });

  it('keeps one request open at a time (R-13)', () => {
    const { m, game } = created();
    m.joinAsHost(game.hostCode, 's1');
    const second = m.joinAsHost(game.hostCode, 's2');
    expect(!second.ok && second.message).toMatch(/already asking/);
    expect(m.withdrawRequest('s1')?.socketId).toBe('s1');
    expect(m.joinAsHost(game.hostCode, 's2').ok).toBe(true);
  });

  it('only lets the holder answer', () => {
    const { m, game, display } = created();
    const ctl = withController(m, display, game.hostCode);
    m.takeControls(display, 'display-socket');
    expect(m.answerRequest(display, true).ok).toBe(false); // display-only now
    expect(m.answerRequest(ctl, false).ok).toBe(true);
  });

  it('grants an open request when the holder disconnects, so nobody is stuck (R-11, R-13)', () => {
    const { m, game, display } = created();
    m.joinAsHost(game.hostCode, 's1');
    expect(m.settleRequest(game.lobbyCode)).toBeNull(); // the holder is still here
    display.sockets.clear();
    const settled = m.settleRequest(game.lobbyCode);
    expect(settled?.request.socketId).toBe('s1');
    expect(settled?.granted.session.hostView).toBe('controller');
    expect(display.hostView).toBe('display');
  });

  it('lets the code claim at once, with no request, when the holder has gone (R-11)', () => {
    const { m, game, display } = created();
    display.sockets.clear();
    const claim = granted(m, game.hostCode, 's1');
    expect(claim.retired).toEqual({ session: display, signedOut: false });
    expect(m.controlsRequest(game.lobbyCode)).toBeUndefined();
  });

  it('signs out a controller that is replaced, so its session cannot resume', () => {
    const { m, game, display } = created();
    const first = withController(m, display, game.hostCode);
    // The first controller asks nothing of anyone once it has gone.
    first.sockets.clear();
    const second = granted(m, game.hostCode, 's2');
    expect(second.retired?.signedOut).toBe(true);
    expect(m.resume(first.token).ok).toBe(false);
  });

  it('lets the display ask a connected controller for the controls back (R-13)', () => {
    const { m, game, display } = created();
    const ctl = withController(m, display, game.hostCode);
    expect(m.controlsElsewhere(display)).toBe(true);
    const asked = m.takeControls(display, 'display-socket');
    expect(asked.ok && asked.data.kind).toBe('asked');
    expect(display.hostView).toBe('display');
    const answered = m.answerRequest(ctl, true);
    expect(answered.ok && answered.data.granted?.retired).toEqual({
      session: ctl,
      signedOut: true,
    });
    expect(display.hostView).toBe('both');
    expect(m.resume(ctl.token).ok).toBe(false);
  });

  it('lets the display take the controls back at once when the controller has gone', () => {
    const { m, game, display } = created();
    const ctl = withController(m, display, game.hostCode);
    ctl.sockets.clear();
    const taken = m.takeControls(display, 'display-socket');
    expect(taken.ok && taken.data.kind).toBe('granted');
    expect(display.hostView).toBe('both');
  });

  it('drops a request when its game is swept', () => {
    let now = 0;
    const m = new GameManager({ library: tinyLibrary(), idleMs: 1000, now: () => now });
    const r = m.createGame();
    if (!r.ok) throw new Error();
    r.data.session.sockets.add('display-socket');
    m.joinAsHost(r.data.game.hostCode, 's1');
    now += 1001;
    m.sweepIdle();
    expect(m.controlsRequest(r.data.game.lobbyCode)).toBeUndefined();
  });
});
