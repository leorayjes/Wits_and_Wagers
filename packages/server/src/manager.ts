// Owns every live game and session (ARCHITECTURE AD-7, AD-8).
import { randomBytes, randomInt } from 'node:crypto';
import {
  type HostView,
  type Result,
  DEFAULT_MAX_PLAYERS,
  DEFAULT_SETUP_OPTIONS,
  MAX_BOARD_COLUMNS,
  fail,
  isLobbyCode,
  isValidMaxPlayers,
  MAX_MAX_PLAYERS,
  MIN_MAX_PLAYERS,
  ok,
} from '@wits/shared';
import { Game } from './game';
import type { QuestionLibrary } from './library';

/** Unambiguous characters for host codes: no 0/O, 1/I/L. */
const HOST_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const HOST_CODE_LENGTH = 8;

export interface Session {
  token: string;
  lobbyCode: string;
  role: 'player' | 'host';
  playerId: string | null;
  hostView: HostView | null;
  /** Ids of sockets currently bound to this session. */
  sockets: Set<string>;
}

export interface ManagerOptions {
  library: QuestionLibrary;
  /** Games idle longer than this are removed. */
  idleMs?: number;
  now?: () => number;
}

export class GameManager {
  private readonly games = new Map<string, Game>();
  private readonly sessions = new Map<string, Session>();
  private readonly lastActivity = new Map<string, number>();
  readonly library: QuestionLibrary;
  private readonly idleMs: number;
  private readonly now: () => number;

  constructor(opts: ManagerOptions) {
    this.library = opts.library;
    this.idleMs = opts.idleMs ?? 2 * 60 * 60 * 1000;
    this.now = opts.now ?? Date.now;
  }

  /** SPEC G-1, R-2, R-4, R-8. The creating device starts in single-device mode (R-5). */
  createGame(maxPlayers: number = DEFAULT_MAX_PLAYERS): Result<{ game: Game; session: Session }> {
    if (!isValidMaxPlayers(maxPlayers)) {
      return fail('BAD_REQUEST', `Choose ${MIN_MAX_PLAYERS} to ${MAX_MAX_PLAYERS} players.`);
    }
    const lobbyCode = this.newLobbyCode();
    if (!lobbyCode) return fail('FULL', 'No lobby codes free. Try again later.');
    const game = new Game({
      lobbyCode,
      hostCode: this.newHostCode(),
      columns: this.library,
      setup: { columns: this.library.defaultColumns(MAX_BOARD_COLUMNS), ...DEFAULT_SETUP_OPTIONS },
      maxPlayers,
      newId: () => randomBytes(6).toString('base64url'),
    });
    this.games.set(lobbyCode, game);
    this.touch(lobbyCode);
    const session = this.newSession({ lobbyCode, role: 'host', playerId: null, hostView: 'both' });
    return ok({ game, session });
  }

  joinAsPlayer(rawCode: string, name: string): Result<{ game: Game; session: Session }> {
    const code = rawCode.trim();
    const game = isLobbyCode(code) ? this.games.get(code) : undefined;
    if (!game) return fail('NOT_FOUND', `No game with code ${code}.`);
    const joined = game.join(name);
    if (!joined.ok) return joined;
    const { player, reclaimed } = joined.data;
    if (reclaimed) {
      // Drop the stale session that held this seat so only the new device controls it.
      for (const s of this.sessions.values()) {
        if (s.lobbyCode === code && s.playerId === player.id) this.sessions.delete(s.token);
      }
    }
    player.connected = true;
    this.touch(code);
    const session = this.newSession({
      lobbyCode: code,
      role: 'player',
      playerId: player.id,
      hostView: null,
    });
    return ok({ game, session });
  }

  /** SPEC R-3: a second host device joins as the controller. */
  joinAsHost(rawHostCode: string): Result<{ game: Game; session: Session }> {
    const hostCode = rawHostCode.trim().toUpperCase();
    const game = [...this.games.values()].find((g) => g.hostCode === hostCode);
    if (!game) return fail('NOT_FOUND', 'That host code does not match a game.');
    // The shared screen stops receiving answers once a private controller exists (R-6).
    for (const s of this.sessions.values()) {
      if (s.lobbyCode === game.lobbyCode && s.hostView === 'both') s.hostView = 'display';
    }
    this.touch(game.lobbyCode);
    const session = this.newSession({
      lobbyCode: game.lobbyCode,
      role: 'host',
      playerId: null,
      hostView: 'controller',
    });
    return ok({ game, session });
  }

  resume(token: string): Result<{ game: Game; session: Session }> {
    const session = this.sessions.get(token);
    const game = session ? this.games.get(session.lobbyCode) : undefined;
    if (!session || !game) return fail('SESSION_EXPIRED', 'That game is no longer running.');
    if (session.playerId && !game.players.has(session.playerId)) {
      return fail('SESSION_EXPIRED', 'Your seat is gone.');
    }
    this.touch(game.lobbyCode);
    return ok({ game, session });
  }

  getGame(lobbyCode: string): Game | undefined {
    return this.games.get(lobbyCode);
  }

  getSession(token: string): Session | undefined {
    return this.sessions.get(token);
  }

  sessionsFor(lobbyCode: string): Session[] {
    return [...this.sessions.values()].filter((s) => s.lobbyCode === lobbyCode);
  }

  touch(lobbyCode: string): void {
    this.lastActivity.set(lobbyCode, this.now());
  }

  /** Removes games idle longer than idleMs (AD-7). Returns the removed lobby codes. */
  sweepIdle(): string[] {
    const cutoff = this.now() - this.idleMs;
    const removed: string[] = [];
    for (const [code, at] of this.lastActivity) {
      if (at < cutoff) {
        this.games.delete(code);
        this.lastActivity.delete(code);
        for (const s of this.sessions.values()) {
          if (s.lobbyCode === code) this.sessions.delete(s.token);
        }
        removed.push(code);
      }
    }
    return removed;
  }

  allGames(): Game[] {
    return [...this.games.values()];
  }

  get gameCount(): number {
    return this.games.size;
  }

  private newSession(fields: Omit<Session, 'token' | 'sockets'>): Session {
    const session: Session = {
      ...fields,
      token: randomBytes(18).toString('base64url'),
      sockets: new Set(),
    };
    this.sessions.set(session.token, session);
    return session;
  }

  private newLobbyCode(): string | null {
    if (this.games.size >= 9000) return null;
    for (;;) {
      const code = String(randomInt(0, 10000)).padStart(4, '0');
      if (!this.games.has(code)) return code;
    }
  }

  private newHostCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < HOST_CODE_LENGTH; i++) {
        code += HOST_CODE_ALPHABET.charAt(randomInt(0, HOST_CODE_ALPHABET.length));
      }
      if (![...this.games.values()].some((g) => g.hostCode === code)) return code;
    }
  }
}
