// Wire protocol between client and server (ARCHITECTURE AD-2, AD-3, AD-5).
// Clients send intents; the server answers with acks and pushes per-role views.
import { z } from 'zod';
import type { GameSetup } from './board';
import type { Wager, WagerSide } from './wagers';

export type Phase =
  'LOBBY' | 'BOARD' | 'QUESTION_SELECTED' | 'BUZZING' | 'WAGERING' | 'ANSWERING' | 'GAME_OVER';

/**
 * What a host device shows (SPEC R-3, R-5).
 * - display: the shared screen only; never receives answers (R-6).
 * - controller: the host's private device with answer + controls.
 * - both: single-device mode; answer is sent but hidden behind a reveal in the UI.
 */
export type HostView = 'display' | 'controller' | 'both';

export type Role = 'player' | 'host';

export type ErrorCode =
  | 'NOT_FOUND'
  | 'FULL'
  | 'NAME_INVALID'
  | 'NAME_TAKEN'
  | 'BAD_REQUEST'
  | 'NOT_ALLOWED'
  | 'WRONG_PHASE'
  | 'SESSION_EXPIRED';

export type Result<T> = { ok: true; data: T } | { ok: false; error: ErrorCode; message: string };
export type Ack<T> = (result: Result<T>) => void;

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}
export function fail<T = never>(error: ErrorCode, message: string): Result<T> {
  return { ok: false, error, message };
}

export interface SessionInfo {
  token: string;
  role: Role;
  lobbyCode: string;
  playerId: string | null;
}

export const hostActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('select'), questionId: z.string().min(1) }),
  z.object({ type: z.literal('unselect') }),
  z.object({ type: z.literal('show') }),
  z.object({ type: z.literal('judge'), correct: z.boolean() }),
  z.object({ type: z.literal('close') }),
  z.object({
    type: z.literal('adjustScore'),
    playerId: z.string().min(1),
    delta: z.number().int(),
  }),
  z.object({ type: z.literal('setMaxPlayers'), maxPlayers: z.number().int() }),
  z.object({ type: z.literal('end') }),
  // SPEC C-5, C-6: lobby setup.
  z.object({
    type: z.literal('configure'),
    columns: z.array(z.string().min(1).max(200)).max(50),
    bonusCount: z.number().int(),
    bonusMultiplier: z.number().int(),
    wagering: z.boolean(),
    steals: z.boolean(),
    wagerSeconds: z.number().int(),
    queueSeconds: z.number().int(),
    closeSeconds: z.number().int(),
    awardsPerPlayer: z.number().int(),
  }),
  // SPEC W-7: close betting early.
  z.object({ type: z.literal('closeWagers') }),
  // SPEC G-18: Play again / Restart with the same players and settings.
  z.object({ type: z.literal('restart') }),
]);
export type HostAction = z.infer<typeof hostActionSchema>;

export interface ClientToServerEvents {
  'game:create': (req: { maxPlayers?: number }, ack: Ack<SessionInfo>) => void;
  'game:join': (req: { lobbyCode: string; name: string }, ack: Ack<SessionInfo>) => void;
  // SPEC R-11, R-13: while the holder is connected, the ack waits for its answer.
  'host:join': (req: { hostCode: string }, ack: Ack<SessionInfo>) => void;
  'session:resume': (req: { token: string }, ack: Ack<SessionInfo>) => void;
  'player:buzz': (ack: Ack<{ position: number }>) => void;
  // SPEC W-2 to W-5, W-13. A stake of 0 is a pass.
  'player:wager': (req: { side: WagerSide; stake: number }, ack: Ack<null>) => void;
  'host:action': (action: HostAction, ack: Ack<null>) => void;
  // A display-only screen asking for `both` waits for the holder's answer (SPEC R-13).
  'host:setView': (req: { view: HostView }, ack: Ack<null>) => void;
  // SPEC R-13: the holder approves or declines the open request for its controls.
  'host:answerRequest': (req: { approve: boolean }, ack: Ack<null>) => void;
  // SPEC R-13: the asking device gives up waiting.
  'host:cancelRequest': (ack: Ack<null>) => void;
  // SPEC R-14: the holder picks the lobby's join address from its own `joinOptions`.
  'host:setJoinUrl': (req: { url: string }, ack: Ack<null>) => void;
  // SPEC C-4, C-11: the question library. Host sessions only.
  'host:importSet': (req: { json: string }, ack: Ack<{ setId: string; name: string }>) => void;
  'host:exportSet': (req: { setId: string }, ack: Ack<{ fileName: string; json: string }>) => void;
  'host:deleteSet': (req: { setId: string }, ack: Ack<null>) => void;
  // SPEC C-13, C-14: save a set written in the editor. replaceId = the imported set it edits,
  // with the revision host:editSet gave; the save is refused if the set changed since.
  'host:saveSet': (
    req: { set: unknown; replaceId: string | null; revision: string | null },
    ack: Ack<{ setId: string; name: string }>,
  ) => void;
  // SPEC C-14: open an imported set in the editor, locking it to this device.
  'host:editSet': (req: { setId: string }, ack: Ack<{ json: string; revision: string }>) => void;
  // SPEC C-14: leave the editor without saving, releasing the lock.
  'host:closeEditor': (ack: Ack<null>) => void;
  // SPEC N-19: the server's Date.now(), so a screen can count down to deadlines in server time.
  'time:sync': (ack: Ack<{ now: number }>) => void;
}

export interface ServerToClientEvents {
  'game:view': (view: GameView) => void;
  /** This device's session ended, e.g. another device took over hosting (SPEC R-11). */
  'session:ended': (reason: string) => void;
  /** This device's claim on the host controls waits for the holder's answer (SPEC R-13). */
  'host:awaitingApproval': () => void;
}

// ---- Views (built per device by the server's view projector) ----

export interface PlayerSummary {
  id: string;
  name: string;
  score: number;
  connected: boolean;
}

export interface BoardCell {
  questionId: string;
  value: number;
  used: boolean;
}

export interface BoardColumn {
  /** Column key from setup (`set/category` or `set/category/sub-category`). */
  key: string;
  name: string;
  /** Parent category when the column is a sub-category (SPEC C-8). */
  parentName: string | null;
  cells: BoardCell[];
}

export interface CurrentQuestionView {
  questionId: string;
  categoryName: string;
  parentName: string | null;
  /** What it is worth: face value, times the multiplier for a bonus (SPEC C-6). */
  value: number;
  baseValue: number;
  /** Set only once the question is picked, so bonuses stay hidden until then (SPEC C-7). */
  bonusMultiplier: number | null;
  /** Null until the question is shown, except on host views with controls. */
  prompt: string | null;
  /** Only on host views with controls (SPEC R-6). */
  answer: string | null;
  /** Player ids in the order the server received their buzzes (SPEC G-5). */
  buzzOrder: string[];
  answeringPlayerId: string | null;
  wrongPlayerIds: string[];
  /** The host may close this unjudged: nobody buzzed within 15 s of it being shown (G-15). */
  canClose: boolean;
  /** The queue for #2 (G-16): betting opens when it runs out. Null when not waiting. */
  buzzWindow: TimerView | null;
  /** The betting round on this question, if there is one. Counts only: bets are private (W-6). */
  wagering: WageringView | null;
}

/**
 * A server timer (SPEC N-19; ARCHITECTURE AD-29). Screens count down to `endsAt` in the
 * server's time, so a late or resent view can't shift them, and never show more than
 * `seconds`, since a clock estimate can be a few milliseconds behind.
 */
export interface TimerView {
  /** When it runs out, in server epoch ms. */
  endsAt: number;
  /** Its full length. */
  seconds: number;
}

export interface WageringView {
  open: boolean;
  /** Bets (or passes) in so far, out of `eligible`. */
  placed: number;
  eligible: number;
  /** The betting timer (W-12); null once betting has closed. */
  timer: TimerView | null;
}

export interface MyWagerView {
  /** False for the player answering, players with 0 points, or players who were away (W-5, W-13). */
  eligible: boolean;
  cap: number;
  /** This player's own bet only (W-6). */
  placed: Wager | null;
}

/** Revealed after the first answer is judged (W-11). */
export interface Settlement {
  seq: number;
  questionId: string;
  answererId: string;
  correct: boolean;
  results: { playerId: string; side: WagerSide; stake: number; delta: number }[];
}

export interface Judgement {
  /** Increments with every judgement so clients can trigger sounds/effects once (SPEC G-10). */
  seq: number;
  playerId: string;
  correct: boolean;
}

export interface MyPlayerView {
  playerId: string;
  name: string;
  score: number;
  canBuzz: boolean;
  /** 1-based position in the buzz order, or null if not buzzed on this question. */
  buzzPosition: number | null;
  wager: MyWagerView | null;
}

export type ControlsRequestFrom = 'device' | 'display';

/** An address phones could open, and where it comes from: an adapter's name, PUBLIC_URL or this screen (R-14). */
export interface JoinOption {
  url: string;
  label: string;
}

export interface HostInfo {
  view: HostView;
  hostCode: string;
  /** Address phones should open; encoded in the join QR (SPEC R-9, R-14, AD-13). */
  joinUrl: string;
  /** Addresses the host can pick for the join QR, best guess first (SPEC R-14, AD-31). */
  joinOptions: JoinOption[];
  /** Another connected device holds the controls; this screen is display-only (R-11). */
  controlsElsewhere: boolean;
  /**
   * Who is asking this device, the holder, for the controls: a new device with the host code,
   * or the display-only screen. Null when nobody is, and always null on other devices (R-13).
   */
  controlsRequest: ControlsRequestFrom | null;
  /** Setup columns with no unplayed question left at some value; a replay repeats them (G-19). */
  repeatColumns: string[];
  /** Lobby setup (SPEC C-5, C-6). */
  setup: GameSetup;
  /** Every available set's categories, without questions or answers (SPEC C-4, C-5). */
  catalog: CatalogSet[];
}

export interface CatalogEntry {
  key: string;
  name: string;
  questionCount: number;
}

export interface CatalogCategory extends CatalogEntry {
  subcategories: CatalogEntry[];
}

export interface CatalogSet {
  id: string;
  name: string;
  description: string | null;
  builtIn: boolean;
  /** Open in the editor on some host's device, so it can't be edited or deleted (SPEC C-14). */
  editing: boolean;
  questionCount: number;
  categories: CatalogCategory[];
}

export interface GameView {
  role: Role;
  lobbyCode: string;
  phase: Phase;
  maxPlayers: number;
  players: PlayerSummary[];
  board: BoardColumn[];
  current: CurrentQuestionView | null;
  lastJudgement: Judgement | null;
  lastSettlement: Settlement | null;
  me: MyPlayerView | null;
  host: HostInfo | null;
  /**
   * At the end of a game only (SPEC G-22 to G-26; AD-32): every player's card for host
   * views, and only the player's own card for a phone. Null before then.
   */
  results: ResultsView | null;
}

/** An award on a player's card: its name and what it was for, with the figure (G-24). */
export interface AwardView {
  name: string;
  description: string;
}

/** One player's end-of-game card (SPEC G-22). Names are players' names; ties list everyone. */
export interface PlayerCard {
  playerId: string;
  name: string;
  /** 1 = first; tied players share a place. */
  place: number;
  score: number;
  right: number;
  wrong: number;
  /** Milliseconds from a question appearing to this player's buzz; null if they never buzzed. */
  quickestBuzzMs: number | null;
  /** The categories where their answers earned the most points; null if they earned none. */
  bestCategory: { names: string[]; points: number } | null;
  /** Null when steals were off (G-14). */
  steals: { count: number; nemesis: string[] } | null;
  /** Null when wagering was off (W-9). */
  wagering: {
    staked: number;
    betsWon: number;
    betsLost: number;
    pointsWon: number;
    pointsLost: number;
    doubters: string[];
    faithful: string[];
  } | null;
  awards: AwardView[];
}

export interface ResultsView {
  /** In standing order: first place first. */
  cards: PlayerCard[];
}
