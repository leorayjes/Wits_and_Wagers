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
});
