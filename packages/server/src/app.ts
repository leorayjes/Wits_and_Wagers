// HTTP + Socket.IO wiring (ARCHITECTURE AD-2, AD-12). One port serves the client and sockets.
import { existsSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import path from 'node:path';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import {
  type ClientToServerEvents,
  type QuestionSet,
  type ServerToClientEvents,
  type SessionInfo,
  fail,
  hostActionSchema,
  ok,
} from '@wits/shared';
import type { Game } from './game';
import { resolveJoinUrl } from './joinUrl';
import { GameManager, type Session } from './manager';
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
  questionSet: QuestionSet;
  /** Folder with the built client; skipped if missing (e.g. in dev, where Vite serves it). */
  clientDist?: string;
  publicUrl?: string;
  lanAddress?: string | null;
  port: number;
}

export interface WitsServer {
  httpServer: HttpServer;
  io: WitsIo;
  manager: GameManager;
}

export function createWitsServer(opts: WitsServerOptions): WitsServer {
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => {
    res.type('text/plain').send('ok');
  });
  if (opts.clientDist && existsSync(path.join(opts.clientDist, 'index.html'))) {
    const indexHtml = path.join(opts.clientDist, 'index.html');
    app.use(express.static(opts.clientDist));
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      res.sendFile(indexHtml);
    });
  }

  const httpServer = createServer(app);
  const io: WitsIo = new Server(httpServer, { serveClient: false });
  const manager = new GameManager({ questionSet: opts.questionSet });

  const joinUrlFor = (socket: WitsSocket) =>
    resolveJoinUrl({
      publicUrl: opts.publicUrl,
      displayOrigin: socket.data.origin,
      lanAddress: opts.lanAddress,
      fallbackPort: opts.port,
    });

  /** Sends every device in the lobby its own filtered view (AD-5). */
  const broadcast = (game: Game) => {
    for (const session of manager.sessionsFor(game.lobbyCode)) {
      for (const socketId of session.sockets) {
        const socket = io.sockets.sockets.get(socketId);
        if (socket) socket.emit('game:view', projectView(game, session, joinUrlFor(socket)));
      }
    }
  };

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
      broadcast(game);
    }
  };

  const current = (socket: WitsSocket) => {
    const session = socket.data.token ? manager.getSession(socket.data.token) : undefined;
    const game = session ? manager.getGame(session.lobbyCode) : undefined;
    return session && game ? { session, game } : null;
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
      const joined = manager.joinAsHost(req.hostCode);
      if (!joined.ok) return ack(joined);
      const info = bind(socket, joined.data.game, joined.data.session);
      ack(ok(info));
      broadcast(joined.data.game);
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
      const ctx = current(socket);
      if (!ctx || ctx.session.role !== 'host') return ack(fail('NOT_ALLOWED', 'Host only.'));
      const parsed = hostActionSchema.safeParse(rawAction);
      if (!parsed.success) return ack(fail('BAD_REQUEST', 'Unknown action.'));
      const result = ctx.game.hostAction(parsed.data);
      ack(result);
      if (result.ok) {
        manager.touch(ctx.game.lobbyCode);
        broadcast(ctx.game);
      }
    });

    socket.on('host:setView', (req, ack) => {
      if (typeof ack !== 'function') return;
      const ctx = current(socket);
      if (!ctx || ctx.session.role !== 'host') return ack(fail('NOT_ALLOWED', 'Host only.'));
      if (ctx.session.hostView === 'controller') {
        return ack(fail('NOT_ALLOWED', 'A controller stays a controller.'));
      }
      if (req?.view !== 'display' && req?.view !== 'both') {
        return ack(fail('BAD_REQUEST', 'Choose display or both.'));
      }
      ctx.session.hostView = req.view;
      ack(ok(null));
      broadcast(ctx.game);
    });

    socket.on('disconnect', () => unbind(socket));
  });

  return { httpServer, io, manager };
}
