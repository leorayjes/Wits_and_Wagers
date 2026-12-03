// End-to-end over real sockets: create, join, buzz, judge, privacy, reconnect.
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ClientToServerEvents,
  GameView,
  ServerToClientEvents,
  SessionInfo,
} from '@wits/shared';
import { createWitsServer, type WitsServer } from './app';
import { QuestionLibrary } from './library';
import { tinySet } from './testing';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: WitsServer;
let url: string;
const clients: Client[] = [];

beforeEach(async () => {
  const importDir = mkdtempSync(path.join(tmpdir(), 'wits-app-'));
  server = createWitsServer({
    library: QuestionLibrary.fromSets([tinySet], importDir),
    port: 0,
    lanAddress: '192.168.1.5',
  });
  await new Promise<void>((resolve) => server.httpServer.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await new Promise<void>((resolve) => {
    server.io.close(() => resolve());
  });
});

async function client(): Promise<{ socket: Client; views: GameView[] }> {
  const socket: Client = connect(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const views: GameView[] = [];
  socket.on('game:view', (v) => views.push(v));
  await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
  return { socket, views };
}

async function until<T>(read: () => T | undefined, ms = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = read();
    if (v !== undefined) return v;
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const last = (views: GameView[]) => views.at(-1);

function unwrap(r: { ok: true; data: SessionInfo } | { ok: false; message: string }): SessionInfo {
  if (!r.ok) throw new Error(r.message);
  return r.data;
}

describe('socket flow', () => {
  it('plays one question end to end without leaking the answer', async () => {
    const host = await client();
    const hostInfo = unwrap(await host.socket.emitWithAck('game:create', {}));
    const code = hostInfo.lobbyCode;

    const ann = await client();
    const bob = await client();
    unwrap(await ann.socket.emitWithAck('game:join', { lobbyCode: code, name: 'Ann' }));
    unwrap(await bob.socket.emitWithAck('game:join', { lobbyCode: code, name: 'Bob' }));

    await until(() => (last(host.views)?.players.length === 2 ? true : undefined));
    expect(last(host.views)?.host?.joinUrl).toBe('http://192.168.1.5:0');

    // No bonus questions here, so the scores are predictable (bonuses have their own tests).
    await host.socket.emitWithAck('host:action', {
      type: 'configure',
      columns: ['tiny/sci', 'tiny/geo'],
      bonusCount: 0,
      bonusMultiplier: 2,
    });
    expect((await host.socket.emitWithAck('host:action', { type: 'start' })).ok).toBe(true);
    await host.socket.emitWithAck('host:action', { type: 'select', questionId: 'tiny/sci-400' });

    // Early buzz is ignored (G-4).
    expect((await ann.socket.emitWithAck('player:buzz')).ok).toBe(false);

    await host.socket.emitWithAck('host:action', { type: 'show' });
    expect(await bob.socket.emitWithAck('player:buzz')).toEqual({
      ok: true,
      data: { position: 1 },
    });
    expect(await ann.socket.emitWithAck('player:buzz')).toEqual({
      ok: true,
      data: { position: 2 },
    });

    await host.socket.emitWithAck('host:action', { type: 'judge', correct: false });
    await host.socket.emitWithAck('host:action', { type: 'judge', correct: true });

    const final = await until(() => {
      const v = last(ann.views);
      return v?.phase === 'BOARD' && v.lastJudgement?.seq === 2 ? v : undefined;
    });
    expect(final.players.find((p) => p.name === 'Ann')?.score).toBe(400);
    expect(final.players.find((p) => p.name === 'Bob')?.score).toBe(0);

    for (const v of [...ann.views, ...bob.views]) {
      expect(JSON.stringify(v)).not.toContain('"Au"');
      expect(v.host).toBeNull();
    }
  });

  it('refuses a sixth player at the default limit (R-8)', async () => {
    const host = await client();
    const { lobbyCode } = unwrap(await host.socket.emitWithAck('game:create', {}));
    for (const name of ['A', 'B', 'C', 'D', 'E']) {
      const p = await client();
      unwrap(await p.socket.emitWithAck('game:join', { lobbyCode, name }));
    }
    const sixth = await client();
    const r = await sixth.socket.emitWithAck('game:join', { lobbyCode, name: 'F' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('FULL');
  });

  it('rejects host actions from players', async () => {
    const host = await client();
    const { lobbyCode } = unwrap(await host.socket.emitWithAck('game:create', {}));
    const ann = await client();
    unwrap(await ann.socket.emitWithAck('game:join', { lobbyCode, name: 'Ann' }));
    const r = await ann.socket.emitWithAck('host:action', { type: 'start' });
    expect(r.ok).toBe(false);
  });

  it('restores a player after reconnecting with their token (N-5)', async () => {
    const host = await client();
    const { lobbyCode } = unwrap(await host.socket.emitWithAck('game:create', {}));
    const ann = await client();
    const info = unwrap(await ann.socket.emitWithAck('game:join', { lobbyCode, name: 'Ann' }));
    ann.socket.disconnect();
    await until(() => (last(host.views)?.players[0]?.connected === false ? true : undefined));

    const again = await client();
    const resumed = unwrap(await again.socket.emitWithAck('session:resume', { token: info.token }));
    expect(resumed.playerId).toBe(info.playerId);
    await until(() => (last(host.views)?.players[0]?.connected ? true : undefined));
  });

  it('moves the shared screen to display-only when a controller joins (R-3, R-6)', async () => {
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    const hostCode = await until(() => last(display.views)?.host?.hostCode);
    const ctl = await client();
    unwrap(await ctl.socket.emitWithAck('host:join', { hostCode }));
    await until(() => (last(display.views)?.host?.view === 'display' ? true : undefined));
    await until(() => (last(ctl.views)?.host?.view === 'controller' ? true : undefined));
  });

  it('lets hosts import, export and delete sets; players can do none of it (C-4, C-11)', async () => {
    const host = await client();
    const { lobbyCode } = unwrap(await host.socket.emitWithAck('game:create', {}));
    const ann = await client();
    unwrap(await ann.socket.emitWithAck('game:join', { lobbyCode, name: 'Ann' }));

    const json = JSON.stringify({
      schemaVersion: 1,
      id: 'extra',
      name: 'Extra',
      categories: [
        { id: 'c', name: 'C', questions: [{ id: 'q', prompt: 'P', answer: 'Hidden', value: 100 }] },
      ],
    });
    expect((await ann.socket.emitWithAck('host:importSet', { json })).ok).toBe(false);
    expect((await ann.socket.emitWithAck('host:exportSet', { setId: 'tiny' })).ok).toBe(false);

    expect(await host.socket.emitWithAck('host:importSet', { json })).toEqual({
      ok: true,
      data: { setId: 'extra', name: 'Extra' },
    });
    await until(() =>
      last(host.views)?.host?.catalog.some((s) => s.id === 'extra') ? true : undefined,
    );

    const exported = await host.socket.emitWithAck('host:exportSet', { setId: 'extra' });
    expect(exported.ok && JSON.parse(exported.data.json).schemaVersion).toBe(2);

    // A lobby that picked the set loses that column when the set is deleted.
    await host.socket.emitWithAck('host:action', {
      type: 'configure',
      columns: ['tiny/sci', 'extra/c'],
      bonusCount: 1,
      bonusMultiplier: 2,
    });
    expect((await host.socket.emitWithAck('host:deleteSet', { setId: 'extra' })).ok).toBe(true);
    await until(() =>
      last(host.views)?.host?.setup.columns.join() === 'tiny/sci' ? true : undefined,
    );

    for (const v of ann.views) {
      expect(v.host).toBeNull();
      expect(JSON.stringify(v)).not.toContain('Hidden');
    }
  });
});
