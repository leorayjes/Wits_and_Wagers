// The server's clock, as seen from this screen (SPEC N-19; ARCHITECTURE AD-29). Views carry
// deadlines in server time; countdowns compare them with `serverNow()`, so every screen
// reaches zero when the server closes the window, whatever its own clock says.
import { socket } from './socket';

export interface ClockSample {
  /** Local Date.now() when the ping was sent and when the answer came back. */
  sentAt: number;
  receivedAt: number;
  /** The server's Date.now() in its answer. */
  serverAt: number;
}

/**
 * Server time minus local time, from the sample with the shortest round trip: its answer
 * was least delayed, so assuming it was stamped halfway through is least wrong.
 */
export function offsetFrom(samples: readonly ClockSample[]): number {
  let best: ClockSample | null = null;
  for (const s of samples) {
    if (!best || s.receivedAt - s.sentAt < best.receivedAt - best.sentAt) best = s;
  }
  return best ? best.serverAt - (best.sentAt + best.receivedAt) / 2 : 0;
}

/** Recent samples only, so a clock that changed (or a network that did) is caught. */
const KEEP = 10;
const RESYNC_MS = 60_000;

let samples: ClockSample[] = [];
let offset = 0;

/** The server's Date.now(), estimated. Zero offset until the first answer. */
export function serverNow(): number {
  return Date.now() + offset;
}

async function sample(): Promise<void> {
  const sentAt = Date.now();
  const result = await socket.timeout(5000).emitWithAck('time:sync');
  const receivedAt = Date.now();
  if (!result.ok) return;
  samples = [...samples, { sentAt, receivedAt, serverAt: result.data.now }].slice(-KEEP);
  offset = offsetFrom(samples);
}

/** A few pings one after another; a lost one is just skipped. */
async function sync(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    try {
      await sample();
    } catch {
      return; // disconnected or timed out: the next connect syncs again
    }
  }
}

let started = false;

/** Keeps the estimate fresh for the life of the page. Safe to call more than once. */
export function startClockSync(): void {
  if (started) return;
  started = true;
  // A reconnect may mean a new network path, or a phone that slept with its clock adjusted.
  socket.on('connect', () => {
    samples = [];
    void sync(5);
  });
  if (socket.connected) void sync(5);
  setInterval(() => {
    if (socket.connected) void sync(2);
  }, RESYNC_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && socket.connected) void sync(3);
  });
}
