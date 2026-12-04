// Builds a game's board when it starts (SPEC C-5, C-6, C-7, C-10; ARCHITECTURE AD-17).
// Pure: randomness is passed in, so tests can fix it.
import type { Question } from './questions';
import {
  DEFAULT_STARTING_BANK,
  MAX_STARTING_BANK,
  DEFAULT_AWARDS_PER_PLAYER,
  MAX_AWARDS_PER_PLAYER,
  MIN_AWARDS_PER_PLAYER,
  DEFAULT_BONUS_COUNT,
  DEFAULT_CLOSE_SECONDS,
  DEFAULT_QUEUE_SECONDS,
  MAX_CLOSE_SECONDS,
  MAX_QUEUE_SECONDS,
  MIN_CLOSE_SECONDS,
  MIN_QUEUE_SECONDS,
  DEFAULT_BONUS_MULTIPLIER,
  MAX_BOARD_COLUMNS,
  MAX_BONUS_COUNT,
  MAX_BONUS_MULTIPLIER,
  MIN_BONUS_MULTIPLIER,
} from './rules';
import { DEFAULT_WAGER_SECONDS, MAX_WAGER_SECONDS, MIN_WAGER_SECONDS } from './wagers';

/** What the host chose in the lobby. */
export interface GameSetup {
  /** Column keys (see columnKey), in board order. */
  columns: string[];
  bonusCount: number;
  bonusMultiplier: number;
  /** SPEC W-9: a betting round on every question. */
  wagering: boolean;
  /** SPEC G-14: wrong answers pass to the next buzzer. */
  steals: boolean;
  /** SPEC W-12: betting time limit. */
  wagerSeconds: number;
  /** SPEC G-16, G-17: how long the queue for #2 stays open after the first buzz. */
  queueSeconds: number;
  /** SPEC G-15, G-17: how long an unbuzzed question waits before the host may close it. */
  closeSeconds: number;
  /** SPEC G-25: the most end-of-game awards one player can get; null for no limit. */
  awardsPerPlayer: number | null;
  /** SPEC G-27: the points every player starts with. */
  startingBank: number;
}

/** Everything in a new lobby's setup except the columns. */
export const DEFAULT_SETUP_OPTIONS = {
  bonusCount: DEFAULT_BONUS_COUNT,
  bonusMultiplier: DEFAULT_BONUS_MULTIPLIER,
  wagering: false,
  steals: true,
  wagerSeconds: DEFAULT_WAGER_SECONDS,
  queueSeconds: DEFAULT_QUEUE_SECONDS,
  closeSeconds: DEFAULT_CLOSE_SECONDS,
  awardsPerPlayer: DEFAULT_AWARDS_PER_PLAYER,
  startingBank: DEFAULT_STARTING_BANK,
} as const;

/** One column's candidate questions, already namespaced so ids are unique across sets. */
export interface ColumnSource {
  key: string;
  name: string;
  parentName: string | null;
  questions: Question[];
}

export interface BoardColumnDef {
  key: string;
  name: string;
  parentName: string | null;
  /** One per point value, lowest first (SPEC C-10). */
  questions: Question[];
}

export interface GameBoard {
  columns: BoardColumnDef[];
  /** Server-only: never sent to clients until the question is picked (SPEC C-7). */
  bonusIds: Set<string>;
  bonusMultiplier: number;
}

/**
 * Checks the shape of a setup; whether its keys exist is the library's job. An empty
 * board is fine while the host is still choosing; `forStart` requires at least one column.
 */
export function setupProblem(setup: GameSetup, forStart = false): string | null {
  if (forStart && setup.columns.length === 0) return 'Pick at least one category.';
  if (setup.columns.length > MAX_BOARD_COLUMNS) {
    return `Pick at most ${MAX_BOARD_COLUMNS} categories.`;
  }
  if (new Set(setup.columns).size !== setup.columns.length) return 'A category is picked twice.';
  const whole = new Set(setup.columns.filter((k) => k.split('/').length === 2));
  for (const key of setup.columns) {
    const parts = key.split('/');
    if (parts.length === 3 && whole.has(`${parts[0]}/${parts[1]}`)) {
      return 'Pick a whole category or its sub-categories, not both.'; // C-9
    }
  }
  if (!Number.isInteger(setup.bonusCount) || setup.bonusCount < 0) {
    return 'Bonus count must be 0 or more.';
  }
  if (setup.bonusCount > MAX_BONUS_COUNT) return `At most ${MAX_BONUS_COUNT} bonus questions.`;
  if (
    !Number.isInteger(setup.bonusMultiplier) ||
    setup.bonusMultiplier < MIN_BONUS_MULTIPLIER ||
    setup.bonusMultiplier > MAX_BONUS_MULTIPLIER
  ) {
    return `Bonus multiplier must be ${MIN_BONUS_MULTIPLIER}× to ${MAX_BONUS_MULTIPLIER}×.`;
  }
  if (
    !Number.isInteger(setup.wagerSeconds) ||
    setup.wagerSeconds < MIN_WAGER_SECONDS ||
    setup.wagerSeconds > MAX_WAGER_SECONDS
  ) {
    return `The betting timer must be ${MIN_WAGER_SECONDS} to ${MAX_WAGER_SECONDS} seconds.`;
  }
  if (!inRange(setup.queueSeconds, MIN_QUEUE_SECONDS, MAX_QUEUE_SECONDS)) {
    return `The queue window must be ${MIN_QUEUE_SECONDS} to ${MAX_QUEUE_SECONDS} seconds.`;
  }
  if (!inRange(setup.closeSeconds, MIN_CLOSE_SECONDS, MAX_CLOSE_SECONDS)) {
    return `The close delay must be ${MIN_CLOSE_SECONDS} to ${MAX_CLOSE_SECONDS} seconds.`;
  }
  if (
    setup.awardsPerPlayer !== null &&
    !inRange(setup.awardsPerPlayer, MIN_AWARDS_PER_PLAYER, MAX_AWARDS_PER_PLAYER)
  ) {
    return `Awards per player must be ${MIN_AWARDS_PER_PLAYER} to ${MAX_AWARDS_PER_PLAYER}, or no limit.`;
  }
  if (!inRange(setup.startingBank, 0, MAX_STARTING_BANK)) {
    return `The starting bank must be 0 to ${MAX_STARTING_BANK.toLocaleString('en-US')} points.`;
  }
  return null;
}

/**
 * Picks one random question per point value for each column (C-10), then picks
 * `bonusCount` random questions from the whole board to be bonuses (C-6). Questions never
 * shown come first; when a value has none, it reuses the one shown longest ago (G-19, G-20).
 */
export function buildBoard(
  sources: ColumnSource[],
  setup: Pick<GameSetup, 'bonusCount' | 'bonusMultiplier'>,
  random: () => number,
  /** When each question was last shown, by namespaced id (SPEC G-20; AD-28). */
  lastShown: ReadonlyMap<string, number> = new Map(),
): GameBoard {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;

  const columns = sources.map((source) => {
    const questions = [...groupByValue(source.questions)]
      .sort(([a], [b]) => a - b)
      .map(([, candidates]) => {
        const fresh = candidates.filter((q) => !lastShown.has(q.id));
        if (fresh.length > 0) return pick(fresh);
        // Out of new questions: the one shown longest ago, ties at random (G-20).
        const oldest = Math.min(...candidates.map((q) => lastShown.get(q.id)!));
        return pick(candidates.filter((q) => lastShown.get(q.id) === oldest));
      });
    return { key: source.key, name: source.name, parentName: source.parentName, questions };
  });

  const pool = columns.flatMap((c) => c.questions.map((q) => q.id));
  const bonusIds = new Set<string>();
  while (bonusIds.size < Math.min(setup.bonusCount, pool.length)) {
    const remaining = pool.filter((id) => !bonusIds.has(id));
    bonusIds.add(pick(remaining));
  }
  return { columns, bonusIds, bonusMultiplier: setup.bonusMultiplier };
}

export function findBoardQuestion(
  board: GameBoard,
  questionId: string,
): { column: BoardColumnDef; question: Question; bonus: boolean } | null {
  for (const column of board.columns) {
    const question = column.questions.find((q) => q.id === questionId);
    if (question) return { column, question, bonus: board.bonusIds.has(questionId) };
  }
  return null;
}

export function boardQuestionCount(board: GameBoard): number {
  return board.columns.reduce((sum, c) => sum + c.questions.length, 0);
}

/** A question's worth on this board: face value, times the multiplier for a bonus (C-6). */
export function effectiveValue(board: GameBoard, question: Question): number {
  return board.bonusIds.has(question.id) ? question.value * board.bonusMultiplier : question.value;
}

function inRange(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}

function groupByValue(questions: readonly Question[]): Map<number, Question[]> {
  const byValue = new Map<number, Question[]>();
  for (const q of questions) {
    const list = byValue.get(q.value) ?? [];
    list.push(q);
    byValue.set(q.value, list);
  }
  return byValue;
}

/**
 * Columns that can't fill every value with a question never shown, so the next board will
 * repeat some of theirs (SPEC G-19, G-20). The setup screen lists them.
 */
export function columnsThatRepeat(
  sources: readonly ColumnSource[],
  lastShown: ReadonlyMap<string, number>,
): string[] {
  if (lastShown.size === 0) return [];
  return sources
    .filter((source) =>
      [...groupByValue(source.questions).values()].some((candidates) =>
        candidates.every((q) => lastShown.has(q.id)),
      ),
    )
    .map((source) => source.key);
}
