// One lobby's authoritative game state (ARCHITECTURE AD-1, state machine in §1).
// No sockets or timers here: the socket layer calls these methods and then broadcasts views.
import {
  type ColumnSource,
  type GameBoard,
  type PlayerCard,
  type GameSetup,
  type HostAction,
  type Judgement,
  type Phase,
  type Result,
  type Settlement,
  type Wager,
  type WagerSide,
  boardQuestionCount,
  buildBoard,
  columnsThatRepeat,
  effectiveValue,
  fail,
  findBoardQuestion,
  isValidMaxPlayers,
  isValidStake,
  MAX_MAX_PLAYERS,
  MIN_MAX_PLAYERS,
  normalizeName,
  ok,
  settleWager,
  setupProblem,
  stealAward,
  wagerCap,
} from '@wits/shared';
import { buildResults } from './awards';
import { PlayHistory, type PlayRecord } from './history';
import { GameStats } from './stats';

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

/** One question's betting round (SPEC W-1 to W-13; ARCHITECTURE AD-18). */
export interface WagerRound {
  /** Players allowed to bet, fixed when the round opens (W-2, W-5, W-13). */
  eligible: Set<string>;
  /** Server-only until settled (W-6). */
  wagers: Map<string, Wager>;
  /** Epoch ms when betting closes by itself (W-12); null once closed. */
  deadline: number | null;
}

export interface CurrentQuestion {
  questionId: string;
  buzzes: Buzz[];
  wrong: Set<string>;
  answeringPlayerId: string | null;
  round: WagerRound | null;
  /** Epoch ms when the wait for a second buzz ends (G-16); null when not waiting. */
  buzzWindowDeadline: number | null;
  /** Epoch ms when the question was shown (G-4); starts the 15 s close clock (G-15). */
  shownAt: number | null;
  /** True once the host's Close button has been unlocked (G-15). */
  closeUnlocked: boolean;
  settled: boolean;
  /** Net points each player has gained on this question so far, for the W-10 cap. */
  gains: Map<string, number>;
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
  /** The server's play history (G-20); a game of its own when left out, as in unit tests. */
  history?: PlayRecord;
  /** Wall clock in ms, for the betting timer. */
  now?: () => number;
}

const LIVE: readonly Phase[] = ['BUZZING', 'WAGERING', 'ANSWERING'];

export class Game {
  readonly lobbyCode: string;
  readonly hostCode: string;
  phase: Phase = 'LOBBY';
  /** Lobby choices (SPEC C-5, C-6, G-14, W-9, W-12). */
  setup: GameSetup;
  /** Built at start (AD-17); null in the lobby. */
  board: GameBoard | null = null;
  maxPlayers: number;
  /** Insertion order = join order. */
  readonly players = new Map<string, Player>();
  readonly usedQuestionIds = new Set<string>();
  /** When each question was last shown, server-wide; boards avoid shown ones (G-19, G-20). */
  readonly history: PlayRecord;
  current: CurrentQuestion | null = null;
  lastJudgement: Judgement | null = null;
  /** Public once the first answer is judged (W-11). */
  lastSettlement: Settlement | null = null;
  /** What each player has done this game, for the end-of-game cards (G-22; AD-32). */
  readonly stats = new GameStats();
  /** The join address the host picked for this lobby; null means the best guess (R-14, AD-31). */
  joinUrl: string | null = null;
  readonly now: () => number;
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
    this.history = opts.history ?? PlayHistory.inMemory();
    this.now = opts.now ?? Date.now;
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
    // Everyone starts with the bank, in the lobby or joining late (G-27).
    const player: Player = {
      id: this.newId(),
      name,
      score: this.setup.startingBank,
      connected: true,
    };
    this.players.set(player.id, player);
    this.stats.joined(player.id, this.phase !== 'LOBBY'); // Fashionably Late (G-24)
    return ok({ player, reclaimed: false });
  }

  /** How many buzzes count: #1 and the single stealer with steals on, #1 only without (G-9, G-14). */
  private get maxBuzzes(): number {
    return this.setup.steals ? 2 : 1;
  }

  /**
   * Buzzers are live from the moment the question is shown (G-4) until the buzz order is
   * settled: enough buzzes are in, betting has opened, or #1 has been judged (G-9, G-16).
   */
  private buzzersOpen(cur: CurrentQuestion): boolean {
    return (
      (this.phase === 'BUZZING' || this.phase === 'ANSWERING') &&
      !cur.round &&
      cur.wrong.size === 0 &&
      cur.buzzes.length < this.maxBuzzes
    );
  }

  /**
   * Records a buzz (SPEC G-4, G-5, G-9, G-16; AD-6). Buzzes outside the window are ignored
   * with no penalty.
   */
  buzz(playerId: string, at: bigint): Result<{ position: number }> {
    const cur = this.current;
    if (!cur || !LIVE.includes(this.phase)) return fail('WRONG_PHASE', 'Buzzers are not live.');
    if (!this.players.has(playerId)) return fail('NOT_FOUND', 'Unknown player.');
    const already = cur.buzzes.findIndex((b) => b.playerId === playerId);
    if (already >= 0) return ok({ position: already + 1 });
    if (!this.buzzersOpen(cur)) return fail('NOT_ALLOWED', 'Too late: the buzz order is set.');
    cur.buzzes.push({ playerId, at });
    // How fast, on the game's clock: the buzz stamp (AD-6) has no link to when it appeared.
    const afterMs = cur.shownAt === null ? null : this.now() - cur.shownAt;
    this.stats.buzzed(playerId, cur.buzzes.length, afterMs);

    if (cur.buzzes.length === 1) {
      cur.answeringPlayerId = playerId;
      if (!this.setup.wagering) {
        this.phase = 'ANSWERING'; // #2 can still buzz in until #1 is judged
      } else if (this.setup.steals) {
        // Wait for a second buzz before any money goes down (G-16).
        cur.buzzWindowDeadline = this.now() + this.setup.queueSeconds * 1000;
      } else {
        this.openWagering(cur); // W-1: only #1 matters
      }
    } else if (this.phase === 'BUZZING' && this.setup.wagering) {
      this.openWagering(cur); // the second buzz settles the order (G-16)
    }
    return ok({ position: cur.buzzes.length });
  }

  canBuzz(playerId: string): boolean {
    const cur = this.current;
    if (!cur || !this.buzzersOpen(cur)) return false;
    return !cur.buzzes.some((b) => b.playerId === playerId);
  }

  /** When the host may close an unbuzzed question (G-15), or null if that doesn't apply. */
  private closeAt(cur: CurrentQuestion): number | null {
    if (this.phase !== 'BUZZING' || cur.buzzes.length > 0 || cur.shownAt === null) return null;
    return cur.shownAt + this.setup.closeSeconds * 1000;
  }

  /** The host may close a question nobody has buzzed on 15 s after showing it (G-15). */
  canClose(): boolean {
    const cur = this.current;
    const at = cur ? this.closeAt(cur) : null;
    return at !== null && this.now() >= at;
  }

  /** The next moment the game needs waking up for (G-15, G-16, W-12), or null. */
  nextDeadline(): number | null {
    const cur = this.current;
    if (!cur) return null;
    if (this.phase === 'WAGERING') return cur.round?.deadline ?? null;
    if (this.phase !== 'BUZZING') return null;
    if (cur.buzzWindowDeadline !== null) return cur.buzzWindowDeadline;
    return cur.closeUnlocked ? null : this.closeAt(cur);
  }

  /** Called by the socket layer's timer: acts on a deadline that has passed. */
  expireDeadline(): boolean {
    const cur = this.current;
    const deadline = this.nextDeadline();
    if (!cur || deadline === null || deadline > this.now()) return false;
    if (this.phase === 'WAGERING') this.closeWagering();
    else if (cur.buzzWindowDeadline !== null)
      this.openWagering(cur); // queue closes (G-16)
    else cur.closeUnlocked = true; // nothing changes but the views: Close appears (G-15)
    return true;
  }

  // ---- Wagering (SPEC W-1 to W-13) ----

  /** The question's value right now: a bonus counts (W-3). */
  currentValue(): number {
    const found =
      this.current && this.board && findBoardQuestion(this.board, this.current.questionId);
    return found && this.board ? effectiveValue(this.board, found.question) : 0;
  }

  /** The most this player may stake on the open round. */
  wagerCapFor(playerId: string): number {
    const player = this.players.get(playerId);
    return player ? wagerCap(this.currentValue(), player.score) : 0;
  }

  private openWagering(cur: CurrentQuestion): void {
    cur.buzzWindowDeadline = null;
    const eligible = new Set(
      [...this.players.values()]
        .filter(
          (p) =>
            p.id !== cur.answeringPlayerId && // W-2: #2 may bet
            p.connected && // W-13
            wagerCap(this.currentValue(), p.score) > 0, // W-5 (0 points passes)
        )
        .map((p) => p.id),
    );
    if (eligible.size === 0) {
      this.phase = 'ANSWERING';
      return;
    }
    cur.round = {
      eligible,
      wagers: new Map(),
      deadline: this.now() + this.setup.wagerSeconds * 1000,
    };
    this.phase = 'WAGERING';
  }

  /** A player bets once; a stake of 0 is a pass. Bets are final (W-3 to W-5, W-13). */
  placeWager(playerId: string, side: WagerSide, stake: number): Result<null> {
    const round = this.current?.round;
    if (this.phase !== 'WAGERING' || !round) return fail('WRONG_PHASE', 'Betting is closed.');
    if (!round.eligible.has(playerId)) return fail('NOT_ALLOWED', 'You sit this one out.');
    if (round.wagers.has(playerId)) return fail('NOT_ALLOWED', 'Your bet is already on the table.');
    if (side !== 'right' && side !== 'wrong') return fail('BAD_REQUEST', 'Bet Right or Wrong.');
    const cap = this.wagerCapFor(playerId);
    if (!isValidStake(stake, cap))
      return fail('BAD_REQUEST', `Bet a whole number from 0 to ${cap}.`);
    round.wagers.set(playerId, { side, stake });
    this.closeWageringIfAllIn();
    return ok(null);
  }

  /**
   * Closes betting once every eligible player who is still connected has bet or passed
   * (W-7). Call after connection changes too, so a dropped phone doesn't hold up the game.
   */
  closeWageringIfAllIn(): boolean {
    const round = this.current?.round;
    if (this.phase !== 'WAGERING' || !round) return false;
    const waiting = [...round.eligible].some(
      (id) => !round.wagers.has(id) && this.players.get(id)?.connected,
    );
    if (waiting) return false;
    this.closeWagering();
    return true;
  }

  /** Anyone who hasn't bet bets nothing (W-7, W-12). */
  private closeWagering(): void {
    if (this.current?.round) this.current.round.deadline = null;
    this.phase = 'ANSWERING';
  }

  /** Settles every bet against the first answer and makes the results public (W-8, W-11). */
  private settle(cur: CurrentQuestion, answererId: string, correct: boolean): void {
    cur.settled = true;
    const round = cur.round;
    if (!round) return;
    const results: Settlement['results'] = [];
    for (const [playerId, wager] of round.wagers) {
      const bettor = this.players.get(playerId);
      if (!bettor) continue;
      if (wager.stake === 0) {
        this.stats.bet(playerId, answererId, wager.side, 0, 0); // a pass (Safe Bet)
        continue;
      }
      const delta = settleWager(wager, correct, bettor.score);
      bettor.score += delta;
      this.stats.bet(playerId, answererId, wager.side, wager.stake, delta);
      cur.gains.set(playerId, (cur.gains.get(playerId) ?? 0) + delta);
      results.push({ playerId, side: wager.side, stake: wager.stake, delta });
    }
    this.lastSettlement = {
      seq: (this.lastSettlement?.seq ?? 0) + 1,
      questionId: cur.questionId,
      answererId,
      correct,
      results,
    };
  }

  // ---- Host actions ----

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
      case 'restart':
        return this.restart();
      case 'closeWagers':
        if (this.phase !== 'WAGERING') return fail('WRONG_PHASE', 'Betting is not open.');
        this.closeWagering();
        return ok(null);
      case 'setMaxPlayers':
        return this.setMaxPlayers(action.maxPlayers);
      case 'end':
        return this.end();
      case 'configure':
        return this.configure({
          columns: action.columns,
          bonusCount: action.bonusCount,
          bonusMultiplier: action.bonusMultiplier,
          wagering: action.wagering,
          steals: action.steals,
          wagerSeconds: action.wagerSeconds,
          queueSeconds: action.queueSeconds,
          closeSeconds: action.closeSeconds,
          awardsPerPlayer: action.awardsPerPlayer,
          startingBank: action.startingBank,
        });
    }
  }

  /** SPEC C-5, C-6, G-14, W-9, W-12: lobby setup. */
  private configure(setup: GameSetup): Result<null> {
    if (this.phase !== 'LOBBY') return fail('WRONG_PHASE', 'Setup is only open in the lobby.');
    const problem = setupProblem(setup);
    if (problem) return fail('BAD_REQUEST', problem);
    const resolved = this.columns.resolve(setup.columns);
    if (!resolved.ok) return resolved;
    this.setup = { ...setup, columns: [...setup.columns] };
    // In the lobby, everyone holds the bank, so a new amount applies at once (G-27).
    for (const player of this.players.values()) player.score = setup.startingBank;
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
    this.board = buildBoard(sources.data, this.setup, this.random, this.history.lastShown);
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
    this.current = {
      questionId,
      buzzes: [],
      wrong: new Set(),
      answeringPlayerId: null,
      round: null,
      buzzWindowDeadline: null,
      shownAt: null,
      closeUnlocked: false,
      settled: false,
      gains: new Map(),
    };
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
    if (this.phase !== 'QUESTION_SELECTED' || !this.current) {
      return fail('WRONG_PHASE', 'No question selected.');
    }
    this.current.shownAt = this.now();
    // Seen now, so later boards in any lobby avoid it (G-19, G-20).
    this.history.record(this.current.questionId, this.current.shownAt);
    this.phase = 'BUZZING';
    return ok(null);
  }

  /** SPEC G-6 to G-9, G-14, W-8, W-10. */
  private judge(correct: boolean): Result<null> {
    const cur = this.current;
    if (this.phase !== 'ANSWERING' || !cur || !cur.answeringPlayerId) {
      return fail('WRONG_PHASE', 'Nobody is answering.');
    }
    const player = this.players.get(cur.answeringPlayerId);
    if (!player || !this.board) return fail('NOT_FOUND', 'Question or player missing.');
    const value = this.currentValue();
    const isSteal = cur.wrong.size > 0;

    // Bets ride on the first answer only (W-1, W-8).
    if (!cur.settled) this.settle(cur, player.id, correct);

    let points = 0;
    if (correct) {
      // A steal tops up to the question's value at most (W-10); bonuses count (C-6).
      points = isSteal ? stealAward(value, cur.gains.get(player.id) ?? 0) : value;
      player.score += points;
      cur.gains.set(player.id, (cur.gains.get(player.id) ?? 0) + points);
    }
    const found = findBoardQuestion(this.board, cur.questionId);
    this.stats.answered(player.id, {
      column: { key: found?.column.key ?? '', name: found?.column.name ?? '' },
      correct,
      points,
      first: !isSteal,
      stoleFrom: isSteal ? ([...cur.wrong][0] ?? null) : null,
    });
    this.recordStandings();
    this.lastJudgement = {
      seq: (this.lastJudgement?.seq ?? 0) + 1,
      playerId: player.id,
      correct,
    };

    if (correct) return this.finishQuestion();
    if (!this.setup.steals) return this.finishQuestion(); // G-14

    // One steal attempt only, by #2 (G-9).
    cur.wrong.add(player.id);
    const stealer = cur.buzzes[1]?.playerId;
    if (cur.wrong.size === 1 && stealer) {
      cur.answeringPlayerId = stealer;
      return ok(null);
    }
    return this.finishQuestion();
  }

  /** Only a question nobody buzzed on for 15 s can be closed unjudged (G-15). */
  private close(): Result<null> {
    const cur = this.current;
    if (!cur || !LIVE.includes(this.phase)) return fail('WRONG_PHASE', 'No question is open.');
    if (cur.buzzes.length > 0) {
      return fail('NOT_ALLOWED', 'Someone buzzed in: judge the answer Right or Wrong.');
    }
    if (!this.canClose()) {
      return fail(
        'NOT_ALLOWED',
        `Give players ${this.setup.closeSeconds} seconds to buzz before closing.`,
      );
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

  /**
   * SPEC G-18: back to the lobby with the same players and settings, scores reset. Questions
   * shown so far are already in the play history, so the next board avoids them (G-19, G-20).
   */
  private restart(): Result<null> {
    if (this.phase === 'LOBBY') return fail('WRONG_PHASE', 'The game has not started.');
    this.usedQuestionIds.clear();
    this.current = null; // any open question and its bets are dropped
    this.board = null;
    for (const player of this.players.values()) player.score = this.setup.startingBank; // G-27
    this.stats.clear(); // a new game, new cards (G-22)
    this.resultsCache = null;
    this.phase = 'LOBBY';
    return ok(null);
  }

  /** Setup columns that will repeat questions on the next board (G-19, G-20); lobby only. */
  repeatColumns(): string[] {
    const shown = this.history.lastShown;
    if (this.phase !== 'LOBBY' || shown.size === 0) return [];
    const sources = this.columns.resolve(this.setup.columns);
    return sources.ok ? columnsThatRepeat(sources.data, shown) : [];
  }

  /** Every player's place, after each score change (Comeback Kid, Peaked Too Early). */
  private recordStandings(): void {
    this.stats.standings(new Map([...this.players.values()].map((p) => [p.id, p.score])));
  }

  /**
   * The end-of-game cards, in standing order (SPEC G-22 to G-26); null before the end. Built
   * once: nothing they show can change until Play again (N-10).
   */
  results(): PlayerCard[] | null {
    if (this.phase !== 'GAME_OVER') return null;
    this.resultsCache ??= buildResults([...this.players.values()], this.stats, this.setup);
    return this.resultsCache;
  }
  private resultsCache: PlayerCard[] | null = null;

  /** SPEC G-13. */
  private end(): Result<null> {
    if (this.phase === 'GAME_OVER') return fail('WRONG_PHASE', 'The game is already over.');
    this.current = null;
    this.phase = 'GAME_OVER';
    return ok(null);
  }
}
