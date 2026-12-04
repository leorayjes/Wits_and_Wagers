// End-to-end over real sockets: create, join, buzz, judge, privacy, reconnect.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ClientToServerEvents,
  GameView,
  HostAction,
  ServerToClientEvents,
  SessionInfo,
} from '@wits/shared';
import { contentSecurityPolicy, createWitsServer, type WitsServer } from './app';
import { PlayHistory } from './history';
import type { NetworkAddress } from './joinUrl';
import { QuestionLibrary } from './library';
import { tinySet } from './testing';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: WitsServer;
let history: PlayHistory;
/** This machine's adapters, as the server will read them (AD-31). */
let network: NetworkAddress[];
let url: string;
const clients: Client[] = [];

beforeEach(async () => {
  const importDir = mkdtempSync(path.join(tmpdir(), 'wits-app-'));
  history = PlayHistory.inMemory();
  network = [{ name: 'Wi-Fi', address: '192.168.1.5' }];
  server = createWitsServer({
    library: QuestionLibrary.fromSets([tinySet], importDir),
    history,
    port: 0,
    network: () => network,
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

async function until<T>(read: () => T | undefined, ms = 5000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = read();
    if (v !== undefined) return v;
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const last = (views: GameView[]) => views.at(-1);

/** Whether `key` appears as a property anywhere in `value` (a structural privacy check). */
function hasKey(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((v) => hasKey(v, key));
  if (value === null || typeof value !== 'object') return false;
  return Object.entries(value).some(([k, v]) => k === key || hasKey(v, key));
}

type Device = Awaited<ReturnType<typeof client>>;

/**
 * A new device asks for the host controls while `holder` is connected (R-13). Resolves once the
 * holder sees the request; `answer` is the asker's held ack.
 */
async function ask(holder: Device, hostCode: string) {
  const asker = await client();
  const told = new Promise<void>((resolve) => asker.socket.once('host:awaitingApproval', resolve));
  const answer = asker.socket.emitWithAck('host:join', { hostCode });
  await told;
  await until(() => (last(holder.views)?.host?.controlsRequest === 'device' ? true : undefined));
  return { asker, answer };
}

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
      wagering: false,
      steals: true,
      wagerSeconds: 20,
      queueSeconds: 5,
      closeSeconds: 15,
      awardsPerPlayer: 3,
      startingBank: 0,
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
      expect(v.current?.answer ?? null).toBeNull(); // structural, not a text search (T-6)
      expect(v.host).toBeNull();
    }

    // At the end, a phone gets only its own card; the host gets every card (G-23).
    await host.socket.emitWithAck('host:action', { type: 'end' });
    const annEnd = await until(() => last(ann.views)?.results ?? undefined);
    expect(annEnd.cards.map((c) => c.name)).toEqual(['Ann']);
    const bobEnd = await until(() => last(bob.views)?.results ?? undefined);
    expect(bobEnd.cards.map((c) => c.name)).toEqual(['Bob']);
    const hostEnd = await until(() => last(host.views)?.results ?? undefined);
    expect(hostEnd.cards.map((c) => c.name)).toEqual(['Ann', 'Bob']);
    expect(hostEnd.cards[0]?.awards.map((a) => a.name)).toContain('Champion');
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
    // The display is connected, so the controller waits for its approval (R-13).
    const { asker: ctl, answer } = await ask(display, hostCode);
    expect((await display.socket.emitWithAck('host:answerRequest', { approve: true })).ok).toBe(
      true,
    );
    unwrap(await answer);
    await until(() => (last(display.views)?.host?.view === 'display' ? true : undefined));
    expect(last(display.views)?.host?.controlsRequest).toBeNull();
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
      wagering: false,
      steals: true,
      wagerSeconds: 20,
      queueSeconds: 5,
      closeSeconds: 15,
      awardsPerPlayer: 3,
      startingBank: 0,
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

  it('runs a private betting round and reveals it after judging (W-1–W-11)', async () => {
    // Regression guard (T-6): this test once checked privacy by searching every view for
    // Bob's stake as text, which failed whenever the random lobby code contained those digits
    // (about 1 run in 500). Pin a lobby code that contains them, and check structure instead.
    (server.manager as unknown as { newLobbyCode: () => string }).newLobbyCode = () => '5173';
    const host = await client();
    const { lobbyCode } = unwrap(await host.socket.emitWithAck('game:create', {}));
    expect(lobbyCode).toBe('5173');
    const players = await Promise.all(['Ann', 'Bob', 'Cat'].map(() => client()));
    const ids: string[] = [];
    for (const [i, name] of ['Ann', 'Bob', 'Cat'].entries()) {
      const info = unwrap(await players[i]!.socket.emitWithAck('game:join', { lobbyCode, name }));
      ids.push(info.playerId!);
    }
    const [ann, bob, cat] = players as [
      (typeof players)[0],
      (typeof players)[0],
      (typeof players)[0],
    ];
    const act = (action: Parameters<typeof host.socket.emitWithAck<'host:action'>>[1]) =>
      host.socket.emitWithAck('host:action', action);

    await act({
      type: 'configure',
      columns: ['tiny/sci', 'tiny/geo'],
      bonusCount: 0,
      bonusMultiplier: 2,
      wagering: true,
      steals: false, // betting opens at the first buzz
      wagerSeconds: 20,
      queueSeconds: 5,
      closeSeconds: 15,
      awardsPerPlayer: 3,
      startingBank: 1000, // points to bet with (G-27)
    });
    await act({ type: 'start' });
    await act({ type: 'select', questionId: 'tiny/sci-400' });
    await act({ type: 'show' });
    unwrap2(await ann.socket.emitWithAck('player:buzz'));

    await until(() => (last(bob.views)?.me?.wager?.eligible ? true : undefined));
    expect(last(bob.views)?.me?.wager?.cap).toBe(200);
    expect((await ann.socket.emitWithAck('player:wager', { side: 'right', stake: 10 })).ok).toBe(
      false,
    );
    expect((await bob.socket.emitWithAck('player:wager', { side: 'wrong', stake: 173 })).ok).toBe(
      true,
    );

    // Only Bob's own device knows his bet (W-6).
    await until(() => (last(host.views)?.current?.wagering?.placed === 1 ? true : undefined));
    // Before settlement, a stake exists only in the bettor's own view (me.wager.placed).
    for (const c of [host, ann, cat]) {
      for (const v of c.views) expect(hasKey(v, 'stake'), JSON.stringify(v)).toBe(false);
    }
    expect(hasKey(last(bob.views), 'stake')).toBe(true);

    expect((await cat.socket.emitWithAck('player:wager', { side: 'right', stake: 0 })).ok).toBe(
      true,
    );
    await until(() => (last(host.views)?.phase === 'ANSWERING' ? true : undefined));
    await act({ type: 'judge', correct: true });

    const settled = await until(() => last(cat.views)?.lastSettlement ?? undefined);
    expect(settled.results).toEqual([{ playerId: ids[1], side: 'wrong', stake: 173, delta: -173 }]);
    const scores = Object.fromEntries(last(cat.views)!.players.map((p) => [p.name, p.score]));
    expect(scores).toEqual({ Ann: 1400, Bob: 827, Cat: 1000 });
  });

  it('keeps one host per game: no second controller, and only the holder has host powers (R-11, C-12)', async () => {
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    const hostCode = await until(() => last(display.views)?.host?.hostCode);
    const first = await ask(display, hostCode);
    await display.socket.emitWithAck('host:answerRequest', { approve: true });
    unwrap(await first.answer);
    const ctl = first.asker;
    await until(() => (last(display.views)?.host?.controlsElsewhere ? true : undefined));

    // A second device only asks; the controller declines, and nothing changes (R-13).
    const intruder = await ask(ctl, hostCode);
    expect(last(display.views)?.host?.controlsRequest).toBeNull(); // only the holder is asked
    expect((await display.socket.emitWithAck('host:answerRequest', { approve: true })).ok).toBe(
      false,
    );
    await ctl.socket.emitWithAck('host:answerRequest', { approve: false });
    const refused = await intruder.answer;
    expect(!refused.ok && refused.message).toMatch(/declined/);

    // The display-only screen has no host powers.
    expect((await display.socket.emitWithAck('host:action', { type: 'start' })).ok).toBe(false);
    expect((await display.socket.emitWithAck('host:exportSet', { setId: 'tiny' })).ok).toBe(false);
    expect((await ctl.socket.emitWithAck('host:exportSet', { setId: 'tiny' })).ok).toBe(true);

    // The controller approves the next ask: the new device takes over; the old is signed out.
    const ended = new Promise<string>((resolve) => ctl.socket.once('session:ended', resolve));
    const again = await ask(ctl, hostCode);
    await ctl.socket.emitWithAck('host:answerRequest', { approve: true });
    unwrap(await again.answer);
    expect(await ended).toMatch(/took over/);
    expect((await ctl.socket.emitWithAck('host:action', { type: 'start' })).ok).toBe(false);
    const exported = await again.asker.socket.emitWithAck('host:exportSet', { setId: 'tiny' });
    expect(exported.ok).toBe(true);
  });

  it('lets the display ask the controller for its controls back (R-13)', async () => {
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    const hostCode = await until(() => last(display.views)?.host?.hostCode);
    const first = await ask(display, hostCode);
    await display.socket.emitWithAck('host:answerRequest', { approve: true });
    unwrap(await first.answer);
    const ctl = first.asker;
    await until(() => (last(display.views)?.host?.controlsElsewhere ? true : undefined));

    const told = new Promise<void>((r) => display.socket.once('host:awaitingApproval', r));
    const back = display.socket.emitWithAck('host:setView', { view: 'both' });
    await told;
    await until(() => (last(ctl.views)?.host?.controlsRequest === 'display' ? true : undefined));
    const ended = new Promise<string>((resolve) => ctl.socket.once('session:ended', resolve));
    await ctl.socket.emitWithAck('host:answerRequest', { approve: true });
    expect((await back).ok).toBe(true);
    await ended;
    await until(() => (last(display.views)?.host?.view === 'both' ? true : undefined));
  });

  it('keeps one request at a time, and ends it when the asker cancels or leaves (R-13)', async () => {
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    const hostCode = await until(() => last(display.views)?.host?.hostCode);
    const first = await ask(display, hostCode);

    const other = await client();
    const busy = await other.socket.emitWithAck('host:join', { hostCode });
    expect(!busy.ok && busy.message).toMatch(/already asking/);

    // Cancelling answers the held join and clears the holder's prompt.
    expect((await first.asker.socket.emitWithAck('host:cancelRequest')).ok).toBe(true);
    expect((await first.answer).ok).toBe(false);
    await until(() => (last(display.views)?.host?.controlsRequest === null ? true : undefined));

    // An asker that disconnects withdraws its request too.
    const second = await ask(display, hostCode);
    second.answer.catch(() => undefined); // a disconnect rejects the pending ack
    second.asker.socket.disconnect();
    await until(() => (last(display.views)?.host?.controlsRequest === null ? true : undefined));
    expect(last(display.views)?.host?.view).toBe('both');
  });

  it('grants an open request when the holder drops, so nobody waits on it (R-11, R-13)', async () => {
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    const hostCode = await until(() => last(display.views)?.host?.hostCode);
    const { asker, answer } = await ask(display, hostCode);
    display.socket.disconnect();
    unwrap(await answer);
    await until(() => (last(asker.views)?.host?.view === 'controller' ? true : undefined));
  });

  it('grants an open request when the holder hides its controls (R-13)', async () => {
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    const hostCode = await until(() => last(display.views)?.host?.hostCode);
    const { answer } = await ask(display, hostCode);
    expect((await display.socket.emitWithAck('host:setView', { view: 'display' })).ok).toBe(true);
    unwrap(await answer);
    await until(() => (last(display.views)?.host?.controlsElsewhere ? true : undefined));
  });

  it('lets the host code claim the spot once the holder has left (R-11)', async () => {
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    const hostCode = await until(() => last(display.views)?.host?.hostCode);
    display.socket.disconnect();
    await new Promise((r) => setTimeout(r, 50));
    const newHost = await client();
    unwrap(await newHost.socket.emitWithAck('host:join', { hostCode }));
    await until(() => (last(newHost.views)?.host?.view === 'controller' ? true : undefined));
  });

  it('saves editor sets only from the device holding the controls (C-12, C-13)', async () => {
    const host = await client();
    const { lobbyCode } = unwrap(await host.socket.emitWithAck('game:create', {}));
    const ann = await client();
    unwrap(await ann.socket.emitWithAck('game:join', { lobbyCode, name: 'Ann' }));
    const set = {
      schemaVersion: 2,
      id: 'written',
      name: 'Written',
      categories: [
        {
          id: 'c',
          name: 'C',
          questions: [{ id: 'q', prompt: 'P', answer: 'A', value: 100 }],
          subcategories: [],
        },
      ],
    };
    const req = { set, replaceId: null, revision: null };
    expect((await ann.socket.emitWithAck('host:saveSet', req)).ok).toBe(false);
    expect(await host.socket.emitWithAck('host:saveSet', req)).toEqual({
      ok: true,
      data: { setId: 'written', name: 'Written' },
    });
    await until(() =>
      last(host.views)?.host?.catalog.some((s) => s.id === 'written') ? true : undefined,
    );
  });
});

describe('editor locks (C-14)', () => {
  const written = (answer: string) => ({
    schemaVersion: 2,
    id: 'shared',
    name: 'Shared',
    categories: [
      {
        id: 'c',
        name: 'C',
        questions: [{ id: 'q', prompt: 'P', answer, value: 100 }],
        subcategories: [],
      },
    ],
  });

  /** Two hosts in two games, and an imported set they could both edit. */
  async function twoHosts() {
    const a = await client();
    unwrap(await a.socket.emitWithAck('game:create', {}));
    const b = await client();
    unwrap(await b.socket.emitWithAck('game:create', {}));
    const saved = await a.socket.emitWithAck('host:saveSet', {
      set: written('First'),
      replaceId: null,
      revision: null,
    });
    expect(saved.ok).toBe(true);
    return { a, b };
  }

  const editing = (d: Device) =>
    last(d.views)?.host?.catalog.find((s) => s.id === 'shared')?.editing;

  it('locks a set to the device editing it, across games, until it saves', async () => {
    const { a, b } = await twoHosts();
    const opened = unwrap2(await a.socket.emitWithAck('host:editSet', { setId: 'shared' }));
    expect(JSON.parse(opened.json).id).toBe('shared');
    await until(() => (editing(b) ? true : undefined));

    // The other host can't open, delete or save over it.
    const refused = await b.socket.emitWithAck('host:editSet', { setId: 'shared' });
    expect(!refused.ok && refused.message).toMatch(/open in the editor on another host's device/);
    expect((await b.socket.emitWithAck('host:deleteSet', { setId: 'shared' })).ok).toBe(false);
    const over = await b.socket.emitWithAck('host:saveSet', {
      set: written('Theirs'),
      replaceId: 'shared',
      revision: opened.revision,
    });
    expect(over.ok).toBe(false);

    // Saving releases it, and the other host can open the new version.
    const save = await a.socket.emitWithAck('host:saveSet', {
      set: written('Mine'),
      replaceId: 'shared',
      revision: opened.revision,
    });
    expect(save.ok).toBe(true);
    await until(() => (editing(b) === false ? true : undefined));
    const next = unwrap2(await b.socket.emitWithAck('host:editSet', { setId: 'shared' }));
    expect(next.json).toContain('Mine');
  });

  it('releases the lock when the editor closes or its device disconnects', async () => {
    const { a, b } = await twoHosts();
    unwrap2(await a.socket.emitWithAck('host:editSet', { setId: 'shared' }));
    expect((await a.socket.emitWithAck('host:closeEditor')).ok).toBe(true);
    await until(() => (editing(b) === false ? true : undefined));

    unwrap2(await b.socket.emitWithAck('host:editSet', { setId: 'shared' }));
    await until(() => (editing(a) ? true : undefined));
    b.socket.disconnect();
    await until(() => (editing(a) === false ? true : undefined));
    unwrap2(await a.socket.emitWithAck('host:editSet', { setId: 'shared' }));
  });

  it('releases the lock when its device loses the controls (C-12)', async () => {
    const { a, b } = await twoHosts();
    unwrap2(await a.socket.emitWithAck('host:editSet', { setId: 'shared' }));
    await until(() => (editing(b) ? true : undefined));
    expect((await a.socket.emitWithAck('host:setView', { view: 'display' })).ok).toBe(true);
    await until(() => (editing(b) === false ? true : undefined));
  });

  it('refuses a save over a set that changed since it was opened, even with no lock', async () => {
    const { a, b } = await twoHosts();
    const stale = unwrap2(await a.socket.emitWithAck('host:editSet', { setId: 'shared' }));
    await a.socket.emitWithAck('host:closeEditor'); // as if its lock had lapsed
    const fresh = unwrap2(await b.socket.emitWithAck('host:editSet', { setId: 'shared' }));
    unwrap2(
      await b.socket.emitWithAck('host:saveSet', {
        set: written('Theirs'),
        replaceId: 'shared',
        revision: fresh.revision,
      }),
    );
    const late = await a.socket.emitWithAck('host:saveSet', {
      set: written('Mine'),
      replaceId: 'shared',
      revision: stale.revision,
    });
    expect(!late.ok && late.message).toMatch(/changed by someone else/);
    const now = unwrap2(await b.socket.emitWithAck('host:exportSet', { setId: 'shared' }));
    expect(now.json).toContain('Theirs');
  });

  it('never locks built-in sets; they are copied instead', async () => {
    const { a } = await twoHosts();
    const refused = await a.socket.emitWithAck('host:editSet', { setId: 'tiny' });
    expect(!refused.ok && refused.message).toMatch(/read-only/);
  });
});

function unwrap2<T>(r: { ok: true; data: T } | { ok: false; message: string }): T {
  if (!r.ok) throw new Error(r.message);
  return r.data;
}

describe('play history (G-20)', () => {
  it('records what one lobby shows, and a new lobby knows it will repeat', async () => {
    const host = await client();
    const { lobbyCode } = unwrap(await host.socket.emitWithAck('game:create', {}));
    const ann = await client();
    unwrap(await ann.socket.emitWithAck('game:join', { lobbyCode, name: 'Ann' }));
    const act = async (action: HostAction) =>
      expect((await host.socket.emitWithAck('host:action', action)).ok).toBe(true);
    await act({ type: 'start' });
    await act({ type: 'select', questionId: 'tiny/sci-200' });
    expect(history.lastShown.has('tiny/sci-200')).toBe(false); // picked, not yet seen
    await act({ type: 'show' });
    expect(history.lastShown.has('tiny/sci-200')).toBe(true);

    // Another lobby on the same server, never restarted, warns that Science will repeat.
    const other = await client();
    unwrap(await other.socket.emitWithAck('game:create', {}));
    const view = await until(() => last(other.views));
    expect(view.host!.repeatColumns).toEqual(['tiny/sci']);
  });

  it("forgets a deleted set's questions", async () => {
    const host = await client();
    unwrap(await host.socket.emitWithAck('game:create', {}));
    const saved = await host.socket.emitWithAck('host:saveSet', {
      set: {
        schemaVersion: 2,
        id: 'gone',
        name: 'Gone',
        categories: [
          {
            id: 'c',
            name: 'C',
            questions: [{ id: 'q', prompt: 'P', answer: 'A', value: 100 }],
            subcategories: [],
          },
        ],
      },
      replaceId: null,
      revision: null,
    });
    expect(saved.ok).toBe(true);
    history.record('gone/c-q', 1);
    history.record('tiny/sci-200', 2);
    expect((await host.socket.emitWithAck('host:deleteSet', { setId: 'gone' })).ok).toBe(true);
    expect([...history.lastShown.keys()]).toEqual(['tiny/sci-200']);
  });
});

describe('clock sync (N-19)', () => {
  it("answers with the server's clock, for countdowns in server time", async () => {
    const { socket } = await client();
    const before = Date.now();
    const answer = unwrap2(await socket.emitWithAck('time:sync'));
    expect(answer.now).toBeGreaterThanOrEqual(before);
    expect(answer.now).toBeLessThanOrEqual(Date.now());
  });
});

describe('join address (R-14)', () => {
  const wsl = { name: 'vEthernet (WSL)', address: '172.22.96.1' };

  it("lists the server's addresses, and the host's pick goes to every screen in the lobby", async () => {
    network.push(wsl);
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    const view = await until(() => last(display.views)?.host ?? undefined);
    expect(view.joinOptions).toEqual([
      { url: 'http://192.168.1.5:0', label: 'Wi-Fi' },
      { url: 'http://172.22.96.1:0', label: 'vEthernet (WSL)' },
    ]);
    expect(view.joinUrl).toBe('http://192.168.1.5:0'); // the best guess until a pick (R-9)

    const picked = await display.socket.emitWithAck('host:setJoinUrl', {
      url: 'http://172.22.96.1:0',
    });
    expect(picked.ok).toBe(true);
    await until(() =>
      last(display.views)?.host?.joinUrl === 'http://172.22.96.1:0' ? true : undefined,
    );

    // A controller that joins later shows the lobby's pick too.
    const { asker: ctl, answer } = await ask(display, view.hostCode);
    await display.socket.emitWithAck('host:answerRequest', { approve: true });
    unwrap(await answer);
    const ctlView = await until(() => last(ctl.views)?.host ?? undefined);
    expect(ctlView.joinUrl).toBe('http://172.22.96.1:0');
    expect(last(display.views)?.host?.joinUrl).toBe('http://172.22.96.1:0');
  });

  it('accepts only a listed address, from the device holding the controls', async () => {
    const display = await client();
    const info = unwrap(await display.socket.emitWithAck('game:create', {}));
    const hostCode = await until(() => last(display.views)?.host?.hostCode);

    const other = await display.socket.emitWithAck('host:setJoinUrl', {
      url: 'https://elsewhere.example',
    });
    expect(!other.ok && other.message).toMatch(/isn't one of this server's/);

    const phone = await client();
    unwrap(await phone.socket.emitWithAck('game:join', { lobbyCode: info.lobbyCode, name: 'Ann' }));
    const byPlayer = await phone.socket.emitWithAck('host:setJoinUrl', {
      url: 'http://192.168.1.5:0',
    });
    expect(byPlayer.ok).toBe(false);

    // Once a controller holds the controls, the display-only screen can't pick.
    const { answer } = await ask(display, hostCode);
    await display.socket.emitWithAck('host:answerRequest', { approve: true });
    unwrap(await answer);
    const byDisplay = await display.socket.emitWithAck('host:setJoinUrl', {
      url: 'http://192.168.1.5:0',
    });
    expect(byDisplay.ok).toBe(false);
  });

  it('lists an adapter that comes up after the server started', async () => {
    const display = await client();
    unwrap(await display.socket.emitWithAck('game:create', {}));
    await until(() => last(display.views)?.host ?? undefined);
    network.push(wsl);
    await display.socket.emitWithAck('host:action', { type: 'setMaxPlayers', maxPlayers: 6 });
    await until(() => (last(display.views)?.host?.joinOptions.length === 2 ? true : undefined));
    expect(
      (await display.socket.emitWithAck('host:setJoinUrl', { url: 'http://172.22.96.1:0' })).ok,
    ).toBe(true);
  });
});

describe('browser security and caching (N-20, N-21)', () => {
  it('sends the security headers, and caches hashed build files', async () => {
    const dist = mkdtempSync(path.join(tmpdir(), 'wits-dist-'));
    mkdirSync(path.join(dist, 'assets'));
    writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>t</title>');
    writeFileSync(path.join(dist, 'assets', 'index-abc123.js'), 'console.log(1)');
    const web = createWitsServer({
      library: QuestionLibrary.fromSets([tinySet], mkdtempSync(path.join(tmpdir(), 'wits-'))),
      clientDist: dist,
      port: 0,
    });
    await new Promise<void>((resolve) => web.httpServer.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(web.httpServer.address() as AddressInfo).port}`;
    try {
      const page = await fetch(`${base}/?code=1234`);
      expect(page.status).toBe(200);
      const csp = page.headers.get('content-security-policy')!;
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      // The page's own host, for sockets on browsers that don't count ws: as 'self'.
      expect(csp).toContain(`ws://${new URL(base).host}`);
      expect(page.headers.get('x-frame-options')).toBe('DENY');
      expect(page.headers.get('x-content-type-options')).toBe('nosniff');
      expect(page.headers.get('referrer-policy')).toBe('no-referrer');
      expect(page.headers.get('cache-control')).not.toContain('immutable'); // a new build shows

      const asset = await fetch(`${base}/assets/index-abc123.js`);
      expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      expect(asset.headers.get('content-security-policy')).toBeTruthy();
      expect((await fetch(`${base}/assets/gone.js`)).status).toBe(404); // not the page
    } finally {
      await new Promise<void>((resolve) => web.io.close(() => resolve()));
    }
  });

  it('names only a well-formed host in the policy', () => {
    expect(contentSecurityPolicy('192.168.1.5:3000')).toContain('wss://192.168.1.5:3000');
    expect(contentSecurityPolicy('[::1]:3000')).toContain('ws://[::1]:3000');
    expect(contentSecurityPolicy('evil; script-src *')).not.toContain('evil');
    expect(contentSecurityPolicy(undefined)).toContain("connect-src 'self';");
  });
});

describe('plain error messages (N-22)', () => {
  it("tells the host plainly when a set can't be stored, and logs the details", async () => {
    // A file where the import folder should be: every write fails with an error naming it.
    const blocked = path.join(mkdtempSync(path.join(tmpdir(), 'wits-')), 'question-sets');
    writeFileSync(blocked, 'not a folder');
    const logged: unknown[] = [];
    const broken = createWitsServer({
      library: QuestionLibrary.fromSets([tinySet], blocked),
      port: 0,
      log: (_message, err) => logged.push(err),
    });
    await new Promise<void>((resolve) => broken.httpServer.listen(0, '127.0.0.1', resolve));
    const port = (broken.httpServer.address() as AddressInfo).port;
    const host: Client = connect(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      forceNew: true,
    });
    try {
      unwrap(await host.emitWithAck('game:create', {}));
      const json = JSON.stringify({ ...tinySet, id: 'tiny2', name: 'Tiny 2' });
      const result = await host.emitWithAck('host:importSet', { json });
      expect(result.ok).toBe(false);
      const message = !result.ok ? result.message : '';
      expect(message).toBe(
        "The server couldn't import that set. Try again; if it keeps happening, the server's log says why.",
      );
      expect(message).not.toContain(blocked); // no file paths on screen
      expect(String(logged[0])).toContain('question-sets'); // the details are in the log
    } finally {
      host.disconnect();
      await new Promise<void>((resolve) => broken.io.close(() => resolve()));
    }
  });
});
