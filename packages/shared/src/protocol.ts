// Wire protocol between client and server (ARCHITECTURE AD-2, AD-3, AD-5).
// Clients send intents; the server answers with acks and pushes per-role views.
import { z } from 'zod';
import type { GameSetup } from './board';

export type Phase = 'LOBBY' | 'BOARD' | 'QUESTION_SELECTED' | 'BUZZING' | 'ANSWERING' | 'GAME_OVER';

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
  }),
]);
export type HostAction = z.infer<typeof hostActionSchema>;

export interface ClientToServerEvents {
  'game:create': (req: { maxPlayers?: number }, ack: Ack<SessionInfo>) => void;
  'game:join': (req: { lobbyCode: string; name: string }, ack: Ack<SessionInfo>) => void;
  'host:join': (req: { hostCode: string }, ack: Ack<SessionInfo>) => void;
  'session:resume': (req: { token: string }, ack: Ack<SessionInfo>) => void;
  'player:buzz': (ack: Ack<{ position: number }>) => void;
  'host:action': (action: HostAction, ack: Ack<null>) => void;
  'host:setView': (req: { view: HostView }, ack: Ack<null>) => void;
  // SPEC C-4, C-11: the question library. Host sessions only.
  'host:importSet': (req: { json: string }, ack: Ack<{ setId: string; name: string }>) => void;
  'host:exportSet': (req: { setId: string }, ack: Ack<{ fileName: string; json: string }>) => void;
  'host:deleteSet': (req: { setId: string }, ack: Ack<null>) => void;
}

export interface ServerToClientEvents {
  'game:view': (view: GameView) => void;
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
}

export interface HostInfo {
  view: HostView;
  hostCode: string;
  /** Address phones should open; encoded in the join QR (SPEC R-9, AD-13). */
  joinUrl: string;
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
  me: MyPlayerView | null;
  host: HostInfo | null;
}
