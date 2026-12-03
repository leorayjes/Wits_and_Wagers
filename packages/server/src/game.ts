// One lobby's authoritative game state (ARCHITECTURE AD-1, state machine in §1).
// No sockets here: the socket layer calls these methods and then broadcasts views.
import {
  type ColumnSource,
  type GameBoard,
  type GameSetup,
  type HostAction,
  type Judgement,
  type Phase,
  type Result,
  boardQuestionCount,
  buildBoard,
  effectiveValue,
  fail,
  findBoardQuestion,
  isValidMaxPlayers,
  mayBuzz,
  MAX_MAX_PLAYERS,
  MIN_MAX_PLAYERS,
  nextAnswerer,
  normalizeName,
  ok,
  scoreForJudgement,
  setupProblem,
} from '@wits/shared';

export interface Player {
  id: string;
  name: string;
  score: number;
  connected: boolean;
}

export interface Buzz {
  playerId: string;
  /** Server monotonic receipt time (AD-6). Order of the array is the buzz order. */
  at: bigint;
}

export interface CurrentQuestion {
  questionId: string;
  buzzes: Buzz[];
  wrong: Set<string>;
  answeringPlayerId: string | null;
}

/** Turns setup column keys into questions; the question library implements it. */
export interface ColumnResolver {
  resolve(keys: readonly string[]): Result<ColumnSource[]>;
}

export interface GameOptions {
  lobbyCode: string;
  hostCode: string;
  columns: ColumnResolver;
  setup: GameSetup;
  maxPlayers: number;
  newId: () => string;
  random?: () => number;
}

export class Game {
  readonly lobbyCode: string;
  readonly hostCode: string;
  phase: Phase = 'LOBBY';
  /** Lobby choices (SPEC C-5, C-6). */
  setup: GameSetup;
  /** Built at start (AD-17); null in the lobby. */
  board: GameBoard | null = null;
  maxPlayers: number;
  /** Insertion order = join order. */
  readonly players = new Map<string, Player>();
  readonly usedQuestionIds = new Set<string>();
  current: CurrentQuestion | null = null;
  lastJudgement: Judgement | null = null;
  private readonly newId: () => string;
  private readonly columns: ColumnResolver;
  private readonly random: () => number;

  constructor(opts: GameOptions) {
    this.lobbyCode = opts.lobbyCode;
    this.hostCode = opts.hostCode;
    this.columns = opts.columns;
    this.setup = opts.setup;
    this.maxPlayers = opts.maxPlayers;
    this.newId = opts.newId;
    this.random = opts.random ?? Math.random;
  }

  /**
   * Adds a player, or hands back a disconnected player's seat when the same name rejoins
   * (SPEC R-8, N-5; AD-8). The host never takes a seat (R-7).
   */
  join(rawName: string): Result<{ player: Player; reclaimed: boolean }> {
    const name = normalizeName(rawName);
    if (!name) return fail('NAME_INVALID', 'Enter a name of 1 to 20 characters.');
    const existing = [...this.players.values()].find(
      (p) => p.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      if (existing.connected) return fail('NAME_TAKEN', `"${name}" is already playing.`);
      return ok({ player: existing, reclaimed: true });
    }
    if (this.phase === 'GAME_OVER') return fail('NOT_ALLOWED', 'This game has ended.');
    if (this.players.size >= this.maxPlayers) {
      return fail('FULL', `This game is full (${this.maxPlayers} players).`);
    }
    const player: Player = { id: this.newId(), name, score: 0, connected: true };
    this.players.set(player.id, player);
    return ok({ player, reclaimed: false });
  }

  /**
   * Records a buzz (SPEC G-4, G-5; AD-6). Buzzers are live from the moment the question is
   * shown until it closes; buzzes outside that window are ignored with no penalty.
   */
  buzz(playerId: string, at: bigint): Result<{ position: number }> {
    const cur = this.current;
    if (!cur || (this.phase !== 'BUZZING' && this.phase !== 'ANSWERING')) {
      return fail('WRONG_PHASE', 'Buzzers are not live.');
    }
    if (!this.players.has(playerId)) return fail('NOT_FOUND', 'Unknown player.');
    if (cur.wrong.has(playerId)) {
      return fail('NOT_ALLOWED', 'You have already answered this question.');
    }
    const already = cur.buzzes.findIndex((b) => b.playerId === playerId);
    if (already >= 0) return ok({ position: already + 1 });
    cur.buzzes.push({ playerId, at });
    if (this.phase === 'BUZZING') {
      cur.answeringPlayerId = playerId;
      this.phase = 'ANSWERING';
    }
    return ok({ position: cur.buzzes.length });
  }

  canBuzz(playerId: string): boolean {
    const cur = this.current;
    if (!cur || (this.phase !== 'BUZZING' && this.phase !== 'ANSWERING')) return false;
    return mayBuzz(
      playerId,
      cur.buzzes.map((b) => b.playerId),
      cur.wrong,
    );
  }

  hostAction(action: HostAction): Result<null> {
    switch (action.type) {
      case 'start':
        return this.start();
      case 'select':
        return this.select(action.questionId);
      case 'unselect':
        return this.unselect();
      case 'show':
        return this.show();
      case 'judge':
        return this.judge(action.correct);
      case 'close':
        return this.close();
      case 'adjustScore':
        return this.adjustScore(action.playerId, action.delta);
      case 'setMaxPlayers':
        return this.setMaxPlayers(action.maxPlayers);
      case 'end':
        return this.end();
      case 'configure':
        return this.configure({
          columns: action.columns,
          bonusCount: action.bonusCount,
          bonusMultiplier: action.bonusMultiplier,
        });
    }
  }

  /** SPEC C-5, C-6: lobby setup. */
  private configure(setup: GameSetup): Result<null> {
    if (this.phase !== 'LOBBY') return fail('WRONG_PHASE', 'Setup is only open in the lobby.');
    const problem = setupProblem(setup);
    if (problem) return fail('BAD_REQUEST', problem);
    const resolved = this.columns.resolve(setup.columns);
    if (!resolved.ok) return resolved;
    this.setup = { ...setup, columns: [...setup.columns] };
    return ok(null);
  }

  /** Drops columns whose sets were deleted from the library (SPEC C-11). */
  pruneSetup(validKeys: ReadonlySet<string>): boolean {
    if (this.phase !== 'LOBBY') return false;
    const kept = this.setup.columns.filter((k) => validKeys.has(k));
    if (kept.length === this.setup.columns.length) return false;
    this.setup = { ...this.setup, columns: kept };
    return true;
  }

  private start(): Result<null> {
    if (this.phase !== 'LOBBY') return fail('WRONG_PHASE', 'The game has already started.');
    if (this.players.size === 0) return fail('NOT_ALLOWED', 'Wait for at least one player.');
    const problem = setupProblem(this.setup, true);
    if (problem) return fail('BAD_REQUEST', problem);
    const sources = this.columns.resolve(this.setup.columns);
    if (!sources.ok) return sources;
    // The board is fixed here: later library changes can't affect a running game (AD-17).
    this.board = buildBoard(sources.data, this.setup, this.random);
    this.phase = 'BOARD';
    return ok(null);
  }

  /** SPEC G-3: the controller previews the question; the display does not show it yet. */
  private select(questionId: string): Result<null> {
    if (this.phase !== 'BOARD') return fail('WRONG_PHASE', 'Pick a question from the board.');
    if (!this.board || !findBoardQuestion(this.board, questionId)) {
      return fail('NOT_FOUND', 'No such question.');
    }
    if (this.usedQuestionIds.has(questionId)) {
      return fail('NOT_ALLOWED', 'That question has been played.');
    }
    this.current = { questionId, buzzes: [], wrong: new Set(), answeringPlayerId: null };
    this.phase = 'QUESTION_SELECTED';
    return ok(null);
  }

  private unselect(): Result<null> {
    if (this.phase !== 'QUESTION_SELECTED') return fail('WRONG_PHASE', 'No question selected.');
    this.current = null;
    this.phase = 'BOARD';
    return ok(null);
  }

  /** SPEC G-4: showing the question and opening the buzzers are one step. */
  private show(): Result<null> {
    if (this.phase !== 'QUESTION_SELECTED') return fail('WRONG_PHASE', 'No question selected.');
    this.phase = 'BUZZING';
    return ok(null);
  }

  /** SPEC G-6 to G-9. */
  private judge(correct: boolean): Result<null> {
    const cur = this.current;
    if (this.phase !== 'ANSWERING' || !cur || !cur.answeringPlayerId) {
      return fail('WRONG_PHASE', 'Nobody is answering.');
    }
    const player = this.players.get(cur.answeringPlayerId);
    const found = this.board && findBoardQuestion(this.board, cur.questionId);
    if (!player || !found || !this.board) return fail('NOT_FOUND', 'Question or player missing.');

    // Steals and bonuses alike earn the question's full effective value (G-9, C-6).
    player.score += scoreForJudgement(effectiveValue(this.board, found.question), correct);
    this.lastJudgement = {
      seq: (this.lastJudgement?.seq ?? 0) + 1,
      playerId: player.id,
      correct,
    };

    if (correct) return this.finishQuestion();

    cur.wrong.add(player.id);
    const next = nextAnswerer(
      cur.buzzes.map((b) => b.playerId),
      cur.wrong,
    );
    if (next) {
      cur.answeringPlayerId = next; // the next player in buzz order may steal
      return ok(null);
    }
    if (cur.wrong.size >= this.players.size) return this.finishQuestion(); // nobody left
    // Buzz order ran out: buzzers stay live for anyone who hasn't tried yet.
    cur.answeringPlayerId = null;
    this.phase = 'BUZZING';
    return ok(null);
  }

  private close(): Result<null> {
    if (this.phase !== 'BUZZING' && this.phase !== 'ANSWERING') {
      return fail('WRONG_PHASE', 'No question is open.');
    }
    return this.finishQuestion();
  }

  private finishQuestion(): Result<null> {
    if (this.current) this.usedQuestionIds.add(this.current.questionId);
    this.current = null;
    const total = this.board ? boardQuestionCount(this.board) : 0;
    this.phase = this.usedQuestionIds.size >= total ? 'GAME_OVER' : 'BOARD';
    return ok(null);
  }

  /** SPEC G-12. */
  private adjustScore(playerId: string, delta: number): Result<null> {
    const player = this.players.get(playerId);
    if (!player) return fail('NOT_FOUND', 'Unknown player.');
    player.score += delta;
    return ok(null);
  }

  /** SPEC R-8. */
  private setMaxPlayers(maxPlayers: number): Result<null> {
    if (!isValidMaxPlayers(maxPlayers)) {
      return fail('BAD_REQUEST', `Choose ${MIN_MAX_PLAYERS} to ${MAX_MAX_PLAYERS} players.`);
    }
    if (maxPlayers < this.players.size) {
      return fail('NOT_ALLOWED', `${this.players.size} players have already joined.`);
    }
    this.maxPlayers = maxPlayers;
    return ok(null);
  }

  /** SPEC G-13. */
  private end(): Result<null> {
    if (this.phase === 'GAME_OVER') return fail('WRONG_PHASE', 'The game is already over.');
    this.current = null;
    this.phase = 'GAME_OVER';
    return ok(null);
  }
}
