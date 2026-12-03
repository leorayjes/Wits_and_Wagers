// Pure game rules (ARCHITECTURE pillar P4). No I/O, no clocks, no randomness.

export const DEFAULT_MAX_PLAYERS = 5; // SPEC R-8
export const MIN_MAX_PLAYERS = 1;
/** Upper bound on the configurable player limit, to keep the board's scoreboard readable. */
export const MAX_MAX_PLAYERS = 20;
export const MAX_NAME_LENGTH = 20;

/** The queue window for #2 (SPEC G-16, G-17): how long after the first buzz a second still counts. */
export const DEFAULT_QUEUE_SECONDS = 5;
export const MIN_QUEUE_SECONDS = 2;
export const MAX_QUEUE_SECONDS = 15;

/** The close delay (SPEC G-15, G-17): how long a shown question must go unbuzzed before Close. */
export const DEFAULT_CLOSE_SECONDS = 15;
export const MIN_CLOSE_SECONDS = 5;
export const MAX_CLOSE_SECONDS = 60;

export const MAX_BOARD_COLUMNS = 8; // SPEC C-5
export const DEFAULT_BONUS_COUNT = 1; // SPEC C-6
export const MAX_BONUS_COUNT = 10;
export const DEFAULT_BONUS_MULTIPLIER = 2; // SPEC C-6
export const MIN_BONUS_MULTIPLIER = 2;
export const MAX_BONUS_MULTIPLIER = 5;
/** Largest question-set file the server accepts (SPEC C-11). */
export const MAX_IMPORT_BYTES = 1_000_000;

/** Points a player earns for a judged answer (SPEC G-7, G-8: wrong answers cost nothing). */
export function scoreForJudgement(value: number, correct: boolean): number {
  return correct ? value : 0;
}

/**
 * The next player who may answer (or steal): the earliest buzz not yet judged wrong
 * (SPEC G-9). Returns null when the buzz order has run out.
 */
export function nextAnswerer(
  buzzOrder: readonly string[],
  judgedWrong: ReadonlySet<string>,
): string | null {
  return buzzOrder.find((id) => !judgedWrong.has(id)) ?? null;
}

/** Whether a player may still buzz on the current question. */
export function mayBuzz(
  playerId: string,
  buzzOrder: readonly string[],
  judgedWrong: ReadonlySet<string>,
): boolean {
  return !buzzOrder.includes(playerId) && !judgedWrong.has(playerId);
}

export function isValidMaxPlayers(n: unknown): n is number {
  return (
    Number.isInteger(n) && (n as number) >= MIN_MAX_PLAYERS && (n as number) <= MAX_MAX_PLAYERS
  );
}

/** Trims and collapses whitespace. Returns null if the name is empty or too long. */
export function normalizeName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) return null;
  return name;
}

export function isLobbyCode(code: string): boolean {
  return /^\d{4}$/.test(code);
}
