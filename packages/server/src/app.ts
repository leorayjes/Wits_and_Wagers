// HTTP + Socket.IO wiring (ARCHITECTURE AD-2, AD-12). One port serves the client and sockets.
import { existsSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import path from 'node:path';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import {
  type ClientToServerEvents,
  type ServerToClientEvents,
  type SessionInfo,
  fail,
  hostActionSchema,
  ok,
} from '@wits/shared';
import type { Game } from './game';
import { EditLocks } from './editLocks';
import { bestJoinUrl, joinOptions, type NetworkAddress } from './joinUrl';
import { PlayHistory } from './history';
import type { QuestionLibrary } from './library';
import {
  type ControlsRequest,
  GameManager,
  type Granted,
  hasControls,
  type Retired,
  type Session,
} from './manager';
import { projectView } from './project';

interface SocketData {
  token: string | null;
  origin: string | undefined;
}

type WitsSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;
type WitsIo = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export interface WitsServerOptions {
  library: QuestionLibrary;
  /** When each question was last shown (G-20); kept in memory only when left out. */
  history?: PlayHistory;
  /** Folder with the built client; skipped if missing (e.g. in dev, where Vite serves it). */
  clientDist?: string;
  publicUrl?: string;
  /** Where server-side failures are reported (N-22); the console when left out. */
  log?: (message: string, err: unknown) => void;
  /** This machine's adapter addresses, read when views are sent (AD-31); none when left out. */
  network?: () => NetworkAddress[];
  port: number;
}

export interface WitsServer {
  httpServer: HttpServer;
  io: WitsIo;
  manager: GameManager;
}

/**
 * The Content Security Policy for a page served at `host` (SPEC N-20; AD-33). The game's own
 * scripts and styles only; data and blob URLs for the QR code and the screen-wake video; and
 * sockets to this server. The host is named for ws:/wss:, which older Safari doesn't count
 * as 'self'.
 */
export function contentSecurityPolicy(host: string | undefined): string {
  const self = host && /^[A-Za-z0-9.:[\]-]+$/.test(host) ? ` ws://${host} wss://${host}` : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    `connect-src 'self'${self}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function createWitsServer(opts: WitsServerOptions): WitsServer {
  const app = express();
  app.disable('x-powered-by');
  // Browser security headers on every response (SPEC N-20; AD-33).
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': contentSecurityPolicy(req.headers.host),
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });
  app.get('/healthz', (_req, res) => {
    res.type('text/plain').send('ok');
  });
  if (opts.clientDist && existsSync(path.join(opts.clientDist, 'index.html'))) {
    const indexHtml = path.join(opts.clientDist, 'index.html');
    // Built files carry a hash in their names, so a browser can keep them (N-21; AD-33). A
    // missing one is a 404, not the page.
    app.use(
      '/assets',
      express.static(path.join(opts.clientDist, 'assets'), {
        immutable: true,
        maxAge: '1y',
        fallthrough: false,
      }),
    );
    app.use(express.static(opts.clientDist));
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      res.sendFile(indexHtml);
    });
  }

  const httpServer = createServer(app);
  // Room for a 1 MB question-set import plus JSON escaping (SPEC C-11).
  const io: WitsIo = new Server(httpServer, { serveClient: false, maxHttpBufferSize: 3e6 });
  const history = opts.history ?? PlayHistory.inMemory();
  const manager = new GameManager({ library: opts.library, history });
  /** Imported sets open in the editor, server-wide (SPEC C-14, AD-26). */
  const locks = new EditLocks();

  const readNetwork = opts.network ?? (() => []);

  /**
   * The join addresses this socket's host can pick from, and the one in its QR: the lobby's
   * pick if the host made one, else the best guess for this screen (R-9, R-14, AD-31).
   */
  const joinFor = (socket: WitsSocket, game: Game, network: readonly NetworkAddress[]) => {
    const options = joinOptions({
      publicUrl: opts.publicUrl,
      displayOrigin: socket.data.origin,
      network,
      fallbackPort: opts.port,
    });
    // A pick made on another screen may not be on this one's list; it stays listed.
    if (game.joinUrl && !options.some((o) => o.url === game.joinUrl)) {
      options.unshift({ url: game.joinUrl, label: 'Picked earlier' });
    }
    return { joinUrl: game.joinUrl ?? bestJoinUrl(options, opts.port), joinOptions: options };
  };

  /** Sends every device in the lobby its own filtered view (AD-5). */
  const broadcast = (game: Game) => {
    syncTimer(game);
    // Read once per broadcast, and only if a host is connected (N-10).
    let network: NetworkAddress[] | null = null;
    let catalog: ReturnType<typeof opts.library.catalog> | null = null;
    const request = manager.controlsRequest(game.lobbyCode);
    const controlsRequest = request ? (request.claimant ? 'display' : 'device') : null;
    for (const session of manager.sessionsFor(game.lobbyCode)) {
      for (const socketId of session.sockets) {
        const socket = io.sockets.sockets.get(socketId);
        if (socket) {
          const hostCatalog =
            session.role === 'host'
              ? (catalog ??= opts.library.catalog((id) => locks.isLocked(id)))
              : [];
          const hosting = {
            controlsElsewhere: manager.controlsElsewhere(session),
            controlsRequest,
          } as const;
          const join =
            session.role === 'host'
              ? joinFor(socket, game, (network ??= readNetwork()))
              : { joinUrl: '', joinOptions: [] };
          socket.emit('game:view', projectView(game, session, join, hostCatalog, hosting));
        }
      }
    }
  };

  /**
   * One timer per lobby wakes the game at its next deadline: the wait for a second buzz
   * (SPEC G-16) or the end of betting (W-12; AD-18). The game holds the deadlines.
   */
  const timers = new Map<string, { deadline: number; timer: NodeJS.Timeout }>();
  const syncTimer = (game: Game) => {
    const deadline = game.nextDeadline();
    const existing = timers.get(game.lobbyCode);
    if (existing && existing.deadline === deadline) return;
    if (existing) {
      clearTimeout(existing.timer);
      timers.delete(game.lobbyCode);
    }
    if (deadline === null) return;
    const timer = setTimeout(
      () => {
        timers.delete(game.lobbyCode);
        if (game.expireDeadline()) broadcast(game);
      },
      Math.max(0, deadline - game.now()) + 10,
    );
    timer.unref();
    timers.set(game.lobbyCode, { deadline, timer });
  };

  /** After the library changes, every lobby's hosts need the new catalog (SPEC C-4). */
  const broadcastAll = () => {
    const valid = opts.library.allColumnKeys();
    for (const game of manager.allGames()) {
      game.pruneSetup(valid);
      broadcast(game);
    }
  };

  /** Ends the edit locks these sockets hold; every lobby's hosts see the sets free (C-14). */
  const releaseLocks = (socketIds: Iterable<string>) => {
    let released = false;
    for (const id of socketIds) released = locks.release(id).length > 0 || released;
    if (released) broadcastAll();
  };

  /**
   * A plain message for the host when the server couldn't store a set (SPEC N-22). The
   * error itself can name files and folders, so it goes to the log instead.
   */
  const log = opts.log ?? ((message: string, err: unknown) => console.error(message, err));
  const serverTrouble = (what: 'import' | 'save' | 'delete', err: unknown) => {
    log(`Could not ${what} a question set:`, err);
    const doing = { import: 'import that set', save: 'save the set', delete: 'delete the set' };
    return fail(
      'BAD_REQUEST',
      `The server couldn't ${doing[what]}. Try again; if it keeps happening, the server's log says why.`,
    );
  };

  /** The message for a set another device has open in the editor (C-14). */
  const lockedMessage = (setId: string) =>
    `"${opts.library.get(setId)?.name ?? setId}" is open in the editor on another host's ` +
    "device. Try again once they've saved or closed it.";

  const refreshConnected = (game: Game, session: Session) => {
    if (!session.playerId) return;
    const player = game.players.get(session.playerId);
    if (player) player.connected = session.sockets.size > 0;
  };

  /** Binds a socket to a session, leaving any session it held before. */
  const bind = (socket: WitsSocket, game: Game, session: Session): SessionInfo => {
    unbind(socket);
    socket.data.token = session.token;
    session.sockets.add(socket.id);
    refreshConnected(game, session);
    return {
      token: session.token,
      role: session.role,
      lobbyCode: game.lobbyCode,
      playerId: session.playerId,
    };
  };

  const unbind = (socket: WitsSocket) => {
    const token = socket.data.token;
    if (!token) return;
    socket.data.token = null;
    const session = manager.getSession(token);
    if (!session) return;
    session.sockets.delete(socket.id);
    const game = manager.getGame(session.lobbyCode);
    if (game) {
      refreshConnected(game, session);
      // A phone that drops mid-bet must not hold up the round (W-13).
      game.closeWageringIfAllIn();
      settle(game.lobbyCode); // the holder may just have gone (R-13)
      broadcast(game);
    }
  };

  const current = (socket: WitsSocket) => {
    const session = socket.data.token ? manager.getSession(socket.data.token) : undefined;
    const game = session ? manager.getGame(session.lobbyCode) : undefined;
    return session && game ? { session, game } : null;
  };

  /** Host powers belong to the device holding the controls (SPEC R-11, C-12). */
  const holder = (socket: WitsSocket) => {
    const ctx = current(socket);
    return ctx && hasControls(ctx.session) ? ctx : null;
  };

  /** Tells a device that lost the controls; a signed-out controller goes back to the start. */
  const notifyRetired = (retired: Retired | null) => {
    if (!retired) return;
    releaseLocks(retired.session.sockets); // no controls, so no editor (C-12, C-14)
    if (!retired.signedOut) return;
    for (const socketId of retired.session.sockets) {
      const socket = io.sockets.sockets.get(socketId);
      if (!socket) continue;
      socket.data.token = null;
      socket.emit('session:ended', 'Another device took over hosting this game.');
    }
    retired.session.sockets.clear();
  };

  /**
   * Devices waiting for the holder's answer, by socket id: how to answer their held ack
   * (SPEC R-13, AD-25). The request itself lives in the manager.
   */
  const waiting = new Map<
    string,
    { granted: (granted: Granted) => void; refused: (message: string) => void }
  >();

  /** Ends a request: answers the asker's held ack and refreshes everyone's view (R-13). */
  const finish = (request: ControlsRequest, granted: Granted | null, refusal: string) => {
    const asker = waiting.get(request.socketId);
    waiting.delete(request.socketId);
    if (granted) notifyRetired(granted.retired);
    if (granted) asker?.granted(granted);
    else asker?.refused(refusal);
    const game = manager.getGame(request.lobbyCode);
    if (game) broadcast(game);
  };

  /** If the holder has gone, the open request is granted, so nobody waits on it (R-11, R-13). */
  const settle = (lobbyCode: string) => {
    const settled = manager.settleRequest(lobbyCode);
    if (settled) finish(settled.request, settled.granted, '');
  };

  /** Parks a held ack until the holder answers, and tells the asker it is waiting (R-13). */
  const awaitAnswer = (
    socket: WitsSocket,
    game: Game,
    answer: { granted: (granted: Granted) => void; refused: (message: string) => void },
  ) => {
    waiting.set(socket.id, answer);
    socket.emit('host:awaitingApproval');
    broadcast(game); // the holder sees the request
  };

  io.on('connection', (socket: WitsSocket) => {
    socket.data.token = null;
    socket.data.origin = socket.handshake.headers.origin;

    socket.on('game:create', (req, ack) => {
      if (typeof ack !== 'function') return;
      const maxPlayers = typeof req?.maxPlayers === 'number' ? req.maxPlayers : undefined;
      const created = manager.createGame(maxPlayers);
      if (!created.ok) return ack(created);
      const info = bind(socket, created.data.game, created.data.session);
      ack(ok(info));
      broadcast(created.data.game);
    });

    socket.on('game:join', (req, ack) => {
      if (typeof ack !== 'function') return;
      if (typeof req?.lobbyCode !== 'string' || typeof req?.name !== 'string') {
        return ack(fail('BAD_REQUEST', 'Enter a game code and a name.'));
      }
      const joined = manager.joinAsPlayer(req.lobbyCode, req.name);
      if (!joined.ok) return ack(joined);
      const info = bind(socket, joined.data.game, joined.data.session);
      ack(ok(info));
      broadcast(joined.data.game);
    });

    socket.on('host:join', (req, ack) => {
      if (typeof ack !== 'function') return;
      if (typeof req?.hostCode !== 'string') return ack(fail('BAD_REQUEST', 'Enter a host code.'));
      const joined = manager.joinAsHost(req.hostCode, socket.id);
      if (!joined.ok) return ack(joined);
      const { game, claim } = joined.data;
      const enter = (granted: Granted) => ack(ok(bind(socket, game, granted.session)));
      if (claim.kind === 'asked') {
        // The holder is connected: the ack waits for its answer (R-13).
        return awaitAnswer(socket, game, {
          granted: enter,
          refused: (message) => ack(fail('NOT_ALLOWED', message)),
        });
      }
      notifyRetired(claim.retired);
      enter(claim);
      broadcast(game);
    });

    socket.on('session:resume', (req, ack) => {
      if (typeof ack !== 'function') return;
      if (typeof req?.token !== 'string') return ack(fail('BAD_REQUEST', 'Missing token.'));
      const resumed = manager.resume(req.token);
      if (!resumed.ok) return ack(resumed);
      const info = bind(socket, resumed.data.game, resumed.data.session);
      ack(ok(info));
      broadcast(resumed.data.game);
    });

    socket.on('player:wager', (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = current(socket);
      if (!ctx || !ctx.session.playerId) return ack(fail('NOT_ALLOWED', 'Join as a player first.'));
      const result = ctx.game.placeWager(ctx.session.playerId, req?.side, req?.stake);
      ack(result);
      if (result.ok) {
        manager.touch(ctx.game.lobbyCode);
        broadcast(ctx.game);
      }
    });

    socket.on('player:buzz', (ack) => {
      // Stamp first, before any other work (AD-6).
      const at = process.hrtime.bigint();
      if (typeof ack !== 'function') return;
      const ctx = current(socket);
      if (!ctx || !ctx.session.playerId) return ack(fail('NOT_ALLOWED', 'Join as a player first.'));
      const result = ctx.game.buzz(ctx.session.playerId, at);
      ack(result);
      if (result.ok) {
        manager.touch(ctx.game.lobbyCode);
        broadcast(ctx.game);
      }
    });

    socket.on('host:action', (rawAction, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = holder(socket); // R-11, C-12
      if (!ctx) return ack(fail('NOT_ALLOWED', 'Only the host holding the controls can do that.'));
      const parsed = hostActionSchema.safeParse(rawAction);
      if (!parsed.success) return ack(fail('BAD_REQUEST', 'Unknown action.'));
      const result = ctx.game.hostAction(parsed.data);
      ack(result);
      if (result.ok) {
        manager.touch(ctx.game.lobbyCode);
        broadcast(ctx.game);
      }
    });

    socket.on('host:setJoinUrl', (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = holder(socket); // R-11
      if (!ctx) return ack(fail('NOT_ALLOWED', 'Only the host holding the controls can do that.'));
      // Only an address on this screen's own list: nobody can put any address in the QR (R-14).
      const { joinOptions: options } = joinFor(socket, ctx.game, readNetwork());
      if (typeof req?.url !== 'string' || !options.some((o) => o.url === req.url)) {
        return ack(fail('BAD_REQUEST', "That address isn't one of this server's."));
      }
      ctx.game.joinUrl = req.url;
      ack(ok(null));
      manager.touch(ctx.game.lobbyCode);
      broadcast(ctx.game);
    });

    socket.on('host:setView', (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = current(socket);
      if (!ctx || ctx.session.role !== 'host') return ack(fail('NOT_ALLOWED', 'Host only.'));
      if (ctx.session.hostView === 'controller') {
        return ack(fail('NOT_ALLOWED', 'A controller stays a controller.'));
      }
      if (req?.view === 'display') {
        ctx.session.hostView = 'display'; // gives up the controls
        ack(ok(null));
        releaseLocks(ctx.session.sockets); // and with them the editor (C-12, C-14)
        settle(ctx.game.lobbyCode); // an open request gets them (R-13)
      } else if (req?.view === 'both') {
        // Taking the controls back follows the same rules as a host-code claim (R-11, R-13).
        const taken = manager.takeControls(ctx.session, socket.id);
        if (!taken.ok) return ack(taken);
        if (taken.data.kind === 'asked') {
          return awaitAnswer(socket, ctx.game, {
            granted: () => ack(ok(null)),
            refused: (message) => ack(fail('NOT_ALLOWED', message)),
          });
        }
        notifyRetired(taken.data.retired);
        ack(ok(null));
      } else {
        return ack(fail('BAD_REQUEST', 'Choose display or both.'));
      }
      broadcast(ctx.game);
    });

    socket.on('host:answerRequest', (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = holder(socket); // R-11, R-13
      if (!ctx) return ack(fail('NOT_ALLOWED', 'Only the host holding the controls can do that.'));
      if (typeof req?.approve !== 'boolean') return ack(fail('BAD_REQUEST', 'Approve or decline.'));
      const answered = manager.answerRequest(ctx.session, req.approve);
      if (!answered.ok) return ack(answered);
      ack(ok(null)); // before a controller that approved is signed out
      finish(answered.data.request, answered.data.granted, 'The host declined.');
    });

    socket.on('host:cancelRequest', (ack) => {
      if (typeof ack !== 'function') return;
      const request = manager.withdrawRequest(socket.id);
      if (!request) return ack(fail('NOT_FOUND', 'Nothing to cancel.'));
      finish(request, null, 'You cancelled the request.');
      ack(ok(null));
    });

    // ---- Question library (SPEC C-4, C-11): host sessions only, never plain HTTP, ----
    // ---- because sets contain answers (R-6).                                      ----
    socket.on('host:importSet', async (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = holder(socket); // R-11, C-12
      if (!ctx) return ack(fail('NOT_ALLOWED', 'Only the host holding the controls can do that.'));
      if (typeof req?.json !== 'string') return ack(fail('BAD_REQUEST', 'Choose a file.'));
      try {
        const result = await opts.library.importSet(req.json);
        if (!result.ok) return ack(result);
        ack(ok({ setId: result.data.id, name: result.data.name }));
        broadcastAll();
      } catch (err) {
        ack(serverTrouble('import', err));
      }
    });

    socket.on('host:exportSet', (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = holder(socket); // R-11, C-12
      if (!ctx) return ack(fail('NOT_ALLOWED', 'Only the host holding the controls can do that.'));
      if (typeof req?.setId !== 'string') return ack(fail('BAD_REQUEST', 'Choose a set.'));
      ack(opts.library.exportSet(req.setId));
    });

    socket.on('host:editSet', (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = holder(socket); // R-11, C-12
      if (!ctx) return ack(fail('NOT_ALLOWED', 'Only the host holding the controls can do that.'));
      if (typeof req?.setId !== 'string') return ack(fail('BAD_REQUEST', 'Choose a set.'));
      const exported = opts.library.exportSet(req.setId);
      if (!exported.ok) return ack(exported);
      if (!opts.library.isImported(req.setId)) {
        return ack(fail('NOT_ALLOWED', 'Built-in sets are read-only. Copy it first.'));
      }
      if (!locks.acquire(req.setId, socket.id)) {
        return ack(fail('NOT_ALLOWED', lockedMessage(req.setId)));
      }
      ack(ok({ json: exported.data.json, revision: opts.library.revision(req.setId)! }));
      broadcastAll(); // other hosts see it being edited (C-14)
    });

    socket.on('host:closeEditor', (ack) => {
      if (typeof ack !== 'function') return;
      releaseLocks([socket.id]);
      ack(ok(null));
    });

    socket.on('host:saveSet', async (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = holder(socket); // R-11, C-12
      if (!ctx) return ack(fail('NOT_ALLOWED', 'Only the host holding the controls can do that.'));
      const replaceId = typeof req?.replaceId === 'string' ? req.replaceId : null;
      let replace: { id: string; revision: string } | null = null;
      if (replaceId !== null) {
        if (typeof req?.revision !== 'string') {
          return ack(fail('BAD_REQUEST', 'Open the set in the editor before saving over it.'));
        }
        // C-14: not over a set another device has open.
        if (locks.lockedAgainst(replaceId, socket.id)) {
          return ack(fail('NOT_ALLOWED', lockedMessage(replaceId)));
        }
        replace = { id: replaceId, revision: req.revision };
      }
      try {
        const result = await opts.library.saveSet(req?.set, replace);
        if (!result.ok) return ack(result);
        ack(ok({ setId: result.data.id, name: result.data.name }));
        locks.release(socket.id); // saving closes the editor (C-14)
        broadcastAll();
      } catch (err) {
        ack(serverTrouble('save', err));
      }
    });

    socket.on('host:deleteSet', async (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = holder(socket); // R-11, C-12
      if (!ctx) return ack(fail('NOT_ALLOWED', 'Only the host holding the controls can do that.'));
      if (typeof req?.setId !== 'string') return ack(fail('BAD_REQUEST', 'Choose a set.'));
      if (locks.lockedAgainst(req.setId, null)) {
        return ack(fail('NOT_ALLOWED', lockedMessage(req.setId))); // C-14
      }
      try {
        const result = await opts.library.deleteSet(req.setId);
        ack(result);
        if (!result.ok) return;
        locks.forget(req.setId);
        history.forgetSet(req.setId); // G-20
        broadcastAll();
      } catch (err) {
        ack(serverTrouble('delete', err));
      }
    });

    // SPEC N-19, AD-29: lets each screen estimate the server's clock for countdowns.
    socket.on('time:sync', (ack) => {
      if (typeof ack !== 'function') return;
      ack(ok({ now: Date.now() }));
    });

    socket.on('disconnect', () => {
      // A device that leaves while asking for the controls withdraws its request (R-13).
      const request = manager.withdrawRequest(socket.id);
      if (request) finish(request, null, '');
      releaseLocks([socket.id]); // a lost device can't keep a set locked (C-14)
      unbind(socket);
    });
  });

  return { httpServer, io, manager };
}
