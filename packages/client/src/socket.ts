// One socket per tab. It always connects to the page's own origin (ARCHITECTURE AD-12).
import type {
  ClientToServerEvents,
  HostAction,
  ServerToClientEvents,
  SessionInfo,
} from '@wits/shared';
import { io, type Socket } from 'socket.io-client';

export type WitsSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export const socket: WitsSocket = io();

/** Sends a host action; resolves to an error message, or null on success. */
export async function hostAction(action: HostAction): Promise<string | null> {
  const result = await socket.emitWithAck('host:action', action);
  return result.ok ? null : result.message;
}

// Session tokens live in sessionStorage (per tab), so a reload resumes the same seat while
// several tabs on one computer can still play different roles during testing (AD-8).
const KEY = 'wits.session';

export function saveSession(info: SessionInfo): void {
  sessionStorage.setItem(KEY, JSON.stringify(info));
}

export function loadSession(): SessionInfo | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SessionInfo) : null;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  sessionStorage.removeItem(KEY);
}
