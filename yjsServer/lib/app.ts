import http, { type IncomingMessage } from "http";
import type { AddressInfo } from "net";
import WebSocket = require("ws");

import { accessFor } from "./access";
import { AuthError, createAuthenticator } from "./auth";
import { CLOSE } from "./protocol";
import { RoomManager } from "./rooms";
import { parseConnectionUrl } from "./roomName";
import type { Room } from "./room";
import type {
  Config,
  ConfigOverrides,
  Connection,
  Logger,
  SearchIndex,
  Store,
} from "./types";
import type { VerifyIdToken } from "./auth";

/** The largest WebSocket message taken, in bytes. */
const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
/** Messages kept while a connection is checked and its room loads. */
const MAX_QUEUED_MESSAGES = 64;

export const DEFAULT_CONFIG: Config = {
  /** How long after the last change the text is written to Firestore. */
  saveDelayMs: 2000,
  /** How long an unused room stays open in case someone comes back. */
  evictAfterMs: 30000,
  /** A user's editing session ends after this long without a change. */
  sessionIdleMs: 60000,
  /** Yjs state and its text larger than this are not kept (Firestore allows
   * 1 MiB per document). */
  maxStateBytes: 900000,
  /** Accounts whose edits do not count as contributions (as in the API). */
  noCreditUsers: [],
  pingIntervalMs: 30000,
};

/** What createApp returns; tests use its rooms and shutdown. */
export interface App {
  server: http.Server;
  wss: WebSocket.Server;
  rooms: RoomManager;
  listen(port: number, host?: string): Promise<AddressInfo>;
  shutdown(): Promise<void>;
}

/**
 * The collaborative editing server: an HTTP server for health checks and a
 * WebSocket server for the rooms.
 */
export function createApp({
  store,
  verifyIdToken,
  searchIndex,
  config = {},
  logger = console,
}: {
  /** Firestore access (see firestoreStore.ts). */
  store: Store;
  verifyIdToken: VerifyIdToken;
  searchIndex?: SearchIndex | null;
  config?: ConfigOverrides;
  logger?: Logger;
}): App {
  const settings: Config = { ...DEFAULT_CONFIG, ...config };
  const authenticate = createAuthenticator({ verifyIdToken, store });
  const rooms = new RoomManager({
    store,
    config: settings,
    logger,
    searchIndex,
  });
  let shuttingDown = false;

  const server = http.createServer((request, response) => {
    if (request.url === "/health") {
      response.writeHead(shuttingDown ? 503 : 200, {
        "Content-Type": "application/json",
      });
      response.end(
        JSON.stringify({
          response: shuttingDown ? "stopping" : "ok",
          ...rooms.stats(),
        }),
      );
      return;
    }
    response.writeHead(404);
    response.end();
  });

  // One Yjs update is far smaller than this; a bigger message is refused by
  // ws itself, before it is buffered in this process.
  const wss = new WebSocket.Server({
    server,
    maxPayload: MAX_MESSAGE_BYTES,
  });

  wss.on("connection", (ws: WebSocket, request: IncomingMessage) => {
    ws.binaryType = "arraybuffer";
    let conn: Connection | null = null;
    let room: Room | null = null;
    let closed = false;
    // Messages that arrive while the user is checked and the room loads are
    // kept, then handled in order.
    const queued: WebSocket.Data[] = [];
    ws.on("message", (data: WebSocket.Data) => {
      if (room && conn) room.onMessage(conn, data);
      // A browser that keeps sending before its room loads is dropped
      // instead of being kept in memory.
      else if (queued.length < MAX_QUEUED_MESSAGES) queued.push(data);
      else ws.terminate();
    });
    ws.on("close", () => {
      closed = true;
      clearInterval(ping);
      if (room && conn) room.removeConn(conn);
    });
    ws.on("error", (error: Error) =>
      logger.warn("socket error", error && error.message),
    );

    let alive = true;
    ws.on("pong", () => {
      alive = true;
    });
    const ping = setInterval(() => {
      if (!alive) {
        ws.terminate();
        return;
      }
      alive = false;
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }, settings.pingIntervalMs);

    const refuse = (code: number, reason: string) => {
      if (!closed) ws.close(code, reason);
    };

    (async () => {
      if (shuttingDown) return refuse(CLOSE.RESTARTING, "restarting");
      const target = parseConnectionUrl(request.url);
      if (!target) return refuse(CLOSE.BAD_REQUEST, "bad room");

      let user: Awaited<ReturnType<typeof authenticate>>;
      try {
        user = await authenticate(target.token);
      } catch (error) {
        if (error instanceof AuthError)
          return refuse(CLOSE.UNAUTHENTICATED, "sign in again");
        throw error;
      }

      let opened: Room;
      try {
        opened = await rooms.open(target);
      } catch (error) {
        if ((error as { code?: string }).code === "not-found")
          return refuse(CLOSE.NOT_FOUND, "no such node");
        throw error;
      }
      const access = accessFor(user, opened.node);
      if (access === "none") {
        rooms.maybeEvict(opened);
        return refuse(CLOSE.FORBIDDEN, "no access");
      }
      if (closed) {
        rooms.maybeEvict(opened);
        return;
      }
      if (!opened.claimClientId(target.clientId, user)) {
        rooms.maybeEvict(opened);
        return refuse(CLOSE.FORBIDDEN, "not your client id");
      }
      room = opened;
      conn = {
        ws,
        user,
        readOnly: access !== "write",
        clientIds: new Set(target.clientId ? [target.clientId] : []),
      };
      room.addConn(conn);
      for (const data of queued.splice(0)) room.onMessage(conn, data);
    })().catch((error) => {
      logger.error("connection failed", error);
      refuse(CLOSE.SERVER_ERROR, "server error");
    });
  });

  return {
    server,
    wss,
    rooms,
    listen(port, host = "0.0.0.0") {
      return new Promise((resolve) =>
        server.listen(port, host, () =>
          resolve(server.address() as AddressInfo),
        ),
      );
    },
    /**
     * For SIGTERM and tests: disconnects every browser first, so no change
     * arrives after the last save, then ends every session and saves.
     * Browsers reconnect to the next instance on their own.
     */
    async shutdown() {
      shuttingDown = true;
      const sockets = [...wss.clients];
      await Promise.all(
        sockets.map(
          (ws) =>
            new Promise<void>((resolve) => {
              if (ws.readyState === WebSocket.CLOSED) return resolve();
              const timer = setTimeout(() => {
                ws.terminate();
                resolve();
              }, 2000);
              ws.once("close", () => {
                clearTimeout(timer);
                resolve();
              });
              ws.close(CLOSE.RESTARTING, "restarting");
            }),
        ),
      );
      await rooms.shutdown();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      // Without this Node waits for idle keep-alive sockets (health checks).
      if (server.closeAllConnections) server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
