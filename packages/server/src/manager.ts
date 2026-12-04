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
import { PlayHistory, type PlayRecord } from './history';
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

/** Games with no connected host device end after this much inactivity (SPEC R-12). */
export const HOSTLESS_IDLE_MS = 30 * 60 * 1000;

/** A session that just lost the host controls to another device. */
export interface Retired {
  session: Session;
  /** True if the session no longer exists (a controller); false if it became display-only. */
  signedOut: boolean;
}

/** A device asking a connected holder for the host controls (SPEC R-13, AD-25). */
export interface ControlsRequest {
  lobbyCode: string;
  /** The socket that asked; the request ends if it disconnects. */
  socketId: string;
  /** The display-only session asking for its controls back, or null for a new device. */
  claimant: Session | null;
}

/** A claim that went through: who holds the controls now, and who lost them. */
export interface Granted {
  session: Session;
  retired: Retired | null;
}

/** A claim either goes through at once or waits for the holder's answer (R-11, R-13). */
export type Claim = ({ kind: 'granted' } & Granted) | { kind: 'asked'; request: ControlsRequest };

export interface ManagerOptions {
  library: QuestionLibrary;
  /** When each question was last shown, shared by every game (G-20); in memory if left out. */
  history?: PlayRecord;
  /** Games idle longer than this are removed. */
  idleMs?: number;
  now?: () => number;
}

export class GameManager {
  private readonly games = new Map<string, Game>();
  private readonly sessions = new Map<string, Session>();
  private readonly lastActivity = new Map<string, number>();
  /** At most one open request per game, by lobby code (R-13). */
  private readonly requests = new Map<string, ControlsRequest>();
  readonly library: QuestionLibrary;
  private readonly history: PlayRecord;
  private readonly idleMs: number;
  private readonly now: () => number;

  constructor(opts: ManagerOptions) {
    this.library = opts.library;
    this.history = opts.history ?? PlayHistory.inMemory();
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
      history: this.history,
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
   * SPEC R-3, R-11, R-13: a device joins with the host code to take the controls. It gets them
   * at once when no connected device holds them; otherwise it asks the holder.
   */
  joinAsHost(rawHostCode: string, socketId: string): Result<{ game: Game; claim: Claim }> {
    const hostCode = rawHostCode.trim().toUpperCase();
    const game = [...this.games.values()].find((g) => g.hostCode === hostCode);
    if (!game) return fail('NOT_FOUND', 'That host code does not match a game.');
    const claim = this.claim(game.lobbyCode, socketId, null);
    return claim.ok ? ok({ game, claim: claim.data }) : claim;
  }

  /** The host session holding a game's controls (R-11), if any. */
  controlsHolder(lobbyCode: string): Session | undefined {
    return [...this.sessions.values()].find((s) => s.lobbyCode === lobbyCode && hasControls(s));
  }

  /** Whether `session` is display-only while another connected device holds the controls. */
  controlsElsewhere(session: Session): boolean {
    if (session.role !== 'host' || hasControls(session)) return false;
    const holder = this.controlsHolder(session.lobbyCode);
    return !!holder && holder.sockets.size > 0;
  }

  /**
   * A display-only screen takes the controls back (single-device mode), under the same rules
   * as a host-code claim: at once if no connected device holds them, else by asking (R-13).
   */
  takeControls(session: Session, socketId: string): Result<Claim> {
    if (session.role !== 'host') return fail('NOT_ALLOWED', 'Host only.');
    if (hasControls(session)) return ok({ kind: 'granted', session, retired: null });
    return this.claim(session.lobbyCode, socketId, session);
  }

  /** The open request in a game, if any (R-13). */
  controlsRequest(lobbyCode: string): ControlsRequest | undefined {
    return this.requests.get(lobbyCode);
  }

  /** The holder answers the open request (R-13): approving hands over the controls. */
  answerRequest(
    holder: Session,
    approve: boolean,
  ): Result<{ request: ControlsRequest; granted: Granted | null }> {
    if (!hasControls(holder)) return fail('NOT_ALLOWED', 'Only the host can answer.');
    const request = this.requests.get(holder.lobbyCode);
    if (!request) return fail('NOT_FOUND', 'Nobody is asking for the controls now.');
    this.requests.delete(holder.lobbyCode);
    return ok({ request, granted: approve ? this.grant(request) : null });
  }

  /** Ends the request a socket made, because it cancelled or disconnected (R-13). */
  withdrawRequest(socketId: string): ControlsRequest | undefined {
    for (const [code, request] of this.requests) {
      if (request.socketId !== socketId) continue;
      this.requests.delete(code);
      return request;
    }
    return undefined;
  }

  /**
   * Grants the open request once no connected device holds the controls, so nobody waits on a
   * host that has gone (R-11, R-13). Call it whenever the holder may have left.
   */
  settleRequest(lobbyCode: string): { request: ControlsRequest; granted: Granted } | null {
    const request = this.requests.get(lobbyCode);
    if (!request || this.connectedHolder(lobbyCode)) return null;
    this.requests.delete(lobbyCode);
    return { request, granted: this.grant(request) };
  }

  /** The holder, if one of its devices is connected: a claim then needs its approval (R-13). */
  private connectedHolder(lobbyCode: string): Session | undefined {
    const holder = this.controlsHolder(lobbyCode);
    return holder && holder.sockets.size > 0 ? holder : undefined;
  }

  /** Grants a claim at once if nobody connected holds the controls, else opens a request. */
  private claim(lobbyCode: string, socketId: string, claimant: Session | null): Result<Claim> {
    if (!this.connectedHolder(lobbyCode)) {
      return ok({ kind: 'granted', ...this.grant({ lobbyCode, claimant }) });
    }
    if (this.requests.has(lobbyCode)) {
      return fail(
        'NOT_ALLOWED',
        'Another device is already asking the host for the controls. Try again in a moment.',
      );
    }
    const request: ControlsRequest = { lobbyCode, socketId, claimant };
    this.requests.set(lobbyCode, request);
    return ok({ kind: 'asked', request });
  }

  /**
   * Hands the controls to the claimant: the display asking for them back, or a new controller
   * session. The old holder becomes display-only, or is signed out if it was a controller, so
   * there is never a second host (R-11).
   */
  private grant({ lobbyCode, claimant }: Pick<ControlsRequest, 'lobbyCode' | 'claimant'>): Granted {
    const holder = this.controlsHolder(lobbyCode);
    let retired: Retired | null = null;
    if (holder && holder !== claimant) {
      if (holder.hostView === 'controller') {
        this.sessions.delete(holder.token);
        retired = { session: holder, signedOut: true };
      } else {
        holder.hostView = 'display'; // the shared screen stays a screen (R-3, R-6)
        retired = { session: holder, signedOut: false };
      }
    }
    this.touch(lobbyCode);
    if (claimant) {
      claimant.hostView = 'both';
      return { session: claimant, retired };
    }
    const session = this.newSession({
      lobbyCode,
      role: 'host',
      playerId: null,
      hostView: 'controller',
    });
    return { session, retired };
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
        this.requests.delete(code);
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

/** Whether a session holds its game's host controls (SPEC R-11, C-12). */
export function hasControls(session: Session): boolean {
  return (
    session.role === 'host' && (session.hostView === 'both' || session.hostView === 'controller')
  );
}
