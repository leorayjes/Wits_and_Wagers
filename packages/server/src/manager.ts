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
  /** While in the future, one other device may claim this session's host controls (R-11). */
  offerUntil: number | null;
}

/** How long a hand-over stays open after the holder shows the host code (SPEC R-11). */
export const HANDOFF_MS = 2 * 60 * 1000;
/** Games with no connected host device end after this much inactivity (SPEC R-12). */
export const HOSTLESS_IDLE_MS = 30 * 60 * 1000;

/** A session that just lost the host controls to another device. */
export interface Retired {
  session: Session;
  /** True if the session no longer exists (a controller); false if it became display-only. */
  signedOut: boolean;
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

  /**
   * SPEC R-3, R-11: a device joins with the host code to take the controls. Allowed when no
   * one holds them, when the holder has left, or while the holder has opened a hand-over.
   */
  joinAsHost(
    rawHostCode: string,
  ): Result<{ game: Game; session: Session; retired: Retired | null }> {
    const hostCode = rawHostCode.trim().toUpperCase();
    const game = [...this.games.values()].find((g) => g.hostCode === hostCode);
    if (!game) return fail('NOT_FOUND', 'That host code does not match a game.');
    const claim = this.claimControls(game.lobbyCode, null);
    if (!claim.ok) return claim;
    this.touch(game.lobbyCode);
    const session = this.newSession({
      lobbyCode: game.lobbyCode,
      role: 'host',
      playerId: null,
      hostView: 'controller',
    });
    return ok({ game, session, retired: claim.data });
  }

  /** The host session holding a game's controls (R-11), if any. */
  controlsHolder(lobbyCode: string): Session | undefined {
    return [...this.sessions.values()].find((s) => s.lobbyCode === lobbyCode && hasControls(s));
  }

  /** SPEC R-11: the holder opens a two-minute window for one other device to claim. */
  offerControls(session: Session): Result<{ until: number }> {
    if (!hasControls(session)) return fail('NOT_ALLOWED', 'Only the host can hand over.');
    session.offerUntil = this.now() + HANDOFF_MS;
    return ok({ until: session.offerUntil });
  }

  /** Whether `session` is display-only while another connected device holds the controls. */
  controlsElsewhere(session: Session): boolean {
    if (session.role !== 'host' || hasControls(session)) return false;
    const holder = this.controlsHolder(session.lobbyCode);
    return !!holder && holder.sockets.size > 0;
  }

  /**
   * A display-only screen takes the controls back (single-device mode), under the same rules
   * as a host-code claim (R-11).
   */
  takeControls(session: Session): Result<Retired | null> {
    if (session.role !== 'host') return fail('NOT_ALLOWED', 'Host only.');
    if (hasControls(session)) return ok(null);
    const claim = this.claimControls(session.lobbyCode, session);
    if (!claim.ok) return claim;
    session.hostView = 'both';
    return claim;
  }

  /** Frees the controls for `claimant` (null = a new device), or explains why not. */
  private claimControls(lobbyCode: string, claimant: Session | null): Result<Retired | null> {
    const holder = this.controlsHolder(lobbyCode);
    if (!holder || holder === claimant) return ok(null);
    const handingOver = holder.offerUntil !== null && holder.offerUntil > this.now();
    if (holder.sockets.size > 0 && !handingOver) {
      return fail(
        'NOT_ALLOWED',
        'This game already has a host. To hand over, they tap "Host code" on their screen.',
      );
    }
    holder.offerUntil = null;
    if (holder.hostView === 'controller') {
      // A controller that loses the spot is signed out, so there is never a second host.
      this.sessions.delete(holder.token);
      return ok({ session: holder, signedOut: true });
    }
    holder.hostView = 'display'; // the shared screen stays a screen (R-3, R-6)
    return ok({ session: holder, signedOut: false });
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
    const hostlessCutoff = this.now() - HOSTLESS_IDLE_MS;
    const removed: string[] = [];
    for (const [code, at] of this.lastActivity) {
      const hostConnected = this.sessionsFor(code).some(
        (s) => s.role === 'host' && s.sockets.size > 0,
      );
      // Abandoned games end sooner (R-12); the long cutoff is the backstop (AD-7).
      if (at < cutoff || (at < hostlessCutoff && !hostConnected)) {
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

  private newSession(fields: Omit<Session, 'token' | 'sockets' | 'offerUntil'>): Session {
    const session: Session = {
      ...fields,
      token: randomBytes(18).toString('base64url'),
      sockets: new Set(),
      offerUntil: null,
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

/** Whether a session holds its game's host controls (SPEC R-11, C-12). */
export function hasControls(session: Session): boolean {
  return (
    session.role === 'host' && (session.hostView === 'both' || session.hostView === 'controller')
  );
}
